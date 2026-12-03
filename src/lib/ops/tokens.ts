// Inline metadata tokens on a card or task line (SPEC-OPS §5.4; port of
// go/ops tokens.go). Readers accept every form; writers emit the
// canonical one.
//
//	field     canonical        also read
//	due       @{2026-12-05}    [due:: 2026-12-05], 📅 2026-12-05
//	time      @@{14:00}
//	priority  #p1 .. #p3
//	tags      #tag
//	assignee  @user
//	est       [est:: 3]
//	created   ➕ 2026-11-20
//	done      ✅ 2026-11-26
//	block id  ^k3f9a1          (last token of the first line)

import { ErrInvalidArgs, errf, isoDate, isRecord, trimLeft, trimRight } from './core.ts';
import { diffRange, mergeTouching, trimEdits, type Edit } from './edits.ts';

export interface Token {
  field: string; // due|time|priority|tag|assignee|est|created|done|id
  value: string;
  start: number;
  end: number;
  vStart: number;
  vEnd: number;
}

const reTokDue = /@\{(\d{4}-\d{2}-\d{2})\}/dgu;
const reTokDueDV = /\[due::[ \t]*(\d{4}-\d{2}-\d{2})[ \t]*\]/dgu;
const reTokDueEmoji = /📅[ \t]*(\d{4}-\d{2}-\d{2})/dgu;
const reTokTime = /@@\{(\d{1,2}:\d{2})\}/dgu;
const reTokEst = /\[est::[ \t]*([0-9]+(?:\.[0-9]+)?)[ \t]*\]/dgu;
const reTokDone = /✅[ \t]*(\d{4}-\d{2}-\d{2})/dgu;
const reTokCreated = /➕[ \t]*(\d{4}-\d{2}-\d{2})/dgu;
const reTokCancel = /❌[ \t]*(\d{4}-\d{2}-\d{2})/dgu;
const reTokTag = /#([\p{L}\p{N}_/-]+)/dgu;
const reTokUser = /@([A-Za-z0-9_][A-Za-z0-9_.-]*)/dgu;
/** ` ^id` at the end of a line (group 1 = the id). */
export const reTokID = /[ \t]\^([A-Za-z0-9-]+)[ \t]*$/du;
export const rePriority = /^p[1-3]$/;
const reTagValue = /^[\p{L}\p{N}_/-]+$/u;
export const reUserValue = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
const reTimeValue = /^\d{1,2}:\d{2}$/;

function tokBoundary(line: string, i: number): boolean {
  return i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t';
}

type Match = { s: number; e: number; vs: number; ve: number };

function findAll(re: RegExp, s: string): Match[] {
  re.lastIndex = 0;
  const out: Match[] = [];
  for (const m of s.matchAll(re)) {
    const g = m.indices![1];
    out.push({ s: m.index!, e: m.index! + m[0].length, vs: g[0], ve: g[1] });
  }
  return out;
}

/** The contents of `code` spans replaced by spaces (same length). */
export function maskCode(s: string): string {
  if (!s.includes('`')) return s;
  let out = '';
  let inside = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '`') {
      inside = !inside;
      out += c;
      continue;
    }
    out += inside ? ' ' : c;
  }
  return out;
}

/** Scans a single line. Tokens inside `code` spans are ignored. */
export function parseTokens(line: string): Token[] {
  const masked = maskCode(line);
  const out: Token[] = [];
  const taken: boolean[] = new Array(line.length + 1).fill(false);
  const add = (field: string, re: RegExp) => {
    for (const m of findAll(re, masked)) {
      if (!tokBoundary(line, m.s)) continue;
      if (taken[m.s]) continue;
      for (let k = m.s; k < m.e; k++) taken[k] = true;
      out.push({ field, value: line.slice(m.vs, m.ve), start: m.s, end: m.e, vStart: m.vs, vEnd: m.ve });
    }
  };
  const id = reTokID.exec(masked);
  if (id) {
    const g = id.indices![1];
    const end = id.index + id[0].length;
    for (let k = id.index + 1; k < end; k++) taken[k] = true;
    out.push({ field: 'id', value: line.slice(g[0], g[1]), start: id.index + 1, end: g[1], vStart: g[0], vEnd: g[1] });
  }
  add('time', reTokTime);
  add('due', reTokDue);
  add('due', reTokDueDV);
  add('due', reTokDueEmoji);
  add('est', reTokEst);
  add('done', reTokDone);
  add('created', reTokCreated);
  add('cancelled', reTokCancel);
  for (const m of findAll(reTokTag, masked)) {
    if (!tokBoundary(line, m.s) || taken[m.s]) continue;
    const v = line.slice(m.vs, m.ve);
    out.push({ field: rePriority.test(v) ? 'priority' : 'tag', value: v, start: m.s, end: m.e, vStart: m.vs, vEnd: m.ve });
  }
  for (const m of findAll(reTokUser, masked)) {
    if (!tokBoundary(line, m.s) || taken[m.s]) continue;
    // `@user` must not be an email-ish or a date token.
    if (m.e < line.length && line[m.e] === '{') continue;
    const v = trimRight(line.slice(m.vs, m.ve), '.-');
    out.push({ field: 'assignee', value: v, start: m.s, end: m.vs + v.length, vStart: m.vs, vEnd: m.vs + v.length });
  }
  // insertion sort by start (stable), as Go does
  for (let i = 1; i < out.length; i++) {
    for (let j = i; j > 0 && out[j].start < out[j - 1].start; j--) [out[j], out[j - 1]] = [out[j - 1], out[j]];
  }
  return out;
}

/** The typed view of a line's tokens (board.read, filters). Absent
 *  fields are left out, like Go's omitempty. */
export interface CardMeta {
  due?: string;
  time?: string;
  priority?: string;
  tags?: string[];
  assignees?: string[];
  est?: number;
  created?: string;
  done?: string;
  cancelled?: string;
  id?: string;
}

/** strconv.ParseFloat for the forms the token regexes admit. */
function parseNum(s: string): number | null {
  const n = Number(s);
  return s.trim() !== '' && Number.isFinite(n) ? n : null;
}

export function metaOf(line: string): CardMeta {
  const m: CardMeta = {};
  for (const t of parseTokens(line)) {
    switch (t.field) {
      case 'due':
        if (!m.due) m.due = t.value;
        break;
      case 'time':
        m.time = t.value;
        break;
      case 'priority':
        m.priority = t.value;
        break;
      case 'tag':
        (m.tags ??= []).push(t.value);
        break;
      case 'assignee':
        (m.assignees ??= []).push(t.value);
        break;
      case 'est': {
        const f = parseNum(t.value);
        if (f != null) m.est = f;
        break;
      }
      case 'created':
        m.created = t.value;
        break;
      case 'done':
        m.done = t.value;
        break;
      case 'cancelled':
        m.cancelled = t.value;
        break;
      case 'id':
        m.id = t.value;
        break;
    }
  }
  // Go's omitempty drops "" strings (a value can be empty only for id-less forms).
  for (const k of ['due', 'time', 'priority', 'created', 'done', 'cancelled', 'id'] as const) if (m[k] === '') delete m[k];
  return m;
}

export function metaIsZero(m: CardMeta): boolean {
  return Object.keys(m).length === 0;
}

/** A nullable scalar of card.setMeta args: absent, null (unset) or a value. */
export interface Nullable {
  set: boolean;
  null: boolean;
  s: string;
}

const UNSET: Nullable = { set: false, null: false, s: '' };

export interface MetaChange {
  /** `cancelled` is the ❌ stamp of status changes, never a card.setMeta arg. */
  set: { due: Nullable; time: Nullable; priority: Nullable; est: Nullable; created: Nullable; done: Nullable; cancelled: Nullable };
  tags?: { add: string[]; remove: string[] };
  assignees?: { add: string[]; remove: string[] };
}

export function emptyMetaChange(): MetaChange {
  return { set: { due: UNSET, time: UNSET, priority: UNSET, est: UNSET, created: UNSET, done: UNSET, cancelled: UNSET } };
}

/** JSON number text as Go's encoding keeps it (json.RawMessage). */
function numText(n: number): string {
  return String(n);
}

function decodeNullable(v: unknown, k: string): Nullable {
  if (v === undefined) return UNSET;
  if (v === null) return { set: true, null: true, s: '' };
  if (typeof v === 'string') return { set: true, null: false, s: v };
  if (typeof v === 'number') return { set: true, null: false, s: numText(v) };
  throw errf(ErrInvalidArgs, `args: ${k} must be a string, a number or null`);
}

function decodeAddRemove(v: unknown, k: string): { add: string[]; remove: string[] } | undefined {
  if (v == null) return undefined;
  if (!isRecord(v)) throw errf(ErrInvalidArgs, `args: ${k} must be an object`);
  const list = (x: unknown, n: string): string[] => {
    if (x == null) return [];
    if (!Array.isArray(x) || x.some((s) => s != null && typeof s !== 'string')) throw errf(ErrInvalidArgs, `args: ${k}.${n} must be a list of strings`);
    return x.map((s) => (s == null ? '' : (s as string)));
  };
  for (const kk of Object.keys(v)) if (kk !== 'add' && kk !== 'remove') throw errf(ErrInvalidArgs, `args: unknown field "${kk}"`);
  return { add: list(v.add, 'add'), remove: list(v.remove, 'remove') };
}

/** Decodes the MetaChange fields (set, tags, assignees) of an args object. */
export function decodeMetaChange(a: Record<string, unknown>): MetaChange {
  const ch = emptyMetaChange();
  const set = a.set;
  if (set != null) {
    if (!isRecord(set)) throw errf(ErrInvalidArgs, 'args: set must be an object');
    for (const k of Object.keys(set)) {
      if (!(k in ch.set) || k === 'cancelled') throw errf(ErrInvalidArgs, `args: unknown field "${k}"`);
      ch.set[k as keyof MetaChange['set']] = decodeNullable(set[k], k);
    }
  }
  ch.tags = decodeAddRemove(a.tags, 'tags');
  ch.assignees = decodeAddRemove(a.assignees, 'assignees');
  return ch;
}

/** strconv.FormatFloat(f, 'f', -1, 64). */
function formatEst(s: string): string {
  const f = parseNum(s);
  if (f == null) return s;
  return formatFloatF(f);
}

/** Shortest decimal without exponent ('f', -1). */
export function formatFloatF(f: number): string {
  if (Object.is(f, -0)) return '-0';
  const s = String(f);
  if (!/e/i.test(s)) return s;
  // expand an exponent form
  const neg = f < 0;
  const [mant, expS] = Math.abs(f).toExponential().split('e');
  const exp = Number(expS);
  const digits = mant.replace('.', '');
  let out: string;
  if (exp >= 0) {
    const n = exp + 1;
    out = digits.length <= n ? digits + '0'.repeat(n - digits.length) : digits.slice(0, n) + '.' + digits.slice(n);
  } else out = '0.' + '0'.repeat(-exp - 1) + digits;
  return (neg ? '-' : '') + out;
}

/** Renders a canonical token. */
export function tokenText(field: string, v: string): string {
  switch (field) {
    case 'due':
      return '@{' + v + '}';
    case 'time':
      return '@@{' + v + '}';
    case 'priority':
    case 'tag':
      return '#' + v;
    case 'assignee':
      return '@' + v;
    case 'est':
      return '[est:: ' + formatEst(v) + ']';
    case 'created':
      return '➕ ' + v;
    case 'done':
      return '✅ ' + v;
    case 'cancelled':
      return '❌ ' + v;
  }
  return '';
}

/** The range removing token t, eating one adjacent space. */
export function tokenRemoval(line: string, t: { start: number; end: number }): [number, number] {
  const s = t.start;
  const e = t.end;
  if (s > 0 && (line[s - 1] === ' ' || line[s - 1] === '\t')) return [s - 1, e];
  if (e < line.length && (line[e] === ' ' || line[e] === '\t')) return [s, e + 1];
  return [s, e];
}

/** Where new tokens go: before a trailing ` ^id` and trailing blanks. */
export function appendPoint(line: string): number {
  let p = trimRight(line, ' \t').length;
  const m = reTokID.exec(maskCode(line));
  if (m) p = trimRight(line.slice(0, m.index), ' \t').length;
  return p;
}

/** Adds a token at the append point of a body's first line. */
export function appendTokenFirstLine(body: string, tok: string): string {
  const nl = body.indexOf('\n');
  let first = nl < 0 ? body : body.slice(0, nl);
  const p = appendPoint(first);
  first = first.slice(0, p) + (p === 0 ? '' : ' ') + tok + first.slice(p);
  return nl < 0 ? first : first + '\n' + body.slice(nl + 1);
}

/** Plans token edits on one line (offsets relative to the line). */
export function planLineMeta(line: string, ch: MetaChange): Edit[] {
  const toks = parseTokens(line);
  const find = (field: string) => toks.find((t) => t.field === field) ?? null;
  const edits: Edit[] = [];
  const appends: string[] = [];
  const scalar = (field: string, n: Nullable) => {
    if (!n.set) return;
    if (!n.null) {
      switch (field) {
        case 'due':
        case 'created':
        case 'done':
        case 'cancelled':
          if (!isoDate(n.s)) throw errf(ErrInvalidArgs, `${field} must be YYYY-MM-DD`);
          break;
        case 'time':
          if (!reTimeValue.test(n.s)) throw errf(ErrInvalidArgs, 'time must be HH:MM');
          break;
        case 'priority':
          if (!rePriority.test(n.s)) throw errf(ErrInvalidArgs, 'priority must be p1, p2 or p3');
          break;
        case 'est': {
          const f = parseNum(n.s);
          if (f == null || f < 0) throw errf(ErrInvalidArgs, 'est must be a non-negative number');
          break;
        }
      }
    }
    const t = find(field);
    if (n.null && t) {
      const [s, e] = tokenRemoval(line, t);
      edits.push({ from: s, to: e, insert: '' });
    } else if (n.null) {
      // nothing to remove
    } else if (t) {
      const v = field === 'est' ? formatEst(n.s) : n.s;
      const e = diffRange(line.slice(t.vStart, t.vEnd), v, t.vStart);
      if (e) edits.push(e);
    } else appends.push(tokenText(field, n.s));
  };
  scalar('due', ch.set.due);
  scalar('time', ch.set.time);
  scalar('priority', ch.set.priority);
  const list = (field: string, ar: { add: string[]; remove: string[] } | undefined, valid: RegExp) => {
    if (!ar) return;
    const have = new Map<string, Token | { value: string }>();
    for (const t of toks) if (t.field === field) have.set(t.value.toLowerCase(), t);
    for (const v of ar.remove) {
      const t = have.get(trimLeft(v, '#@').toLowerCase());
      if (t && 'start' in t) {
        const [s, e] = tokenRemoval(line, t);
        edits.push({ from: s, to: e, insert: '' });
        have.delete(t.value.toLowerCase());
      }
    }
    for (let v of ar.add) {
      v = trimLeft(v, '#@');
      if (!valid.test(v) || (field === 'tag' && rePriority.test(v))) throw errf(ErrInvalidArgs, `invalid ${field} "${v}"`);
      if (!have.has(v.toLowerCase())) {
        appends.push(tokenText(field, v));
        have.set(v.toLowerCase(), { value: v });
      }
    }
  };
  list('tag', ch.tags, reTagValue);
  list('assignee', ch.assignees, reUserValue);
  scalar('est', ch.set.est);
  scalar('created', ch.set.created);
  scalar('done', ch.set.done);
  scalar('cancelled', ch.set.cancelled);
  if (appends.length) {
    const p = appendPoint(line);
    let ins = appends.join(' ');
    if (p > 0) ins = ' ' + ins;
    edits.push({ from: p, to: p, insert: ins });
  }
  return trimEdits(line, mergeTouching(edits));
}

/** A MetaChange that only sets/unsets `done` (check stamps). */
export function doneChange(value: string | null): MetaChange {
  const ch = emptyMetaChange();
  ch.set.done = value == null ? { set: true, null: true, s: '' } : { set: true, null: false, s: value };
  return ch;
}
