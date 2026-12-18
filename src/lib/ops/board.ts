// Board ops: card.*, lane.*, board.read (SPEC-OPS §7.3, §7.4), port of
// go/ops board.go.

import { followArg, withCardFollow } from './quadro-ops.ts';
import { boardFlowOf, boardFlowRenamed, boardFlowWithout, planBoardFlowMeta } from './boardflow.ts';
import {
  ErrAmbiguous,
  ErrInvalidArgs,
  ErrStaleAddress,
  ErrWrongKind,
  argBool,
  argBoolPtr,
  argIntPtr,
  argStr,
  argsObj,
  errf,
  goCompare,
  hash,
  isRecord,
  lineAt,
  oneLine,
  trimRight,
  trimSpace,
  type PlanCtx,
} from './core.ts';
import { apply, deltaOf, diffRange, normalize, shift, type Edit } from './edits.ts';
import {
  cardBody,
  cardDeleteRange,
  cardInsertion,
  cardLines,
  laneBlock,
  laneInsertion,
  parseKanban,
  type Board,
  type Card,
  type Lane,
} from './kanban.ts';
import { currentMeta, withMeta, type MetaPatch } from './meta.ts';
import { nextOccurrenceLines } from './dates.ts';
import { appendTokenFirstLine, decodeMetaChange, doneChange, maskCode, metaIsZero, metaOf, planLineMeta, reTokID, tokenText, type CardMeta } from './tokens.ts';
import type { Plan } from './plan.ts';
import { statusDone, statusIsTask, statusView, type StatusView } from '@lumi/lfm/status';
import { cardDone, decodeStatusArgs, modAfter, statusEdits, statusTarget } from './status-ops.ts';

/** A card address (SPEC-OPS §5.1). `at` is a live-client extension: the
 *  card's start offset in the planned text (keys and mouse address
 *  cards by live offsets, §5.1); it never travels on the wire. */
export interface CardAddr {
  id?: string;
  lane?: string;
  h?: string;
  i: number;
  at?: number;
}

/** A lane by title, with an index hint for duplicate titles. */
export interface LaneRef {
  title: string;
  i?: number;
}

export function decodeLaneRef(v: unknown, k = 'lane'): LaneRef {
  if (typeof v === 'string') return { title: v };
  if (!isRecord(v)) throw errf(ErrInvalidArgs, `args: ${k} must be a title or {title, i}`);
  const o = argsObj(v, ['title', 'i']);
  const r: LaneRef = { title: argStr(o, 'title') };
  const i = argIntPtr(o, 'i');
  if (i !== undefined) r.i = i;
  return r;
}

export function decodeCardAddr(v: unknown, k = 'card'): CardAddr {
  if (v == null) return { i: 0 };
  if (!isRecord(v)) throw errf(ErrInvalidArgs, `args: ${k} must be an object`);
  const o = argsObj(v, ['id', 'lane', 'h', 'i', 'at']);
  const a: CardAddr = { i: argIntPtr(o, 'i') ?? 0 };
  const id = argStr(o, 'id');
  const lane = argStr(o, 'lane');
  const h = argStr(o, 'h');
  if (id) a.id = id;
  if (lane) a.lane = lane;
  if (h) a.h = h;
  const at = argIntPtr(o, 'at');
  if (at !== undefined) a.at = at;
  return a;
}

/** The address hash of a card: its lines without the final EOL. */
export function cardHash(b: Board, c: Card): string {
  return hash(b.text.slice(c.start, c.textEnd));
}

export function firstLine(b: Board, c: Card): string {
  const l = lineAt(b.text, c.start);
  return b.text.slice(c.start, l.cEnd);
}

export function cardID(b: Board, c: Card): string {
  const m = reTokID.exec(maskCode(firstLine(b, c)));
  return m ? m[1] : '';
}

/** The wire address of a card (omitempty fields left out). */
export function addrOf(b: Board, c: Card): CardAddr {
  const id = cardID(b, c);
  const lane = b.lanes[c.lane].title;
  return { ...(id ? { id } : {}), ...(lane ? { lane } : {}), h: cardHash(b, c), i: c.index };
}

export function staleBoard(b: Board, ctx: PlanCtx, msg: string) {
  return errf(ErrStaleAddress, msg, { fresh: readBoard(b, ctx) });
}

export function resolveLane(b: Board, ctx: PlanCtx, r: LaneRef): Lane {
  const hits = b.lanes.filter((l) => l.title === r.title);
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw staleBoard(b, ctx, `lane "${r.title}" not found`);
  if (r.i !== undefined) {
    for (const l of hits) if (l.index === r.i) return l;
  }
  throw errf(ErrAmbiguous, `${hits.length} lanes are titled "${r.title}"; pass {title, i}`, { fresh: readBoard(b, ctx) });
}

export function resolveCard(b: Board, ctx: PlanCtx, a: CardAddr): Card {
  if (a.at !== undefined) {
    for (const l of b.lanes) for (const c of l.cards) if (c.start === a.at) return c;
    throw staleBoard(b, ctx, 'no card starts at the given offset');
  }
  if (a.id) {
    let hit: Card | null = null;
    for (const l of b.lanes) {
      for (const c of l.cards) {
        if (cardID(b, c) === a.id) {
          if (hit) throw errf(ErrAmbiguous, 'two cards carry ^' + a.id, { fresh: readBoard(b, ctx) });
          hit = c;
        }
      }
    }
    if (!hit) throw staleBoard(b, ctx, `no card carries ^${a.id}`);
    return hit;
  }
  if (!a.h) throw errf(ErrInvalidArgs, 'card address needs id or h');
  const laneTitle = a.lane ?? '';
  // 1. the hinted slot
  for (const l of b.lanes) {
    if (l.title === laneTitle && a.i >= 0 && a.i < l.cards.length && cardHash(b, l.cards[a.i]) === a.h) return l.cards[a.i];
  }
  // 2. any card with the hash: prefer the named lane, nearest to the hint
  const inLane: Card[] = [];
  const all: Card[] = [];
  for (const l of b.lanes) {
    for (const c of l.cards) {
      if (cardHash(b, c) === a.h) {
        all.push(c);
        if (l.title === laneTitle) inLane.push(c);
      }
    }
  }
  const amb = () => errf(ErrAmbiguous, `card address matches ${all.length} cards`, { fresh: readBoard(b, ctx) });
  if (!all.length) throw staleBoard(b, ctx, 'no card matches the address');
  if (all.length === 1) return all[0];
  if (inLane.length) {
    let best: Card | null = null;
    let bd = 1 << 30;
    let tie = false;
    for (const c of inLane) {
      const d = Math.abs(c.index - a.i);
      if (d < bd) {
        best = c;
        bd = d;
        tie = false;
      } else if (d === bd) tie = true;
    }
    if (best && !tie) return best;
  }
  throw amb();
}

// ---- read ---------------------------------------------------------------

export interface BoardCardView {
  addr: CardAddr;
  text: string;
  checked: boolean;
  status?: StatusView;
  meta?: CardMeta;
}

export interface BoardLaneView {
  title: string;
  complete?: boolean;
  wip?: number;
  cards: BoardCardView[];
}

export interface BoardView {
  format?: string;
  lanes: BoardLaneView[];
}

export function wipMap(meta: Record<string, unknown> | null | undefined): Map<string, number> {
  const out = new Map<string, number>();
  const m = meta?.['lumi-wip'];
  if (isRecord(m)) {
    for (const [k, v] of Object.entries(m)) if (typeof v === 'number') out.set(k, Math.trunc(v));
  }
  return out;
}

export function readBoard(b: Board, ctx: PlanCtx): BoardView {
  const wip = wipMap(currentMeta(b.text, ctx));
  const v: BoardView = { lanes: [] };
  if (b.format) v.format = b.format;
  for (const l of b.lanes) {
    const lv: BoardLaneView = { title: l.title, cards: [] };
    if (l.complete) lv.complete = true;
    const n = wip.get(l.title);
    if (n) lv.wip = n;
    for (const c of l.cards) {
      const cv: BoardCardView = { addr: addrOf(b, c), text: c.text, checked: cardDone(ctx, c) };
      if (c.hasCheckbox) {
        const sv = statusView(ctx.statuses(), c.status, c.modifier);
        if (sv) cv.status = sv;
      }
      const m = metaOf(firstLine(b, c));
      if (!metaIsZero(m)) cv.meta = m;
      lv.cards.push(cv);
    }
    v.lanes.push(lv);
  }
  return v;
}

export function needBoard(text: string, ctx: PlanCtx): Board {
  if (ctx.kind !== '' && ctx.kind !== 'board') throw errf(ErrWrongKind, `op applies to boards, note is ${ctx.kind}`);
  return parseKanban(text);
}

export function planBoardRead(text: string, raw: unknown, ctx: PlanCtx): Plan {
  argsObj(raw, []);
  const b = needBoard(text, ctx);
  return { edits: [], result: readBoard(b, ctx) };
}

// ---- card ops ------------------------------------------------------------

export function newCardAddr(lane: string, body: string, index: number): CardAddr {
  const m = reTokID.exec(maskCode(body.split('\n', 1)[0]));
  return { ...(m ? { id: m[1] } : {}), ...(lane ? { lane } : {}), h: hash(body), i: index };
}

export function laneIndexAfter(lane: Lane, index: number, skip: Card | null): number {
  const n = lane.cards.filter((c) => c !== skip).length;
  return Math.max(0, Math.min(index, n));
}

export function planCardAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['lane', 'text', 'index', 'checked']);
  const laneRef = decodeLaneRef(a.lane ?? '');
  const txt = argStr(a, 'text');
  const index = argIntPtr(a, 'index');
  const checked = argBool(a, 'checked');
  if (trimSpace(txt) === '') throw errf(ErrInvalidArgs, 'text is empty');
  const b = needBoard(text, ctx);
  const lane = resolveLane(b, ctx, laneRef);
  const idx = laneIndexAfter(lane, index ?? lane.cards.length, null);
  let body = trimRight(txt, ' \t\r\n');
  if (ctx.stamp()) body = appendTokenFirstLine(body, tokenText('created', ctx.today()));
  const lines = cardLines(body, checked, b.marker, b.indent, b.eol);
  const ins = cardInsertion(b, lane, idx, null);
  return {
    edits: [{ from: ins.at, to: ins.at, insert: ins.before + lines + ins.after }],
    result: { card: newCardAddr(lane.title, lines, idx) },
  };
}

export function planCardEdit(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card', 'text']);
  const addr = decodeCardAddr(a.card);
  const txt = argStr(a, 'text');
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const norm = trimRight(txt.replace(/\r\n|\r/g, '\n'), ' \t\n\r\f\v');
  if (norm === '') throw errf(ErrInvalidArgs, 'text is empty; use card.delete');
  const parts = norm.split('\n');
  // The persistent ^id stays on the first line unless the new text has one.
  const id = cardID(b, c);
  if (id && !reTokID.test(maskCode(' ' + parts[0]))) parts[0] = trimRight(parts[0], ' \t') + ' ^' + id;
  const ind = c.indent || b.indent;
  for (let i = 1; i < parts.length; i++) parts[i] = parts[i] === '' ? ind : ind + parts[i];
  const next = parts.join(b.eol);
  const edits: Edit[] = [];
  const e = diffRange(b.text.slice(c.textStart, c.textEnd), next, c.textStart);
  if (e) edits.push(e);
  const body = b.text.slice(c.start, c.textStart) + next;
  return { edits, result: { card: newCardAddr(b.lanes[c.lane].title, body, c.index) } };
}

/** Sets a card's checkbox (toggle and moves), plus stamps. */
export function checkEdits(b: Board, c: Card, checked: boolean, ctx: PlanCtx): Edit[] {
  const out: Edit[] = [];
  const set = ctx.statuses();
  if (c.hasCheckbox) {
    const st = set.of(c.status);
    if (statusIsTask(st) && statusDone(st) !== checked) out.push({ from: c.checkOffset, to: c.checkOffset + c.checkLen, insert: checked ? set.doneSymbol() : set.todoSymbol() });
  } else if (checked) out.push({ from: c.textStart, to: c.textStart, insert: '[x] ' });
  if (ctx.stamp()) {
    const ls = lineAt(b.text, c.start).start;
    const first = firstLine(b, c);
    const done = metaOf(first).done;
    let es: Edit[] = [];
    if (checked) {
      if (!done) es = planLineMeta(first, doneChange(ctx.today()));
    } else if (done) es = planLineMeta(first, doneChange(null));
    if (es.length) out.push(...shift(es, ls));
  }
  return out;
}

/** Re-parses text and returns the address of (lane, index). */
export function cardAddrIn(text: string, laneTitle: string, laneIdx: number, index: number): CardAddr {
  const b = parseKanban(text);
  if (laneIdx < b.lanes.length && index < b.lanes[laneIdx].cards.length) return addrOf(b, b.lanes[laneIdx].cards[index]);
  return { ...(laneTitle ? { lane: laneTitle } : {}), i: index };
}

export function planCardToggle(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card', 'checked', 'follow']);
  const addr = decodeCardAddr(a.card);
  const checked = argBoolPtr(a, 'checked');
  const on = followArg(a);
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const set = ctx.statuses();
  const cur = c.hasCheckbox ? set.of(c.status) : set.of(' ');
  if (!statusIsTask(cur)) throw errf(ErrInvalidArgs, `[${cur.symbol}] is not a task status; use card.setStatus`);
  const want = checked ?? !statusDone(cur);
  let sym = cur.symbol;
  if (want !== statusDone(cur)) sym = want ? set.doneSymbol() : set.todoSymbol();
  if ((c.hasCheckbox && sym === cur.symbol) || (!c.hasCheckbox && !want)) {
    // no status change: the toggle still (re)stamps
    const es = checkEdits(b, c, want, ctx);
    const after = apply(b.text, normalize(b.text, es));
    const res: Record<string, unknown> = { checked: want, card: cardAddrIn(after, b.lanes[c.lane].title, c.lane, c.index) };
    const v = statusView(set, c.status, c.modifier);
    if (v) res.status = v;
    return { edits: es, result: res };
  }
  return withCardFollow(text, b, c, ctx, on, planCardStatusChange(b, c, sym, undefined, ctx));
}

/** card.setStatus {card, symbol? | cycle?, modifier?} (SPEC-PROJECTS §2.4). */
export function planCardSetStatus(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card', 'symbol', 'cycle', 'modifier', 'follow']);
  const addr = decodeCardAddr(a.card);
  const sa = decodeStatusArgs(a);
  const on = followArg(a);
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const { sym, mod } = statusTarget(sa, ctx.statuses(), c.hasCheckbox ? c.status : ' ');
  return withCardFollow(text, b, c, ctx, on, planCardStatusChange(b, c, sym, mod, ctx));
}

/** Sets a card's status (a card without a checkbox gets
 *  `[<sym><mod>] `) with the same stamps and recurrence as tasks. */
export function planCardStatusChange(b: Board, c: Card, sym: string, mod: string | undefined, ctx: PlanCtx): Plan {
  const set = ctx.statuses();
  const first = firstLine(b, c);
  let es: Edit[];
  const from = c.hasCheckbox ? set.of(c.status) : set.of(' ');
  const copy = set.of(sym).type === 'DONE' && !statusDone(from) ? nextCardOccurrence(b, c, ctx.today()) : null;
  const sctx = copy != null ? ctx.stamped() : ctx; // the completed occurrence keeps its ✅
  if (c.hasCheckbox) {
    es = statusEdits(first, c.start, c.checkOffset - c.start, c.checkLen, c.status, c.modifier, sym, mod, from, set.of(sym), sctx);
  } else {
    const m = mod ?? '';
    es = [{ from: c.textStart, to: c.textStart, insert: '[' + sym + m + '] ' }];
    // stamps on the line as it will read after the insert
    es.push(...statusEdits(first, c.start, 0, 0, sym, m, sym, undefined, from, set.of(sym), sctx));
  }
  let idx = c.index;
  let recurred = false;
  if (copy != null) {
    es.push({ from: c.start, to: c.start, insert: copy + b.eol });
    idx = c.index + 1;
    recurred = true;
  }
  const after = apply(b.text, normalize(b.text, es));
  const lane = b.lanes[c.lane].title;
  const res: Record<string, unknown> = { checked: statusDone(set.of(sym)), card: cardAddrIn(after, lane, c.lane, idx) };
  const v = statusView(set, sym, modAfter(c.modifier, mod));
  if (v) res.status = v;
  if (recurred) res.next = cardAddrIn(after, lane, c.lane, c.index);
  return { edits: es, result: res };
}

/** The text of a recurring card's next occurrence (unchecked, dates
 *  shifted, no ^id), or null. */
function nextCardOccurrence(b: Board, c: Card, today: string): string | null {
  const lines = cardBody(b, c).split('\n');
  const crs = lines.map((l, i) => {
    if (l.endsWith('\r')) {
      lines[i] = l.slice(0, -1);
      return true;
    }
    return false;
  });
  const nx = nextOccurrenceLines(lines, today);
  if (!nx) return null;
  if (c.hasCheckbox) {
    const rel = c.checkOffset - c.start;
    nx[0] = nx[0].slice(0, rel) + ' ' + nx[0].slice(rel + c.checkLen);
  }
  return nx.map((l, i) => (crs[i] ? l + '\r' : l)).join('\n');
}

export function planCardDelete(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card']);
  const addr = decodeCardAddr(a.card);
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const [f, t] = cardDeleteRange(b, c);
  return { edits: [{ from: f, to: t, insert: '' }], result: { deleted: addrOf(b, c) } };
}

/** The card's lines adjusted for a lane change (Complete lanes check
 *  the box; leaving one unchecks it; stamps follow). */
export function movedBody(b: Board, c: Card, from: Lane, to: Lane, ctx: PlanCtx): string {
  const body = cardBody(b, c);
  if (from === to || from.complete === to.complete) return body;
  const es = checkEdits(b, c, to.complete, ctx);
  if (!es.length) return body;
  const n = normalize(b.text, es);
  return apply(b.text, n).slice(c.start, c.textEnd + deltaOf(n));
}

export function planCardMove(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card', 'to_lane', 'to_index']);
  const addr = decodeCardAddr(a.card);
  const toLane = a.to_lane == null ? null : decodeLaneRef(a.to_lane, 'to_lane');
  const toIndex = argIntPtr(a, 'to_index');
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const from = b.lanes[c.lane];
  const to = toLane ? resolveLane(b, ctx, toLane) : from;
  let idx = toIndex ?? 1 << 30;
  if (idx < 0) throw errf(ErrInvalidArgs, 'to_index must be ≥ 0');
  idx = laneIndexAfter(to, idx, c);
  const edits: Edit[] = [];
  if (!(to === from && idx === c.index)) {
    const ins = cardInsertion(b, to, idx, c);
    const [df, dt] = cardDeleteRange(b, c);
    if (!(to === from && ins.at >= df && ins.at <= dt)) {
      const body = movedBody(b, c, from, to, ctx);
      edits.push({ from: df, to: dt, insert: '' }, { from: ins.at, to: ins.at, insert: ins.before + body + ins.after });
    }
  }
  const after = apply(b.text, normalize(b.text, edits));
  return { edits, result: { card: cardAddrIn(after, to.title, to.index, idx) } };
}

export function planCardSetMeta(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card', 'set', 'tags', 'assignees']);
  const addr = decodeCardAddr(a.card);
  const ch = decodeMetaChange(a);
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const first = firstLine(b, c);
  // Tokens live after the marker/checkbox: plan on the content part.
  const off = c.textStart - c.start;
  const edits = shift(planLineMeta(first.slice(off), ch), c.textStart);
  const after = apply(b.text, normalize(b.text, edits));
  const ab = parseKanban(after);
  const nc = ab.lanes[c.lane].cards[c.index];
  return { edits, result: { card: addrOf(ab, nc), meta: metaOf(firstLine(ab, nc)) } };
}

// ---- archive ----------------------------------------------------------------

export function planCardArchive(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card']);
  const addr = decodeCardAddr(a.card);
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const [df, dt] = cardDeleteRange(b, c);
  const eol = b.eol;
  const body = cardBody(b, c);
  const t = b.text;
  let ins: Edit;
  // Find `## Archive` after the `***` divider in the footer.
  let archEnd = -1;
  let hasArchive = false;
  const end = b.settings[0] >= 0 ? b.settings[0] : t.length;
  const head = t.slice(0, end);
  for (let i = 0; i < head.length; ) {
    const nl = head.indexOf('\n', i);
    const lEnd = nl < 0 ? head.length : nl + 1;
    let cEnd = nl < 0 ? head.length : nl;
    if (cEnd > i && head[cEnd - 1] === '\r') cEnd--;
    const s = head.slice(i, cEnd);
    if (i >= b.footerStart) {
      if (!hasArchive && /^##(?:[ \t]+(.*?))?[ \t]*$/s.test(s) && trimSpace(s.slice(2)) === 'Archive') {
        hasArchive = true;
        archEnd = lEnd;
      } else if (hasArchive && trimSpace(s) !== '') archEnd = lEnd;
    }
    i = lEnd;
  }
  if (hasArchive) {
    const pre = archEnd > 0 && t[archEnd - 1] !== '\n' ? eol : '';
    ins = { from: archEnd, to: archEnd, insert: pre + body + eol };
  } else {
    const at = end;
    const before = t.slice(0, at);
    let pre = '';
    if (before === '' || before.endsWith(eol + eol)) pre = '';
    else if (before.endsWith('\n')) pre = eol;
    else pre = eol + eol;
    const tail = at < t.length ? eol + eol : eol;
    ins = { from: at, to: at, insert: pre + '***' + eol + eol + '## Archive' + eol + eol + body + eol + tail };
  }
  return { edits: [{ from: df, to: dt, insert: '' }, ins], result: { archived: addrOf(b, c) } };
}

// ---- lane ops -------------------------------------------------------------

export function planLaneAdd(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['title', 'index']);
  const title = oneLine(argStr(a, 'title'));
  const index = argIntPtr(a, 'index');
  if (title === '') throw errf(ErrInvalidArgs, 'title is empty');
  const b = needBoard(text, ctx);
  const idx = index ?? b.lanes.length;
  const { at, prefix } = laneInsertion(b, idx, null);
  const eol = b.eol;
  const tail = at < b.text.length ? eol + eol + eol : eol + eol;
  return {
    edits: [{ from: at, to: at, insert: prefix + '## ' + title + tail }],
    result: { lane: title, index: Math.max(0, Math.min(idx, b.lanes.length)) },
  };
}

export function planLaneRename(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['lane', 'title']);
  const ref = decodeLaneRef(a.lane ?? '');
  const rawTitle = argStr(a, 'title');
  const b = needBoard(text, ctx);
  const l = resolveLane(b, ctx, ref);
  const title = oneLine(rawTitle);
  if (title === '') throw errf(ErrInvalidArgs, 'title is empty');
  const plan: Plan = { edits: [], result: { lane: title } };
  if (l.title === '' && l.titleStart === l.titleEnd) plan.edits = [{ from: l.titleStart, to: l.titleEnd, insert: ' ' + title }];
  else {
    const e = diffRange(l.title, title, l.titleStart);
    if (e) plan.edits = [e];
  }
  // WIP limits follow the rename.
  const w = wipMap(currentMeta(text, ctx));
  if (w.size > 0) {
    const n = w.get(l.title);
    if (n !== undefined && l.title !== title) {
      const m: Record<string, unknown> = {};
      for (const [k, v] of w) m[k] = v;
      delete m[l.title];
      m[title] = n;
      withMeta(text, ctx, plan, { set: { 'lumi-wip': m } });
    }
  }
  // lumi-flow follows the rename (SPEC-QUADRO-VIVO §2.2)
  const nf = boardFlowRenamed(boardFlowOf(text, b, ctx), l.title, title);
  if (nf) planBoardFlowMeta(text, ctx, plan, nf);
  return plan;
}

export function planLaneDelete(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['lane']);
  const ref = decodeLaneRef(a.lane ?? '');
  const b = needBoard(text, ctx);
  const l = resolveLane(b, ctx, ref);
  const plan: Plan = { edits: [{ from: l.start, to: l.end, insert: '' }], result: { lane: l.title, cards: l.cards.length } };
  // lumi-flow drops the lane (SPEC-QUADRO-VIVO §2.2); a flow left with no step goes
  const w = boardFlowWithout(boardFlowOf(text, b, ctx), l.title);
  if (w.removeAll) planBoardFlowMeta(text, ctx, plan, null);
  else if (w.flow) planBoardFlowMeta(text, ctx, plan, w.flow);
  return plan;
}

export function planLaneMove(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['lane', 'to_index']);
  const ref = decodeLaneRef(a.lane ?? '');
  const toIndex = argIntPtr(a, 'to_index') ?? 0;
  const b = needBoard(text, ctx);
  const l = resolveLane(b, ctx, ref);
  const to = Math.max(0, Math.min(toIndex, b.lanes.length - 1));
  const plan: Plan = { edits: [], result: { lane: l.title, index: to } };
  if (to === l.index) return plan;
  const { at, prefix } = laneInsertion(b, to, l);
  if (at === l.start) return plan;
  plan.edits = [{ from: l.start, to: l.end, insert: '' }, { from: at, to: at, insert: prefix + laneBlock(b, l) }];
  return plan;
}

export function planLaneSetWip(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['lane', 'limit']);
  const ref = decodeLaneRef(a.lane ?? '');
  const limit = argIntPtr(a, 'limit');
  if (limit !== undefined && limit < 1) throw errf(ErrInvalidArgs, 'limit must be ≥ 1, or null to clear');
  const b = needBoard(text, ctx);
  const l = resolveLane(b, ctx, ref);
  const w = wipMap(currentMeta(text, ctx));
  const m: Record<string, unknown> = {};
  for (const k of [...w.keys()].sort(goCompare)) m[k] = w.get(k);
  const plan: Plan = { edits: [], result: { lane: l.title, limit: limit ?? null } };
  if (limit === undefined) {
    if (!(l.title in m)) return plan;
    delete m[l.title];
  } else {
    if (w.get(l.title) === limit) return plan;
    m[l.title] = limit;
  }
  const p: MetaPatch = Object.keys(m).length === 0 ? { unset: ['lumi-wip'] } : { set: { 'lumi-wip': m } };
  withMeta(text, ctx, plan, p);
  return plan;
}

/** The card a live client holds: lane index + card index in `text`. */
export function liveCardAddr(text: string, lane: number, card: number): CardAddr | null {
  const b = parseKanban(text);
  const c = b.lanes[lane]?.cards[card];
  return c ? { ...addrOf(b, c), at: c.start } : null;
}
