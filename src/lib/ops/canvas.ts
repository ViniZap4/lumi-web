// JSON Canvas ops (SPEC-OPS §7.6; CRDT protocol §13.1), port of go/ops
// canvas.go. A commit parses the current text (tolerating exactly one
// missing comma between array objects), applies a model transform,
// re-serialises in the file's own style and emits the multi-hunk line
// diff. The JSON model keeps key order by insertion, as Go's does (a
// plain JS object would move integer-like keys first), so Go, TS and
// Swift produce byte-identical text.

import {
  ErrConflict,
  ErrInvalidArgs,
  ErrStaleAddress,
  ErrUnparseable,
  ErrWrongKind,
  argNumPtr,
  argStr,
  argStrList,
  argStrPtr,
  argsObj,
  errf,
  goCompare,
  isRecord,
  trimSpace,
  type PlanCtx,
} from './core.ts';
import { diffEdits, type Edit } from './edits.ts';
import { jsNumber } from './meta.ts';
import { emptyDates, nodeDates, primaryDate } from './dates.ts';
import type { Plan } from './plan.ts';

// ---- ordered JSON ---------------------------------------------------------------

export type JVal =
  | { k: 'null' }
  | { k: 'bool'; b: boolean }
  | { k: 'num'; n: number }
  | { k: 'str'; s: string }
  | { k: 'arr'; arr: JVal[] }
  | { k: 'obj'; obj: [string, JVal][] };

export type JObj = Extract<JVal, { k: 'obj' }>;

export function jget(v: JVal | null | undefined, key: string): JVal | null {
  if (!v || v.k !== 'obj') return null;
  for (const [k, x] of v.obj) if (k === key) return x;
  return null;
}

export function jset(v: JObj, key: string, x: JVal): void {
  for (const kv of v.obj) {
    if (kv[0] === key) {
      kv[1] = x;
      return;
    }
  }
  v.obj.push([key, x]);
}

function jdel(v: JObj, key: string): void {
  const i = v.obj.findIndex((kv) => kv[0] === key);
  if (i >= 0) v.obj.splice(i, 1);
}

export function jclone(v: JVal): JVal {
  if (v.k === 'arr') return { k: 'arr', arr: v.arr.map(jclone) };
  if (v.k === 'obj') return { k: 'obj', obj: v.obj.map(([k, x]) => [k, jclone(x)] as [string, JVal]) };
  return { ...v };
}

export const jstr = (s: string): JVal => ({ k: 'str', s });
const jnum = (n: number): JVal => ({ k: 'num', n });
export const isStr = (v: JVal | null): v is { k: 'str'; s: string } => !!v && v.k === 'str';
const isNum = (v: JVal | null): v is { k: 'num'; n: number } => !!v && v.k === 'num';
const isObj = (v: JVal | null): v is JObj => !!v && v.k === 'obj';
const isArr = (v: JVal | null): v is { k: 'arr'; arr: JVal[] } => !!v && v.k === 'arr';
export const strOr = (v: JVal | null, d: string) => (isStr(v) ? v.s : d);

class ParseError extends Error {}

const reNum = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y;

/** RFC 8259 parser (Go's jparser): duplicate keys keep their first
 *  position and last value (JSON.parse). */
export function parseJSON(s: string): JVal {
  let i = 0;
  const ws = () => {
    while (i < s.length) {
      const c = s[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') i++;
      else return;
    }
  };
  const str = (): string => {
    i++; // opening quote
    let out = '';
    while (i < s.length) {
      const c = s.charCodeAt(i);
      if (c === 34) {
        i++;
        return out;
      }
      if (c === 92) {
        if (i + 1 >= s.length) throw new ParseError('bad escape');
        const e = s[i + 1];
        i += 2;
        if (e === 'u') {
          const h = s.slice(i, i + 4);
          if (h.length < 4 || !/^[0-9a-fA-F]{4}$/.test(h)) throw new ParseError('bad \\u escape');
          out += String.fromCharCode(parseInt(h, 16));
          i += 4;
          continue;
        }
        switch (e) {
          case '"':
          case '\\':
          case '/':
            out += e;
            break;
          case 'b':
            out += '\b';
            break;
          case 'f':
            out += '\f';
            break;
          case 'n':
            out += '\n';
            break;
          case 'r':
            out += '\r';
            break;
          case 't':
            out += '\t';
            break;
          default:
            throw new ParseError('bad escape');
        }
        continue;
      }
      if (c < 0x20) throw new ParseError('control character in string');
      out += s[i];
      i++;
    }
    throw new ParseError('unterminated string');
  };
  const value = (depth: number): JVal => {
    if (depth > 256) throw new ParseError('too deep');
    if (i >= s.length) throw new ParseError('unexpected end');
    const c = s[i];
    if (c === '{') {
      i++;
      const v: JObj = { k: 'obj', obj: [] };
      ws();
      if (s[i] === '}') {
        i++;
        return v;
      }
      for (;;) {
        ws();
        if (s[i] !== '"') throw new ParseError('expected key');
        const k = str();
        ws();
        if (s[i] !== ':') throw new ParseError('expected :');
        i++;
        ws();
        jset(v, k, value(depth + 1));
        ws();
        if (s[i] === ',') {
          i++;
          continue;
        }
        if (s[i] === '}') {
          i++;
          return v;
        }
        throw new ParseError('expected , or }');
      }
    }
    if (c === '[') {
      i++;
      const v: JVal = { k: 'arr', arr: [] };
      ws();
      if (s[i] === ']') {
        i++;
        return v;
      }
      for (;;) {
        ws();
        v.arr.push(value(depth + 1));
        ws();
        if (s[i] === ',') {
          i++;
          continue;
        }
        if (s[i] === ']') {
          i++;
          return v;
        }
        throw new ParseError('expected , or ]');
      }
    }
    if (c === '"') return jstr(str());
    if (s.startsWith('true', i)) {
      i += 4;
      return { k: 'bool', b: true };
    }
    if (s.startsWith('false', i)) {
      i += 5;
      return { k: 'bool', b: false };
    }
    if (s.startsWith('null', i)) {
      i += 4;
      return { k: 'null' };
    }
    reNum.lastIndex = i;
    const m = reNum.exec(s);
    if (!m) throw new ParseError(`unexpected ${c}`);
    i += m[0].length;
    return jnum(Number(m[0]));
  };
  ws();
  const v = value(0);
  ws();
  if (i !== s.length) throw new ParseError('unexpected data');
  return v;
}

/** JSON.stringify(v) (indent "") or JSON.stringify(v, null, indent). */
export function stringify(v: JVal, indent = '', cur = ''): string {
  switch (v.k) {
    case 'null':
      return 'null';
    case 'bool':
      return String(v.b);
    case 'num':
      return jsNumber(v.n);
    case 'str':
      return JSON.stringify(v.s);
    case 'arr': {
      if (!v.arr.length) return '[]';
      const inn = cur + indent;
      const items = v.arr.map((x) => (indent ? '\n' + inn : '') + stringify(x, indent, inn));
      return '[' + items.join(',') + (indent ? '\n' + cur : '') + ']';
    }
    case 'obj': {
      if (!v.obj.length) return '{}';
      const inn = cur + indent;
      const items = v.obj.map(([k, x]) => (indent ? '\n' + inn : '') + JSON.stringify(k) + ':' + (indent ? ' ' : '') + stringify(x, indent, inn));
      return '{' + items.join(',') + (indent ? '\n' + cur : '') + '}';
    }
  }
}

/** A plain JS value as a JVal; objects get sorted keys (callers that
 *  need an order build objects). */
export function fromAny(x: unknown): JVal {
  if (x == null) return { k: 'null' };
  if (typeof x === 'boolean') return { k: 'bool', b: x };
  if (typeof x === 'number') return jnum(x);
  if (typeof x === 'string') return jstr(x);
  if (Array.isArray(x)) return { k: 'arr', arr: x.map(fromAny) };
  if (isRecord(x)) return { k: 'obj', obj: Object.keys(x).sort(goCompare).map((k) => [k, fromAny(x[k])] as [string, JVal]) };
  return { k: 'null' };
}

export function toAny(v: JVal): unknown {
  switch (v.k) {
    case 'bool':
      return v.b;
    case 'num':
      return v.n;
    case 'str':
      return v.s;
    case 'arr':
      return v.arr.map(toAny);
    case 'obj': {
      const o: Record<string, unknown> = {};
      for (const [k, x] of v.obj) o[k] = toAny(x);
      return o;
    }
  }
  return null;
}

// ---- canvas model ---------------------------------------------------------------

/** The multi-line empty canvas (protocol §13.1). */
export const EMPTY_CANVAS = '{\n\t"nodes":[],\n\t"edges":[]\n}';

interface CanvasStyle {
  pretty: boolean;
  indent: string;
  trailing: boolean;
}

const defaultStyle: CanvasStyle = { pretty: false, indent: '\t', trailing: false };

interface CanvasData {
  top: JObj;
  nodes: JVal[];
  edges: JVal[];
}

export interface CNode {
  id: string;
  typ: string;
  x: number;
  y: number;
  w: number;
  h: number;
  raw: JVal;
}

export interface CanvasParse {
  data: CanvasData;
  nodes: CNode[];
  ids: Set<string>;
  edges: JVal[];
  style: CanvasStyle;
  issues: string[];
}

function healMissingCommas(s: string): string | null {
  const stack: string[] = [];
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') {
      for (i++; i < s.length; i++) {
        if (s[i] === '\\') i++;
        else if (s[i] === '"') break;
      }
      continue;
    }
    if (c === '{' || c === '[') stack.push(c);
    else if (c === '}' || c === ']') {
      if (stack.length) stack.pop();
      if (c === '}' && stack.length && stack[stack.length - 1] === '[') {
        let j = i + 1;
        while (j < s.length && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n' || s[j] === '\r')) j++;
        if (j < s.length && s[j] === '{') at.push(i + 1);
      }
    }
  }
  if (!at.length) return null;
  let out = '';
  let prev = 0;
  for (const p of at) {
    out += s.slice(prev, p) + ',';
    prev = p;
  }
  return out + s.slice(prev);
}

/** strconv.ParseFloat over a trimmed string (decimal, hex floats aside). */
function goParseFloat(s: string): number | null {
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) return Number(s);
  if (/^[+-]?(?:inf|infinity)$/i.test(s)) return s.startsWith('-') ? -Infinity : Infinity;
  if (/^nan$/i.test(s)) return NaN;
  return null;
}

function numOr(v: JVal | null, d: number): number {
  if (isNum(v) && Number.isFinite(v.n)) return v.n;
  if (isStr(v)) {
    const f = goParseFloat(trimSpace(v.s));
    if (f != null) return f;
  }
  return d;
}

const canvasTypes = new Set(['text', 'file', 'link', 'group']);

export function parseCanvasText(text: string): CanvasParse {
  let top: JObj;
  if (trimSpace(text) === '') top = { k: 'obj', obj: [] };
  else {
    let v: JVal | null = null;
    let err = '';
    try {
      v = parseJSON(text);
    } catch (e) {
      err = (e as Error).message;
      const healed = healMissingCommas(text);
      if (healed != null) {
        try {
          v = parseJSON(healed);
        } catch (e2) {
          err = (e2 as Error).message;
        }
      }
    }
    if (!v) throw errf(ErrUnparseable, `invalid canvas JSON: ${err}`);
    if (!isObj(v)) throw errf(ErrUnparseable, 'a canvas must be a JSON object');
    top = v;
  }
  const p: CanvasParse = { data: { top, nodes: [], edges: [] }, nodes: [], ids: new Set(), edges: [], style: defaultStyle, issues: [] };
  const n = jget(top, 'nodes');
  const e = jget(top, 'edges');
  const rawN = isArr(n) ? n.arr : [];
  const rawE = isArr(e) ? e.arr : [];
  for (const r of rawN) {
    if (!isObj(r)) continue;
    const id = jget(r, 'id');
    const t = jget(r, 'type');
    if (!isStr(id) || id.s === '' || !isStr(t) || !canvasTypes.has(t.s)) continue;
    if (p.ids.has(id.s)) {
      p.issues.push('duplicate node id ' + id.s);
      continue;
    }
    p.ids.add(id.s);
    p.nodes.push({
      id: id.s, typ: t.s, x: numOr(jget(r, 'x'), 0), y: numOr(jget(r, 'y'), 0),
      w: Math.max(1, numOr(jget(r, 'width'), 250)), h: Math.max(1, numOr(jget(r, 'height'), 60)), raw: r,
    });
  }
  for (const r of rawE) {
    if (!isObj(r)) continue;
    const id = jget(r, 'id');
    const f = jget(r, 'fromNode');
    const t = jget(r, 'toNode');
    if (!isStr(id) || id.s === '' || !isStr(f) || !isStr(t) || !p.ids.has(f.s) || !p.ids.has(t.s)) continue;
    p.edges.push(r);
  }
  p.data = { top, nodes: rawN.slice(), edges: rawE.slice() };
  p.style = detectCanvasStyle(text, top);
  return p;
}

function compactCanvasJSON(top: JObj, s: CanvasStyle): string {
  if (!top.obj.length) return '{}';
  const lines = top.obj.map(([k, v]) => {
    const head = s.indent + JSON.stringify(k) + ':';
    if (isArr(v)) {
      if (!v.arr.length) return head + '[]';
      return head + '[\n' + v.arr.map((x) => s.indent + s.indent + stringify(x)).join(',\n') + '\n' + s.indent + ']';
    }
    return head + stringify(v);
  });
  return '{\n' + lines.join(',\n') + '\n}';
}

function topWith(d: CanvasData): JObj {
  const top: JObj = { k: 'obj', obj: [] };
  const nodes: JVal = { k: 'arr', arr: d.nodes };
  const edges: JVal = { k: 'arr', arr: d.edges };
  for (const kv of d.top.obj) {
    if (kv[0] === 'nodes') top.obj.push(['nodes', nodes]);
    else if (kv[0] === 'edges') top.obj.push(['edges', edges]);
    else top.obj.push(kv);
  }
  if (!jget(top, 'nodes')) top.obj.push(['nodes', nodes]);
  if (!jget(top, 'edges')) top.obj.push(['edges', edges]);
  return top;
}

function serializeCanvas(d: CanvasData, s: CanvasStyle): string {
  const top = topWith(d);
  const body = s.pretty ? stringify(top, s.indent) : compactCanvasJSON(top, s);
  return s.trailing ? body + '\n' : body;
}

function detectCanvasStyle(text: string, top: JObj | null): CanvasStyle {
  const trailing = text.endsWith('\n');
  let indent = '\t';
  const m = /\n([ \t]+)[^\t\n\f\r ]/.exec(text);
  if (m) indent = m[1].startsWith('\t') ? '\t' : m[1].replaceAll('\t', '');
  if (top) {
    for (const pretty of [false, true]) {
      const s: CanvasStyle = { pretty, indent, trailing };
      const n = jget(top, 'nodes');
      const e = jget(top, 'edges');
      if (isArr(n) && isArr(e) && serializeCanvas({ top, nodes: n.arr, edges: e.arr }, s) === text) return s;
      let plain = pretty ? stringify(top, indent) : compactCanvasJSON(top, s);
      if (trailing) plain += '\n';
      if (plain === text) return s;
    }
  }
  const t = trimSpace(text);
  const pretty = !(t === '' || !t.includes('\n') || /\[[\t\n\f\r ]*\n[ \t]*\{"/.test(text));
  return { pretty, indent, trailing };
}

/** Re-serialises op(data) in the file's style and diffs. */
export function commitCanvas(current: string, p: CanvasParse, d: CanvasData): Edit[] {
  const s = trimSpace(current) === '' ? defaultStyle : p.style;
  return diffEdits(current, serializeCanvas(d, s));
}

export function roundJS(f: number): number {
  return Math.floor(f + 0.5);
}

// ---- args ----------------------------------------------------------------------

export function needCanvas(text: string, ctx: PlanCtx): CanvasParse {
  if (ctx.kind !== '' && ctx.kind !== 'canvas') throw errf(ErrWrongKind, `op applies to canvases, note is ${ctx.kind}`);
  return parseCanvasText(text);
}

export function staleCanvas(p: CanvasParse, msg: string) {
  return errf(ErrStaleAddress, msg, { fresh: readCanvas(p) });
}

export function nodeOf(p: CanvasParse, id: string): CNode | null {
  return p.nodes.find((n) => n.id === id) ?? null;
}

const reCanvasColor = /^(?:[1-6]|#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})$/;

export interface NodeSpec {
  id: string;
  type: string;
  text?: string;
  file?: string;
  subpath?: string;
  url?: string;
  label?: string;
  background?: string;
  backgroundStyle?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: string;
  near: string;
}

const NODE_SPEC_KEYS = ['id', 'type', 'text', 'file', 'subpath', 'url', 'label', 'background', 'backgroundStyle', 'x', 'y', 'width', 'height', 'color', 'near'];

export function decodeNodeSpec(raw: unknown): NodeSpec {
  const a = argsObj(raw, NODE_SPEC_KEYS);
  return {
    id: argStr(a, 'id'), type: argStr(a, 'type'), text: argStrPtr(a, 'text'), file: argStrPtr(a, 'file'), subpath: argStrPtr(a, 'subpath'),
    url: argStrPtr(a, 'url'), label: argStrPtr(a, 'label'), background: argStrPtr(a, 'background'), backgroundStyle: argStrPtr(a, 'backgroundStyle'),
    x: argNumPtr(a, 'x'), y: argNumPtr(a, 'y'), width: argNumPtr(a, 'width'), height: argNumPtr(a, 'height'), color: argStrPtr(a, 'color'),
    near: argStr(a, 'near'),
  };
}

/** A node in canonical key order (Obsidian's). */
export function buildNode(s: NodeSpec, x: number, y: number, w: number, h: number): JVal {
  const v: JObj = { k: 'obj', obj: [] };
  jset(v, 'id', jstr(s.id));
  jset(v, 'type', jstr(s.type));
  const opt = (k: string, p: string | undefined) => {
    if (p !== undefined) jset(v, k, jstr(p));
  };
  switch (s.type) {
    case 'text':
      jset(v, 'text', jstr(s.text ?? ''));
      break;
    case 'file':
      opt('file', s.file);
      opt('subpath', s.subpath);
      break;
    case 'link':
      opt('url', s.url);
      break;
    case 'group':
      opt('label', s.label);
      opt('background', s.background);
      opt('backgroundStyle', s.backgroundStyle);
      break;
  }
  jset(v, 'x', jnum(roundJS(x)));
  jset(v, 'y', jnum(roundJS(y)));
  jset(v, 'width', jnum(roundJS(w)));
  jset(v, 'height', jnum(roundJS(h)));
  opt('color', s.color);
  return v;
}

export function validateNodeSpec(s: NodeSpec): void {
  if (!canvasTypes.has(s.type)) throw errf(ErrInvalidArgs, 'type must be text, file, link or group');
  if (s.type === 'file' && !s.file) throw errf(ErrInvalidArgs, 'file nodes need file');
  if (s.type === 'link' && !s.url) throw errf(ErrInvalidArgs, 'link nodes need url');
  if (s.color !== undefined && !reCanvasColor.test(s.color)) throw errf(ErrInvalidArgs, 'color must be 1-6 or #rgb/#rrggbb');
  for (const f of [s.width, s.height]) if (f !== undefined && f < 1) throw errf(ErrInvalidArgs, 'width and height must be ≥ 1');
}

export const CANVAS_GAP = 40;

function place(p: CanvasParse, near: string): [number, number] {
  if (near !== '') {
    const n = nodeOf(p, near);
    if (!n) throw staleCanvas(p, `node "${near}" not found`);
    return [n.x + n.w + CANVAS_GAP, n.y];
  }
  if (!p.nodes.length) return [0, 0];
  let minX = Infinity;
  let maxY = -Infinity;
  for (const n of p.nodes) {
    if (n.typ === 'group') continue;
    minX = Math.min(minX, n.x);
    maxY = Math.max(maxY, n.y + n.h);
  }
  if (minX === Infinity) return [0, 0];
  return [minX, maxY + CANVAS_GAP];
}

function addNodeTo(d: CanvasData, n: JVal, group: boolean): void {
  d.nodes = group ? [n, ...d.nodes] : [...d.nodes, n];
}

export function dataCopy(p: CanvasParse): CanvasData {
  return { top: p.data.top, nodes: p.data.nodes.slice(), edges: p.data.edges.slice() };
}

export function planCanvasNodeAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const s = decodeNodeSpec(raw);
  validateNodeSpec(s);
  const p = needCanvas(text, ctx);
  if (s.id === '') s.id = ctx.nextCanvasID();
  else if (p.ids.has(s.id)) throw errf(ErrConflict, `node id "${s.id}" exists`);
  let w = 250;
  let h = 60;
  if (s.type === 'file' || s.type === 'link') {
    w = 400;
    h = 400;
  }
  if (s.width !== undefined) w = s.width;
  if (s.height !== undefined) h = s.height;
  let x: number;
  let y: number;
  if (s.x !== undefined && s.y !== undefined) {
    x = s.x;
    y = s.y;
  } else {
    [x, y] = place(p, s.near);
    if (s.x !== undefined) x = s.x;
    if (s.y !== undefined) y = s.y;
  }
  const d = dataCopy(p);
  addNodeTo(d, buildNode(s, x, y, w, h), s.type === 'group');
  return { edits: commitCanvas(text, p, d), result: { id: s.id, x: roundJS(x), y: roundJS(y) } };
}

const nodeSetKeys: Record<string, 's' | 'n' | 'c'> = {
  text: 's', file: 's', subpath: 's', url: 's', label: 's', background: 's', backgroundStyle: 's',
  x: 'n', y: 'n', width: 'n', height: 'n', color: 'c',
};

export function planCanvasNodeUpdate(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['id', 'set']);
  const id = argStr(a, 'id');
  const set = a.set;
  if (set != null && !isRecord(set)) throw errf(ErrInvalidArgs, 'args: set must be an object');
  const setObj = (set ?? {}) as Record<string, unknown>;
  // Go decodes into map[string]json.RawMessage: a key whose value is
  // absent never appears; `undefined` values do not exist in JSON.
  const keys = Object.keys(setObj).filter((k) => setObj[k] !== undefined).sort(goCompare);
  if (!keys.length) throw errf(ErrInvalidArgs, 'set is empty');
  const p = needCanvas(text, ctx);
  const n = nodeOf(p, id);
  if (!n) throw staleCanvas(p, `node "${id}" not found`);
  const out = jclone(n.raw) as JObj;
  for (const k of keys) {
    const kind = nodeSetKeys[k];
    if (!kind || !Object.prototype.hasOwnProperty.call(nodeSetKeys, k)) throw errf(ErrInvalidArgs, `key "${k}" cannot be set`);
    const v = setObj[k];
    if (v === null) {
      if (kind === 'n' || (k === 'text' && n.typ === 'text')) throw errf(ErrInvalidArgs, `${k} cannot be removed`);
      jdel(out, k);
      continue;
    }
    if (kind === 'n') {
      if (typeof v !== 'number') throw errf(ErrInvalidArgs, `${k} must be a number`);
      if ((k === 'width' || k === 'height') && v < 1) throw errf(ErrInvalidArgs, `${k} must be ≥ 1`);
      jset(out, k, jnum(roundJS(v)));
    } else {
      if (typeof v !== 'string') throw errf(ErrInvalidArgs, `${k} must be a string`);
      if (kind === 'c' && !reCanvasColor.test(v)) throw errf(ErrInvalidArgs, 'color must be 1-6 or #rgb/#rrggbb');
      jset(out, k, jstr(v));
    }
  }
  const d = dataCopy(p);
  d.nodes = d.nodes.map((r) => (r === n.raw ? out : r));
  return { edits: commitCanvas(text, p, d), result: { id } };
}

function idsArg(raw: unknown): string[] {
  const a = argsObj(raw, ['ids']);
  const ids = argStrList(a, 'ids');
  if (!ids.length) throw errf(ErrInvalidArgs, 'ids is empty');
  return ids;
}

export function planCanvasNodeRemove(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const ids = idsArg(raw);
  const p = needCanvas(text, ctx);
  const rm = new Set<string>();
  for (const id of ids) {
    if (!nodeOf(p, id)) throw staleCanvas(p, `node "${id}" not found`);
    rm.add(id);
  }
  const d = dataCopy(p);
  const gone: string[] = [];
  d.nodes = d.nodes.filter((r) => !rm.has(strOr(jget(r, 'id'), '')));
  d.edges = d.edges.filter((e) => {
    if (isObj(e) && (rm.has(strOr(jget(e, 'fromNode'), '')) || rm.has(strOr(jget(e, 'toNode'), '')))) {
      gone.push(strOr(jget(e, 'id'), ''));
      return false;
    }
    return true;
  });
  return { edits: commitCanvas(text, p, d), result: { nodes: ids, edges: gone } };
}

function autoSides(a: CNode, b: CNode): [string, string] {
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ['right', 'left'] : ['left', 'right'];
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom'];
}

const canvasSides = new Set(['top', 'right', 'bottom', 'left']);

export function planCanvasEdgeAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['id', 'from', 'to', 'from_side', 'to_side', 'to_end', 'label', 'color']);
  let id = argStr(a, 'id');
  const from = argStr(a, 'from');
  const to = argStr(a, 'to');
  const fromSide = argStr(a, 'from_side');
  const toSide = argStr(a, 'to_side');
  const toEnd = argStr(a, 'to_end');
  const label = argStrPtr(a, 'label');
  const color = argStrPtr(a, 'color');
  if ((fromSide !== '' && !canvasSides.has(fromSide)) || (toSide !== '' && !canvasSides.has(toSide))) throw errf(ErrInvalidArgs, 'sides are top, right, bottom or left');
  if (toEnd !== '' && toEnd !== 'none' && toEnd !== 'arrow') throw errf(ErrInvalidArgs, 'to_end is none or arrow');
  if (color !== undefined && !reCanvasColor.test(color)) throw errf(ErrInvalidArgs, 'color must be 1-6 or #rgb/#rrggbb');
  const p = needCanvas(text, ctx);
  const f = nodeOf(p, from);
  const t = nodeOf(p, to);
  if (!f || !t) throw staleCanvas(p, 'edge endpoint not found');
  if (id === '') id = ctx.nextCanvasID();
  let [fs, ts] = autoSides(f, t);
  if (fromSide !== '') fs = fromSide;
  if (toSide !== '') ts = toSide;
  const e: JObj = { k: 'obj', obj: [] };
  jset(e, 'id', jstr(id));
  jset(e, 'fromNode', jstr(from));
  jset(e, 'fromSide', jstr(fs));
  jset(e, 'toNode', jstr(to));
  jset(e, 'toSide', jstr(ts));
  if (toEnd !== '') jset(e, 'toEnd', jstr(toEnd));
  if (color !== undefined) jset(e, 'color', jstr(color));
  if (label !== undefined) jset(e, 'label', jstr(label));
  const d = dataCopy(p);
  d.edges.push(e);
  return { edits: commitCanvas(text, p, d), result: { id } };
}

export function planCanvasEdgeRemove(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const ids = idsArg(raw);
  const p = needCanvas(text, ctx);
  const have = new Set(p.data.edges.map((e) => strOr(jget(e, 'id'), '')));
  const rm = new Set<string>();
  for (const id of ids) {
    if (!have.has(id)) throw staleCanvas(p, `edge "${id}" not found`);
    rm.add(id);
  }
  const d = dataCopy(p);
  d.edges = d.edges.filter((e) => !rm.has(strOr(jget(e, 'id'), '')));
  return { edits: commitCanvas(text, p, d), result: { edges: ids } };
}

export function planCanvasGroup(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['ids', 'label', 'padding', 'id', 'color']);
  const ids = argStrList(a, 'ids');
  const label = argStrPtr(a, 'label');
  const padding = argNumPtr(a, 'padding');
  let id = argStr(a, 'id');
  const color = argStrPtr(a, 'color');
  if (!ids.length) throw errf(ErrInvalidArgs, 'ids is empty');
  if (color !== undefined && !reCanvasColor.test(color)) throw errf(ErrInvalidArgs, 'color must be 1-6 or #rgb/#rrggbb');
  const p = needCanvas(text, ctx);
  const pad = padding !== undefined ? Math.max(0, padding) : 20;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const nid of ids) {
    const n = nodeOf(p, nid);
    if (!n) throw staleCanvas(p, `node "${nid}" not found`);
    minX = Math.min(minX, n.x);
    minY = Math.min(minY, n.y);
    maxX = Math.max(maxX, n.x + n.w);
    maxY = Math.max(maxY, n.y + n.h);
  }
  if (id === '') id = ctx.nextCanvasID();
  const s: NodeSpec = { id, type: 'group', label, color, near: '' };
  const g = buildNode(s, minX - pad, minY - pad, maxX - minX + 2 * pad, maxY - minY + 2 * pad);
  const d = dataCopy(p);
  addNodeTo(d, g, true);
  return { edits: commitCanvas(text, p, d), result: { id } };
}

export function planCanvasLayout(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['algo', 'root', 'ids', 'gap']);
  const algo = argStr(a, 'algo');
  const root = argStr(a, 'root');
  const ids = argStrList(a, 'ids');
  const gapArg = argNumPtr(a, 'gap');
  if (algo !== 'grid' && algo !== 'tree' && algo !== 'radial' && algo !== 'timeline') throw errf(ErrInvalidArgs, 'algo is grid, tree, radial or timeline');
  const p = needCanvas(text, ctx);
  const gap = gapArg !== undefined ? Math.max(0, gapArg) : CANVAS_GAP;
  let targets: CNode[];
  if (ids.length) {
    const want = new Set<string>();
    for (const id of ids) {
      if (!nodeOf(p, id)) throw staleCanvas(p, `node "${id}" not found`);
      want.add(id);
    }
    targets = p.nodes.filter((n) => want.has(n.id));
  } else targets = p.nodes.filter((n) => n.typ !== 'group');
  if (root !== '' && !targets.some((t) => t.id === root)) throw staleCanvas(p, `root "${root}" is not a layout target`);
  const pos = new Map<string, [number, number]>();
  if (targets.length && algo === 'timeline') layoutTimeline(gap, targets, pos);
  else if (targets.length) layoutNodes(algo, root, gap, targets, p.edges, pos);
  const d = dataCopy(p);
  let moved = 0;
  d.nodes = d.nodes.map((r) => {
    const id = strOr(jget(r, 'id'), '');
    const xy = pos.get(id);
    if (!xy) return r;
    const n = nodeOf(p, id);
    if (!n || n.raw !== r) return r;
    const xv = jget(r, 'x');
    const yv = jget(r, 'y');
    if (isNum(xv) && isNum(yv) && roundJS(xy[0]) === xv.n && roundJS(xy[1]) === yv.n) return r;
    const c = jclone(r) as JObj;
    jset(c, 'x', jnum(roundJS(xy[0])));
    jset(c, 'y', jnum(roundJS(xy[1])));
    moved++;
    return c;
  });
  return { edits: commitCanvas(text, p, d), result: { moved } };
}

/** Timeline layout (SPEC-DATES §3.5): columns by date (distinct dates
 *  ascending, undated last), rows by lane = node colour (uncoloured
 *  first, then colours in file order); a cell stacks by time, then file
 *  order. */
function layoutTimeline(gap: number, ts: CNode[], pos: Map<string, [number, number]>): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxW = 0;
  let maxH = 0;
  for (const t of ts) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxW = Math.max(maxW, t.w);
    maxH = Math.max(maxH, t.h);
  }
  const laneIdx = new Map<string, number>([['', 0]]);
  let lanes = 1;
  const items: { n: CNode; date: string; time: string; lane: number; ord: number }[] = [];
  const dates = new Set<string>();
  ts.forEach((t, i) => {
    const tv = jget(t.raw, 'text');
    const d = t.typ === 'text' && isStr(tv) ? nodeDates(tv.s) : emptyDates();
    const c = strOr(jget(t.raw, 'color'), '');
    if (!laneIdx.has(c)) laneIdx.set(c, lanes++);
    const date = primaryDate(d);
    if (date) dates.add(date);
    items.push({ n: t, date, time: d.time, lane: laneIdx.get(c)!, ord: i });
  });
  const cols = [...dates].sort();
  const colOf = new Map(cols.map((d, i) => [d, i]));
  items.sort((a, b) => a.lane - b.lane || (a.time !== b.time ? (a.time < b.time ? -1 : 1) : 0) || a.ord - b.ord);
  const col = (it: (typeof items)[number]) => (it.date === '' ? cols.length : colOf.get(it.date)!);
  const count = new Map<string, number>();
  const rank: number[] = [];
  const bandRows: number[] = new Array(lanes).fill(0);
  items.forEach((it, i) => {
    const k = col(it) + ',' + it.lane;
    const c = count.get(k) ?? 0;
    rank[i] = c;
    count.set(k, c + 1);
    if (c + 1 > bandRows[it.lane]) bandRows[it.lane] = c + 1;
  });
  const bandTop: number[] = [];
  let y = minY;
  for (let l = 0; l < lanes; l++) {
    bandTop[l] = y;
    y += bandRows[l] * (maxH + gap);
  }
  items.forEach((it, i) => pos.set(it.n.id, [minX + col(it) * (maxW + gap), bandTop[it.lane] + rank[i] * (maxH + gap)]));
}

function layoutNodes(algo: string, root: string, gap: number, ts: CNode[], edges: JVal[], pos: Map<string, [number, number]>): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxW = 0;
  let maxH = 0;
  const inSet = new Set<string>();
  for (const t of ts) {
    minX = Math.min(minX, t.x);
    minY = Math.min(minY, t.y);
    maxW = Math.max(maxW, t.w);
    maxH = Math.max(maxH, t.h);
    inSet.add(t.id);
  }
  if (algo === 'grid') {
    const cols = Math.ceil(Math.sqrt(ts.length));
    ts.forEach((t, k) => pos.set(t.id, [minX + (k % cols) * (maxW + gap), minY + Math.floor(k / cols) * (maxH + gap)]));
    return;
  }
  // BFS levels over edges between targets (file order).
  const children = new Map<string, string[]>();
  const hasIn = new Set<string>();
  for (const e of edges) {
    const f = strOr(jget(e, 'fromNode'), '');
    const t = strOr(jget(e, 'toNode'), '');
    if (inSet.has(f) && inSet.has(t) && f !== t) {
      const c = children.get(f) ?? [];
      c.push(t);
      children.set(f, c);
      hasIn.add(t);
    }
  }
  const roots: string[] = [];
  if (root !== '') roots.push(root);
  for (const t of ts) if (!hasIn.has(t.id) && t.id !== root) roots.push(t.id);
  const depth = new Map<string, number>();
  const levels: string[][] = [];
  const visit = (r: string) => {
    if (depth.has(r)) return;
    depth.set(r, 0);
    const q = [r];
    while (q.length) {
      const c = q.shift()!;
      const dd = depth.get(c)!;
      while (levels.length <= dd) levels.push([]);
      levels[dd].push(c);
      for (const ch of children.get(c) ?? []) {
        if (!depth.has(ch)) {
          depth.set(ch, dd + 1);
          q.push(ch);
        }
      }
    }
  };
  for (const r of roots) visit(r);
  for (const t of ts) visit(t.id); // cycles with no root
  const byID = new Map(ts.map((t) => [t.id, t]));
  if (algo === 'tree') {
    levels.forEach((lv, dd) => lv.forEach((id, k) => pos.set(id, [minX + dd * (maxW + 2 * gap), minY + k * (maxH + gap)])));
    return;
  }
  // radial: the first root stays; rings of radius d·R around its centre.
  const r0 = byID.get(levels[0][0])!;
  const cx = r0.x + r0.w / 2;
  const cy = r0.y + r0.h / 2;
  const R = Math.max(maxW, maxH) + 2 * gap;
  pos.set(r0.id, [r0.x, r0.y]);
  levels.forEach((lv, dd) => {
    const ring = dd === 0 ? lv.slice(1) : lv;
    const m = ring.length;
    ring.forEach((id, k) => {
      const n = byID.get(id)!;
      const rad = dd === 0 ? R / 2 : dd * R;
      const ang = (2 * Math.PI * k) / m;
      pos.set(id, [cx + rad * Math.cos(ang) - n.w / 2, cy + rad * Math.sin(ang) - n.h / 2]);
    });
  });
}

// ---- read ---------------------------------------------------------------

export function readCanvas(p: CanvasParse): Record<string, unknown> {
  const nodes = p.nodes.map((n) => {
    const m: Record<string, unknown> = { id: n.id, type: n.typ, x: n.x, y: n.y, width: n.w, height: n.h };
    for (const k of ['text', 'file', 'subpath', 'url', 'label', 'color']) {
      const v = jget(n.raw, k);
      if (isStr(v)) m[k] = v.s;
    }
    return m;
  });
  const edges = p.edges.map((e) => {
    const m: Record<string, unknown> = {};
    for (const k of ['id', 'fromNode', 'fromSide', 'toNode', 'toSide', 'toEnd', 'label', 'color']) {
      const v = jget(e, k);
      if (isStr(v)) m[k] = v.s;
    }
    return m;
  });
  const out: Record<string, unknown> = { nodes, edges };
  if (p.issues.length) out.issues = p.issues;
  return out;
}

export function planCanvasRead(text: string, raw: unknown, ctx: PlanCtx): Plan {
  argsObj(raw, []);
  return { edits: [], result: readCanvas(needCanvas(text, ctx)) };
}

/** A new canvas (canvas.create) in the default style. */
export function buildCanvasText(nodes: JVal[], edges: JVal[]): string {
  if (!nodes.length && !edges.length) return EMPTY_CANVAS;
  return serializeCanvas({ top: { k: 'obj', obj: [] }, nodes, edges }, defaultStyle);
}

/** Exposed for canvas.create. */
export { autoSides, canvasSides };
