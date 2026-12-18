// Status changes shared by task.setStatus (markdown) and card.setStatus
// (boards): the edit of the status character and modifier, the ✅/❌
// stamps, and the resolution of {symbol | cycle, modifier} args against
// the book's registry (port of the planner half of go/ops/status.go).
// Kept apart from @lumi/lfm/status so the registry stays dependency-free and
// apart from board.ts so the editor chunk only pulls the markdown half.

import { ErrInvalidArgs, argBool, argStrPtr, errf, type PlanCtx } from './core.ts';
import { shift, type Edit } from './edits.ts';
import { emptyMetaChange, metaOf, planLineMeta } from './tokens.ts';
import { isModifier, parseCheckbox, statusDone, type StatusSet, type TaskStatus } from '@lumi/lfm/status';

/** Plans a status change on one line: the status character at
 *  line[box:box+boxLen], the modifier right after it (only when mod is
 *  not undefined), and the ✅/❌ stamps when ctx.stamp(). Offsets in the
 *  result are absolute (lineStart added). */
export function statusEdits(
  line: string,
  lineStart: number,
  box: number,
  boxLen: number,
  curSym: string,
  curMod: string,
  sym: string,
  mod: string | undefined,
  from: TaskStatus,
  to: TaskStatus,
  ctx: PlanCtx,
): Edit[] {
  const es: Edit[] = [];
  if (sym !== curSym) es.push({ from: lineStart + box, to: lineStart + box + boxLen, insert: sym });
  if (mod !== undefined && mod !== curMod) {
    const p = lineStart + box + boxLen;
    es.push({ from: p, to: p + curMod.length, insert: mod });
  }
  if (ctx.stamp() && from.type !== to.type) {
    const m = metaOf(line);
    const ch = emptyMetaChange();
    if (to.type === 'DONE' && !m.done) ch.set.done = { set: true, null: false, s: ctx.today() };
    else if (to.type !== 'DONE' && m.done) ch.set.done = { set: true, null: true, s: '' };
    if (to.type === 'CANCELLED' && !m.cancelled) ch.set.cancelled = { set: true, null: false, s: ctx.today() };
    else if (to.type !== 'CANCELLED' && m.cancelled) ch.set.cancelled = { set: true, null: true, s: '' };
    let le: Edit[] = [];
    try {
      le = planLineMeta(line, ch);
    } catch {
      le = [];
    }
    if (le.length) es.push(...shift(le, lineStart));
  }
  return es;
}

/** The shared args of task.setStatus / card.setStatus. */
export interface StatusArgs {
  symbol?: string;
  cycle: boolean;
  modifier?: string;
}

export function decodeStatusArgs(a: Record<string, unknown>): StatusArgs {
  return { symbol: argStrPtr(a, 'symbol'), cycle: argBool(a, 'cycle'), modifier: argStrPtr(a, 'modifier') };
}

/** Resolves the new symbol and modifier against the registry. */
export function statusTarget(a: StatusArgs, set: StatusSet, cur: string): { sym: string; mod: string | undefined } {
  if (a.symbol !== undefined && a.cycle) throw errf(ErrInvalidArgs, 'pass symbol or cycle, not both');
  if (a.symbol === undefined && !a.cycle && a.modifier === undefined) throw errf(ErrInvalidArgs, 'pass symbol, cycle or modifier');
  let sym = cur;
  if (a.symbol !== undefined) {
    sym = a.symbol;
    if ([...sym].length !== 1) throw errf(ErrInvalidArgs, 'symbol is one character');
    if (!parseCheckbox('[' + sym + ']', 0)) throw errf(ErrInvalidArgs, `invalid symbol ${JSON.stringify(sym)}`);
    if (!set.known(sym)) throw errf(ErrInvalidArgs, `symbol ${JSON.stringify(sym)} is not in the book's task statuses`);
  } else if (a.cycle) sym = set.of(cur).next;
  if (a.modifier !== undefined && a.modifier !== '' && (a.modifier.length !== 1 || !isModifier(a.modifier))) {
    throw errf(ErrInvalidArgs, 'modifier is one of ! ? * (or empty to clear)');
  }
  return { sym, mod: a.modifier };
}

/** The modifier after a change (mod undefined = keep). */
export function modAfter(cur: string, mod: string | undefined): string {
  return mod !== undefined ? mod : cur;
}

/** Whether a card's status counts as finished (Go ctx.cardDone). */
export function cardDone(ctx: PlanCtx, c: { hasCheckbox: boolean; status: string }): boolean {
  return c.hasCheckbox && statusDone(ctx.statuses().of(c.status));
}
