// Markdown ops: task.*, outline.*, note.* (SPEC-OPS §7.1, §7.2, §7.7),
// port of go/ops markdown.go.

import { checkIssueLinks } from './issue-links.ts';
import {
  ErrAmbiguous,
  ErrInvalidArgs,
  ErrStaleAddress,
  ErrWrongKind,
  argBool,
  argBoolPtr,
  argIntPtr,
  argObj,
  argStr,
  argsObj,
  eolOf,
  errf,
  hash,
  isRecord,
  oneLine,
  splitLinesK,
  trimSet,
  trimSpace,
  type KLine,
  type PlanCtx,
} from './core.ts';
import { apply, diffRange, normalize, shift, type Edit } from './edits.ts';
import { currentMeta, findFrontmatter, validateMetaPatch, withMeta, type MetaPatch } from './meta.ts';
import { nextOccurrenceLines } from './dates.ts';
import { DEFAULT_STATUS_SET, parseCheckbox, statusDone, statusIsTask, statusView } from '@lumi/lfm/status';
import { decodeStatusArgs, statusEdits, statusTarget } from './status-ops.ts';
import { followArg, withTaskFollow } from './quadro-ops.ts';
import { issueRegistry } from './projects2-parse.ts';
import { appendTokenFirstLine, doneChange, maskCode, metaIsZero, metaOf, planLineMeta, reTokID, tokenText } from './tokens.ts';

import type { Plan } from './plan.ts';

export interface MdLine extends KLine {
  idx: number;
  /** Inside (or delimiting) a fenced code block, or frontmatter. */
  inFence: boolean;
  indent: string;
  item: boolean;
  marker: string;
  /** Absolute offset of the item content (after marker / checkbox). */
  contentStart: number;
  task: boolean;
  /** Absolute offset of the checkbox (status) character. */
  box: number;
  boxLen: number;
  status: string;
  mod: string;
  /** Done under the default registry (DONE / CANCELLED). */
  checked: boolean;
  heading: number;
  headingText: string;
  headingTextOffset: number;
}

const reListItem = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+|$)/d;
const reHeading = /^(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/ds;

export function scanMarkdown(t: string): MdLine[] {
  const ls = splitLinesK(t);
  const fm = findFrontmatter(t);
  let fence = '';
  return ls.map((l, i) => {
    const ml: MdLine = {
      ...l, idx: i, inFence: false, indent: '', item: false, marker: '', contentStart: 0, task: false, box: -1, boxLen: 0, status: '', mod: '', checked: false,
      heading: 0, headingText: '', headingTextOffset: 0,
    };
    if (fm.ok && l.start < fm.end) {
      ml.inFence = true;
      return ml;
    }
    const trim = l.s.replace(/^[ \t]+/, '');
    if (fence !== '') {
      ml.inFence = true;
      if (trim.startsWith(fence)) fence = '';
      return ml;
    }
    if (trim.startsWith('```') || trim.startsWith('~~~')) {
      fence = trim.slice(0, 3);
      ml.inFence = true;
      return ml;
    }
    let k = 0;
    while (k < l.s.length && (l.s[k] === ' ' || l.s[k] === '\t')) k++;
    ml.indent = l.s.slice(0, k);
    const h = k === 0 ? reHeading.exec(l.s) : null;
    if (h) {
      ml.heading = h[1].length;
      const g = h.indices![2];
      ml.headingText = l.s.slice(g[0], g[1]);
      ml.headingTextOffset = l.start + g[0];
      return ml;
    }
    const m = reListItem.exec(l.s);
    if (m) {
      ml.item = true;
      ml.marker = m[2];
      let cs = m[0].length;
      const rest = l.s.slice(cs);
      const cb = parseCheckbox(rest, 0);
      if (cb) {
        ml.task = true;
        ml.box = l.start + cs + cb.box;
        ml.boxLen = cb.boxLen;
        ml.status = cb.symbol;
        ml.mod = cb.modifier;
        ml.checked = statusDone(DEFAULT_STATUS_SET.of(cb.symbol));
        cs += cb.end;
        if (cs < l.s.length && (l.s[cs] === ' ' || l.s[cs] === '\t')) cs++;
      }
      ml.contentStart = l.start + cs;
    }
    return ml;
  });
}

/** A task or list item address (SPEC-OPS §5.2). */
export interface LineAddr {
  id?: string;
  h?: string;
  n: number;
}

export function decodeLineAddr(v: unknown, k: string): LineAddr {
  if (v == null) return { n: 0 };
  if (!isRecord(v)) throw errf(ErrInvalidArgs, `args: ${k} must be an object`);
  const o = argsObj(v, ['id', 'h', 'n']);
  const a: LineAddr = { n: argIntPtr(o, 'n') ?? 0 };
  const id = argStr(o, 'id');
  const h = argStr(o, 'h');
  if (id) a.id = id;
  if (h) a.h = h;
  return a;
}

export function lineID(s: string): string {
  const m = reTokID.exec(maskCode(s));
  return m ? m[1] : '';
}

function addr(id: string, h: string, n: number): LineAddr {
  return { ...(id ? { id } : {}), ...(h ? { h } : {}), n };
}

export function lineAddrOf(ls: MdLine[], i: number, want: (l: MdLine) => boolean): LineAddr {
  const h = hash(ls[i].s);
  let n = 0;
  for (let j = 0; j < i; j++) if (want(ls[j]) && hash(ls[j].s) === h) n++;
  return addr(lineID(ls[i].s), h, n);
}

export const isTask = (l: MdLine) => l.task && !l.inFence;
export const isItem = (l: MdLine) => l.item && !l.inFence;

export function resolveLine(t: string, ls: MdLine[], a: LineAddr, want: (l: MdLine) => boolean, ctx: PlanCtx): number {
  const stale = (msg: string) => errf(ErrStaleAddress, msg, { fresh: readOutline(t, ctx) });
  if (a.id) {
    let hit = -1;
    for (let i = 0; i < ls.length; i++) {
      if (want(ls[i]) && lineID(ls[i].s) === a.id) {
        if (hit >= 0) throw errf(ErrAmbiguous, `two lines carry ^${a.id}`, { fresh: readOutline(t, ctx) });
        hit = i;
      }
    }
    if (hit < 0) throw stale('no line carries ^' + a.id);
    return hit;
  }
  if (!a.h) throw errf(ErrInvalidArgs, 'address needs id or h');
  let n = 0;
  for (let i = 0; i < ls.length; i++) {
    if (want(ls[i]) && hash(ls[i].s) === a.h) {
      if (n === a.n) return i;
      n++;
    }
  }
  throw stale('no line matches the address');
}

export function indentWidth(s: string): number {
  let w = 0;
  for (const c of s) {
    if (c === ' ') w++;
    else if (c === '\t') w += 4;
    else return w;
  }
  return w;
}

function expandTabs(s: string): string {
  return s.replaceAll('\t', '    ');
}

/** The line index just past item i's nested lines. */
export function subtreeEnd(ls: MdLine[], i: number): number {
  const base = expandTabs(ls[i].indent).length;
  let j = i + 1;
  while (j < ls.length) {
    const l = ls[j];
    if (trimSpace(l.s) === '') {
      let k = j;
      while (k < ls.length && trimSpace(ls[k].s) === '') k++;
      if (k < ls.length && indentWidth(ls[k].s) > base) {
        j = k;
        continue;
      }
      break;
    }
    if (indentWidth(l.s) <= base) break;
    j++;
  }
  return j;
}

function subtreeEndTrim(ls: MdLine[], k: number): number {
  let e = subtreeEnd(ls, k);
  while (e > k + 1 && trimSpace(ls[e - 1].s) === '') e--;
  return e;
}

export function needMarkdown(ctx: PlanCtx): void {
  if (ctx.kind === 'canvas') throw errf(ErrWrongKind, 'op applies to markdown notes');
}

function countNL(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  return n;
}

// ---- tasks ---------------------------------------------------------------

function taskResult(t: string, ctx: PlanCtx, lineIdx: number): Record<string, unknown> {
  const ls = scanMarkdown(t);
  if (lineIdx < ls.length && isTask(ls[lineIdx])) {
    const l = ls[lineIdx];
    const set = ctx.statuses();
    const res: Record<string, unknown> = { task: lineAddrOf(ls, lineIdx, isTask), checked: statusDone(set.of(l.status)) };
    const v = statusView(set, l.status, l.mod);
    if (v) res.status = v;
    return res;
  }
  return {};
}

export function planTaskToggle(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['task', 'checked', 'follow']);
  const task = decodeLineAddr(a.task, 'task');
  const checked = argBoolPtr(a, 'checked');
  const on = followArg(a);
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, task, isTask, ctx);
  const set = ctx.statuses();
  const cur = set.of(ls[i].status);
  if (!statusIsTask(cur)) throw errf(ErrInvalidArgs, `[${cur.symbol}] is not a task status; use task.setStatus`);
  const want = checked ?? !statusDone(cur);
  let sym = cur.symbol;
  if (want !== statusDone(cur)) sym = want ? set.doneSymbol() : set.todoSymbol();
  return withTaskFollow(text, ls, i, ctx, on, planTaskStatusChange(text, ls, i, sym, undefined, ctx));
}

/** task.setStatus {task, symbol? | cycle?, modifier?} (SPEC-PROJECTS §2.4). */
export function planTaskSetStatus(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['task', 'symbol', 'cycle', 'modifier', 'follow']);
  const task = decodeLineAddr(a.task, 'task');
  const sa = decodeStatusArgs(a);
  const on = followArg(a);
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, task, isTask, ctx);
  const { sym, mod } = statusTarget(sa, ctx.statuses(), ls[i].status);
  return withTaskFollow(text, ls, i, ctx, on, planTaskStatusChange(text, ls, i, sym, mod, ctx));
}

/** Rewrites task i's status character (and modifier when mod is set),
 *  stamps ✅/❌ when ctx.stamp(), and inserts the next occurrence of a
 *  recurring task that enters DONE (SPEC-DATES §3.4). */
export function planTaskStatusChange(text: string, ls: MdLine[], i: number, sym: string, mod: string | undefined, ctx: PlanCtx): Plan {
  const l = ls[i];
  const set = ctx.statuses();
  const from = set.of(l.status);
  const to = set.of(sym);
  const nx = to.type === 'DONE' && !statusDone(from) ? nextOccurrenceLines([l.s], ctx.today()) : null;
  const sctx = nx ? ctx.stamped() : ctx; // the completed occurrence keeps its ✅
  const es = statusEdits(l.s, l.start, l.box - l.start, l.boxLen, l.status, l.mod, sym, mod, from, to, sctx);
  let at = i;
  let recurred = false;
  if (nx) {
    const rel = l.box - l.start;
    const c = nx[0].slice(0, rel) + set.todoSymbol() + nx[0].slice(rel + l.boxLen);
    es.push({ from: l.start, to: l.start, insert: c + eolOf(text) });
    at = i + 1;
    recurred = true;
  }
  const after = apply(text, normalize(text, es));
  const res = taskResult(after, ctx, at);
  if (recurred) {
    const r = taskResult(after, ctx, i);
    if (r.task) res.next = r.task;
  }
  return { edits: es, result: res };
}

/** Where a new block goes at the end of the section under heading (or
 *  the document when heading is ""), and the separator it needs. */
export function sectionInsert(t: string, ls: MdLine[], heading: string, wantList: boolean): { at: number; pre: string } {
  let from = 0;
  let to = ls.length;
  let headLine = -1;
  if (heading !== '') {
    for (let i = 0; i < ls.length; i++) {
      const l = ls[i];
      if (l.heading > 0 && !l.inFence && l.headingText === heading) {
        headLine = i;
        from = i + 1;
        for (let j = i + 1; j < ls.length; j++) {
          if (ls[j].heading > 0 && !ls[j].inFence && ls[j].heading <= l.heading) {
            to = j;
            break;
          }
        }
        break;
      }
    }
    if (headLine < 0) throw errf(ErrStaleAddress, `heading "${heading}" not found`);
  }
  let last = -1;
  for (let j = from; j < to; j++) if (trimSpace(ls[j].s) !== '') last = j;
  const eol = eolOf(t);
  let at: number;
  if (last >= 0) at = ls[last].end;
  else if (headLine >= 0) at = ls[headLine].end;
  else at = t.length;
  let pre = at > 0 && t[at - 1] !== '\n' ? eol : '';
  const prevIsList = last >= 0 && (isItem(ls[last]) || (indentWidth(ls[last].s) > 0 && !ls[last].inFence));
  if (last >= 0 && !(wantList && prevIsList)) pre += eol;
  else if (last < 0 && headLine >= 0) pre += eol;
  if (at === 0) pre = '';
  return { at, pre };
}

function withFresh(e: unknown, t: string, ctx: PlanCtx): unknown {
  if (e && typeof e === 'object' && 'code' in e) (e as { details?: unknown }).details = { fresh: readOutline(t, ctx) };
  return e;
}

export function planTaskAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['text', 'after', 'heading', 'checked']);
  const txt = argStr(a, 'text');
  const after = a.after == null ? null : decodeLineAddr(a.after, 'after');
  const heading = argStr(a, 'heading');
  const checked = argBool(a, 'checked');
  needMarkdown(ctx);
  let body = oneLine(txt);
  if (body === '') throw errf(ErrInvalidArgs, 'text is empty');
  if (after && heading !== '') throw errf(ErrInvalidArgs, 'pass after or heading, not both');
  if (ctx.stamp()) body = appendTokenFirstLine(body, tokenText('created', ctx.today()));
  const box = checked ? 'x' : ' ';
  const ls = scanMarkdown(text);
  const eol = eolOf(text);
  let at: number;
  let pre = '';
  let line: string;
  if (after) {
    const i = resolveLine(text, ls, after, isTask, ctx);
    let end = subtreeEnd(ls, i);
    while (end > i + 1 && trimSpace(ls[end - 1].s) === '') end--;
    at = ls[end - 1].end;
    if (at > 0 && text[at - 1] !== '\n') pre = eol;
    line = ls[i].indent + ls[i].marker + ' [' + box + '] ' + body;
  } else {
    try {
      ({ at, pre } = sectionInsert(text, ls, heading, true));
    } catch (e) {
      throw withFresh(e, text, ctx);
    }
    line = '- [' + box + '] ' + body;
  }
  const ins = pre + line + eol;
  const out = apply(text, [{ from: at, to: at, insert: ins }]);
  const idx = countNL(out.slice(0, at + pre.length));
  return { edits: [{ from: at, to: at, insert: ins }], result: taskResult(out, ctx, idx) };
}

export function planTaskEdit(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['task', 'text']);
  const task = decodeLineAddr(a.task, 'task');
  const txt = argStr(a, 'text');
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, task, isTask, ctx);
  const l = ls[i];
  let next = oneLine(txt);
  if (next === '') throw errf(ErrInvalidArgs, 'text is empty; use task.delete');
  const id = lineID(l.s);
  if (id && lineID(' ' + next) === '') next += ' ^' + id;
  const edits: Edit[] = [];
  const e = diffRange(text.slice(l.contentStart, l.cEnd), next, l.contentStart);
  if (e) edits.push(e);
  return { edits, result: taskResult(apply(text, edits), ctx, i) };
}

export function planTaskDelete(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['task']);
  const task = decodeLineAddr(a.task, 'task');
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, task, isTask, ctx);
  let end = subtreeEnd(ls, i);
  while (end > i + 1 && trimSpace(ls[end - 1].s) === '') end--;
  let from = ls[i].start;
  const to = ls[end - 1].end;
  if (to === text.length && !text.endsWith('\n') && from > 0) {
    // last line without a break: eat the previous break instead
    from--;
    if (from > 0 && text[from - 1] === '\r') from--;
  }
  return { edits: [{ from, to, insert: '' }], result: { deleted: lineAddrOf(ls, i, isTask), lines: end - i } };
}

// ---- outline (mind map) -------------------------------------------------

function indentUnit(ls: MdLine[]): string {
  let best = '';
  for (const l of ls) {
    if (!isItem(l) || l.indent === '') continue;
    if (l.indent.startsWith('\t')) return '\t';
    if (best === '' || l.indent.length < best.length) best = l.indent;
  }
  return best === '' ? '  ' : best;
}

function prevSibling(ls: MdLine[], i: number): number {
  const w = indentWidth(ls[i].s);
  for (let j = i - 1; j >= 0; j--) {
    const l = ls[j];
    if (trimSpace(l.s) === '') continue;
    if (!isItem(l) && indentWidth(l.s) <= w) return -1;
    const lw = indentWidth(l.s);
    if (isItem(l) && lw === w) return j;
    if (lw < w) return -1;
  }
  return -1;
}

function nextSibling(ls: MdLine[], i: number): number {
  let j = subtreeEnd(ls, i);
  while (j < ls.length && trimSpace(ls[j].s) === '') j++;
  if (j < ls.length && isItem(ls[j]) && indentWidth(ls[j].s) === indentWidth(ls[i].s)) return j;
  return -1;
}

function itemResult(t: string, i: number): Record<string, unknown> {
  const ls = scanMarkdown(t);
  if (i >= 0 && i < ls.length && isItem(ls[i])) return { item: lineAddrOf(ls, i, isItem) };
  return {};
}

/** Bullets stay; ordered items continue as "1." (renderers renumber). */
function listMarker(m: string): string {
  if (m === '-' || m === '*' || m === '+') return m;
  return '1' + m.slice(-1);
}

export function planOutlineAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['text', 'after', 'parent']);
  const txt = argStr(a, 'text');
  const after = a.after == null ? null : decodeLineAddr(a.after, 'after');
  const parent = a.parent == null ? null : decodeLineAddr(a.parent, 'parent');
  needMarkdown(ctx);
  const body = oneLine(txt);
  if (body === '') throw errf(ErrInvalidArgs, 'text is empty');
  if (after && parent) throw errf(ErrInvalidArgs, 'pass after or parent, not both');
  const ls = scanMarkdown(text);
  const eol = eolOf(text);
  let at = 0;
  let pre = '';
  let line = '';
  const place = (i: number, indent: string, marker: string) => {
    let end = subtreeEnd(ls, i);
    while (end > i + 1 && trimSpace(ls[end - 1].s) === '') end--;
    at = ls[end - 1].end;
    if (at > 0 && text[at - 1] !== '\n') pre = eol;
    line = indent + marker + ' ' + body;
  };
  if (after) {
    const i = resolveLine(text, ls, after, isItem, ctx);
    place(i, ls[i].indent, listMarker(ls[i].marker));
  } else if (parent) {
    const i = resolveLine(text, ls, parent, isItem, ctx);
    place(i, ls[i].indent + indentUnit(ls), listMarker(ls[i].marker));
  } else {
    ({ at, pre } = sectionInsert(text, ls, '', true));
    line = '- ' + body;
  }
  const ins = pre + line + eol;
  const out = apply(text, [{ from: at, to: at, insert: ins }]);
  const idx = countNL(out.slice(0, at + pre.length));
  return { edits: [{ from: at, to: at, insert: ins }], result: itemResult(out, idx) };
}

export function planOutlineIndent(text: string, raw: unknown, ctx: PlanCtx, outdent: boolean): Plan {
  const a = argsObj(raw, ['item']);
  const item = decodeLineAddr(a.item, 'item');
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, item, isItem, ctx);
  const unit = indentUnit(ls);
  const end = subtreeEnd(ls, i);
  const es: Edit[] = [];
  if (!outdent) {
    if (prevSibling(ls, i) < 0) throw errf(ErrInvalidArgs, 'the first item of a list cannot be indented');
    for (let j = i; j < end; j++) if (trimSpace(ls[j].s) !== '') es.push({ from: ls[j].start, to: ls[j].start, insert: unit });
  } else {
    if (ls[i].indent === '') throw errf(ErrInvalidArgs, 'a top-level item cannot be outdented');
    for (let j = i; j < end; j++) {
      const s = ls[j].s;
      if (trimSpace(s) === '') continue;
      let n = 0;
      if (s.startsWith(unit)) n = unit.length;
      else if (s.startsWith('\t')) n = 1;
      else {
        const w = expandTabs(unit).length;
        while (n < s.length && n < w && s[n] === ' ') n++;
      }
      if (n > 0) es.push({ from: ls[j].start, to: ls[j].start + n, insert: '' });
    }
  }
  return { edits: es, result: itemResult(apply(text, es), i) };
}

export function planOutlineMove(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['item', 'dir']);
  const item = decodeLineAddr(a.item, 'item');
  const dir = argStr(a, 'dir');
  if (dir !== 'up' && dir !== 'down') throw errf(ErrInvalidArgs, 'dir must be up or down');
  needMarkdown(ctx);
  const ls = scanMarkdown(text);
  const i = resolveLine(text, ls, item, isItem, ctx);
  const eol = eolOf(text);
  const block = (k: number): [number, number] => {
    let e = subtreeEnd(ls, k);
    while (e > k + 1 && trimSpace(ls[e - 1].s) === '') e--;
    return [ls[k].start, ls[e - 1].end];
  };
  const withEOL = (s: string) => (s.endsWith('\n') ? s : s + eol);
  let es: Edit[];
  let newLine: number;
  if (dir === 'up') {
    const p = prevSibling(ls, i);
    if (p < 0) return { edits: [], result: itemResult(text, i) };
    const [f, t] = block(i);
    const src = text.slice(f, t);
    if (!src.endsWith('\n')) {
      // moving the last line of a file without a trailing break
      let f2 = f;
      if (f2 > 0 && text[f2 - 1] === '\n') {
        f2--;
        if (f2 > 0 && text[f2 - 1] === '\r') f2--;
      }
      es = [{ from: ls[p].start, to: ls[p].start, insert: withEOL(src) }, { from: f2, to: t, insert: '' }];
    } else es = [{ from: ls[p].start, to: ls[p].start, insert: src }, { from: f, to: t, insert: '' }];
    newLine = p;
  } else {
    const n = nextSibling(ls, i);
    if (n < 0) return { edits: [], result: itemResult(text, i) };
    const [f, t] = block(i);
    const nt = block(n)[1];
    const src = text.slice(f, t);
    let ins = src;
    if (!text.slice(0, nt).endsWith('\n')) {
      let s = src.endsWith('\n') ? src.slice(0, -1) : src;
      if (s.endsWith('\r')) s = s.slice(0, -1);
      ins = eol + s;
    }
    es = [{ from: f, to: t, insert: '' }, { from: nt, to: nt, insert: ins }];
    newLine = i + (subtreeEndTrim(ls, n) - subtreeEndTrim(ls, i));
  }
  const out = apply(text, normalize(text, es));
  return { edits: es, result: itemResult(out, newLine) };
}

// ---- note ops -------------------------------------------------------------

export function kindOr(ctx: PlanCtx): string {
  return ctx.kind === '' ? 'markdown' : ctx.kind;
}

export function planNoteRead(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['lines']);
  const lines = argObj(a, 'lines');
  let from = 0;
  let to = 0;
  if (lines) {
    const o = argsObj(lines, ['from', 'to']);
    from = argIntPtr(o, 'from') ?? 0;
    to = argIntPtr(o, 'to') ?? 0;
  }
  const ls = splitLinesK(text);
  const res: Record<string, unknown> = { kind: kindOr(ctx), lines: ls.length, length: text.length, hash: hash(text) };
  if (lines) {
    const f = Math.max(1, from);
    const t = Math.min(ls.length, to);
    res.text = f > t ? '' : text.slice(ls[f - 1].start, ls[t - 1].end);
    res.range = [f, t];
  } else res.text = text;
  const m = currentMeta(text, ctx);
  if (m && Object.keys(m).length > 0 && !ctx.inline()) res.meta = m;
  return { edits: [], result: res };
}

export interface OutlineView {
  headings: Record<string, unknown>[];
  tasks: Record<string, unknown>[];
  links: Record<string, unknown>[];
  callouts: Record<string, unknown>[];
}

const reWikiLink = /!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/dg;
const reMdLink = /\[[^\]]*\]\(([^)\t\n\f\r ]+)\)/dg;
const reCallout = /^>[ \t]*\[!([A-Za-z-]+)\]([+-]?)[ \t]*(.*)$/s;

export function readOutline(t: string, ctx?: PlanCtx): OutlineView {
  const set = ctx ? ctx.statuses() : DEFAULT_STATUS_SET;
  const ls = scanMarkdown(t);
  const occ = new Map<string, number>();
  const v: OutlineView = { headings: [], tasks: [], links: [], callouts: [] };
  ls.forEach((l, i) => {
    if (l.inFence) return;
    if (l.heading > 0) v.headings.push({ level: l.heading, text: l.headingText, line: i + 1 });
    else if (l.task) {
      const h = hash(l.s);
      const n = occ.get(h) ?? 0;
      occ.set(h, n + 1);
      const tk: Record<string, unknown> = {
        addr: addr(lineID(l.s), h, n), text: t.slice(l.contentStart, l.cEnd), checked: statusDone(set.of(l.status)), line: i + 1, depth: Math.trunc(indentWidth(l.s) / 2),
      };
      const sv = statusView(set, l.status, l.mod);
      if (sv) tk.status = sv;
      const m = metaOf(l.s);
      if (!metaIsZero(m)) tk.meta = m;
      v.tasks.push(tk);
    }
    const c = reCallout.exec(l.s);
    if (c) v.callouts.push({ kind: c[1].toLowerCase(), title: c[3], fold: c[2], line: i + 1 });
    const masked = maskCode(l.s);
    for (const m of masked.matchAll(reWikiLink)) {
      const g = m.indices![1];
      v.links.push({ target: trimSpace(l.s.slice(g[0], g[1])), kind: 'wiki', line: i + 1 });
    }
    for (const m of masked.matchAll(reMdLink)) {
      const g = m.indices![1];
      v.links.push({ target: l.s.slice(g[0], g[1]), kind: 'md', line: i + 1 });
    }
  });
  return v;
}

export function planNoteOutline(text: string, raw: unknown, ctx: PlanCtx): Plan {
  argsObj(raw, []);
  needMarkdown(ctx);
  return { edits: [], result: readOutline(text, ctx) };
}

export function planNoteAppend(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['text', 'heading']);
  const txt = argStr(a, 'text');
  const heading = argStr(a, 'heading');
  needMarkdown(ctx);
  let body = trimSet(txt.replace(/\r\n|\r/g, '\n'), '\n');
  if (trimSpace(body) === '') throw errf(ErrInvalidArgs, 'text is empty');
  const eol = eolOf(text);
  body = body.replaceAll('\n', eol);
  const ls = scanMarkdown(text);
  let at: number;
  let pre: string;
  try {
    ({ at, pre } = sectionInsert(text, ls, heading, false));
  } catch (e) {
    throw withFresh(e, text, ctx);
  }
  const ins = pre + body + eol;
  return { edits: [{ from: at, to: at, insert: ins }], result: { line: countNL(text.slice(0, at) + pre) + 1 } };
}

export function planNoteEdit(text: string, raw: unknown, ctx: PlanCtx): Plan {
  void ctx;
  const a = argsObj(raw, ['edits']);
  const list = a.edits;
  if (list != null && !Array.isArray(list)) throw errf(ErrInvalidArgs, 'args: edits must be a list');
  const items = (list ?? []) as unknown[];
  if (items.length === 0 || items.length > 50) throw errf(ErrInvalidArgs, '1 to 50 edits');
  const es: Edit[] = [];
  items.forEach((x, k) => {
    if (!isRecord(x)) throw errf(ErrInvalidArgs, `edit ${k}: not an object`);
    const o = argsObj(x, ['old_text', 'new_text', 'occurrence']);
    const old = argStr(o, 'old_text');
    const nw = argStr(o, 'new_text');
    const occurrence = argIntPtr(o, 'occurrence') ?? 0;
    if (old === '') throw errf(ErrInvalidArgs, `edit ${k}: old_text is empty`);
    const hits: number[] = [];
    for (let i = 0; ; ) {
      const j = text.indexOf(old, i);
      if (j < 0) break;
      hits.push(j);
      i = j + 1;
    }
    const fresh = { hash: hash(text), length: text.length };
    if (!hits.length) throw errf(ErrStaleAddress, `edit ${k}: old_text not found`, { fresh });
    let pos = hits[0];
    if (occurrence > 0) {
      if (occurrence > hits.length) throw errf(ErrStaleAddress, `edit ${k}: occurrence ${occurrence} not found`, { fresh });
      pos = hits[occurrence - 1];
    } else if (hits.length > 1) {
      throw errf(ErrAmbiguous, 'old_text occurs more than once; pass occurrence', { edit: k, occurrences: hits.length, fresh });
    }
    const d = diffRange(old, nw, pos);
    if (d) es.push(d);
  });
  let n: Edit[];
  try {
    n = normalize(text, es);
  } catch {
    throw errf(ErrInvalidArgs, 'edits overlap');
  }
  return { edits: n, result: { edits: n.length } };
}

export function decodeMetaPatch(raw: unknown): MetaPatch {
  const a = argsObj(raw, ['set', 'unset']);
  const p: MetaPatch = {};
  const set = argObj(a, 'set');
  if (set) p.set = set;
  if (a.unset != null) {
    if (!Array.isArray(a.unset) || a.unset.some((x) => typeof x !== 'string')) throw errf(ErrInvalidArgs, 'args: unset must be a list of strings');
    p.unset = a.unset as string[];
  }
  return p;
}

export function planNoteMetaSet(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const p = decodeMetaPatch(raw);
  if (ctx.kind === 'canvas') throw errf(ErrWrongKind, 'canvases have no frontmatter');
  validateMetaPatch(p);
  checkIssueType(text, ctx, p);
  checkIssueLinks(text, ctx, p);
  const plan: Plan = { edits: [], result: { keys: Object.keys(p.set ?? {}).length + (p.unset ?? []).length } };
  withMeta(text, ctx, plan, p);
  return plan;
}

/** LUMI-289 (SPEC-PROJECTS-V2 §4.2): `type` on an issue (`lumi: issue`,
 *  already or in the same patch) must name a type of the book's
 *  issue_types registry (the defaults when the book sets none) and is
 *  written as the type's id; on any other note it is a free string. */
function checkIssueType(text: string, ctx: PlanCtx, p: MetaPatch): void {
  const set = p.set;
  if (!set || !Object.prototype.hasOwnProperty.call(set, 'type')) return;
  const v = set.type;
  if (typeof v !== 'string' || v.trim() === '') throw errf(ErrInvalidArgs, 'type is a non-empty string');
  let lumi = currentMeta(text, ctx)?.lumi;
  if (typeof set.lumi === 'string') lumi = set.lumi;
  if (lumi !== 'issue') return;
  const t = issueRegistry(ctx).type(v);
  if (!t) throw errf(ErrInvalidArgs, `type ${JSON.stringify(v)} is not one of the book's issue types`);
  set.type = t.id;
}

/** The ops address of the task on `line` (0-based) of `text`, or null
 *  when the planners do not see a task there (fenced, quoted, `[é]`). */
export function taskAddrAtLine(text: string, line: number): { addr: LineAddr; checked: boolean } | null {
  const ls = scanMarkdown(text);
  const l = ls[line];
  if (!l || !isTask(l)) return null;
  return { addr: lineAddrOf(ls, line, isTask), checked: l.checked };
}
