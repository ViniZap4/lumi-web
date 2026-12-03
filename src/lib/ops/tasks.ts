// Task toggles as `task.toggle` (SPEC-OPS §7.2, §11). Every surface that
// flips a checkbox (Live Preview, the split preview, the reader) finds
// the task by the offset of its box character, turns it into a content
// address ({h, n} or {id}) and plans the op with the shared planner. The
// address survives edits elsewhere in the note, so the same call can go
// to the executor when no live session holds the note.
//
// Only the markdown planners are imported (not the board/canvas ones):
// this module rides in the editor chunk.

import type { Ctx } from './core.ts';
import { tryPlanner } from './run-core.ts';
import { scanMarkdown, isTask, lineAddrOf, planTaskToggle as planTaskToggleOp, planTaskSetStatus as planTaskSetStatusOp, type LineAddr } from './markdown-ops.ts';
import type { Edit } from './edits.ts';

export interface TaskToggleCall {
  op: 'task.toggle';
  args: { task: LineAddr; checked: boolean };
}

function lineIndexAt(text: string, pos: number): number {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < pos; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/**
 * The `task.toggle` call for the task whose box character is at `box`
 * (the offset of `x` / ` ` inside `[ ]`), with an explicit `checked` so
 * a retry is idempotent. Null when the planners see no task there (a
 * task inside a quote or a list the renderer reads differently): the
 * caller then keeps its one-character change.
 */
export function taskToggleCallAt(text: string, box: number): TaskToggleCall | null {
  const ls = scanMarkdown(text);
  const i = lineIndexAt(text, box);
  const l = ls[i];
  if (!l || !isTask(l) || l.box !== box) return null;
  return { op: 'task.toggle', args: { task: lineAddrOf(ls, i, isTask), checked: !l.checked } };
}

/** Plans a toggle call against `text` (which may have moved on since the
 *  call was made: the address re-resolves). */
export function planTaskToggle(text: string, call: TaskToggleCall, ctx: Ctx = {}): { ok: true; edits: Edit[] } | { ok: false; code: string; message_pt: string } {
  const r = tryPlanner(planTaskToggleOp, text, call.args, { kind: 'markdown', ...ctx });
  return r.ok ? { ok: true, edits: r.out.edits } : { ok: false, code: r.error.code, message_pt: r.error.message_pt };
}

/** The toggle of the task whose box is at `box`, planned on `text`; null
 *  when the planners see no task there. */
export function taskToggleEditsAt(text: string, box: number, ctx: Ctx = {}): Edit[] | null {
  const call = taskToggleCallAt(text, box);
  if (!call) return null;
  const p = planTaskToggle(text, call, ctx);
  return p.ok ? p.edits : null;
}

/** A status change of task.setStatus (SPEC-PROJECTS §2.4): a registry
 *  symbol, or `cycle` (advance to `next`), and/or a modifier
 *  (`!` `?` `*`, `""` clears; omitted keeps). */
export interface TaskStatusChange {
  symbol?: string;
  cycle?: boolean;
  modifier?: string;
}

export interface TaskStatusCall {
  op: 'task.setStatus';
  args: { task: LineAddr } & TaskStatusChange;
}

/** The `task.setStatus` call for the task whose status character is at
 *  `box` (click-to-cycle, the status picker), or null when the planners
 *  see no task there. */
export function taskStatusCallAt(text: string, box: number, change: TaskStatusChange): TaskStatusCall | null {
  const ls = scanMarkdown(text);
  const i = lineIndexAt(text, box);
  const l = ls[i];
  if (!l || !isTask(l) || l.box !== box) return null;
  const args: TaskStatusCall['args'] = { task: lineAddrOf(ls, i, isTask) };
  if (change.symbol !== undefined) args.symbol = change.symbol;
  if (change.cycle) args.cycle = true;
  if (change.modifier !== undefined) args.modifier = change.modifier;
  return { op: 'task.setStatus', args };
}

/** Plans a status call against `text` (the address re-resolves).
 *  `ctx.task_statuses` carries the book's registry. */
export function planTaskStatus(text: string, call: TaskStatusCall, ctx: Ctx = {}): { ok: true; edits: Edit[]; result: unknown } | { ok: false; code: string; message_pt: string } {
  const r = tryPlanner(planTaskSetStatusOp, text, call.args, { kind: 'markdown', ...ctx });
  return r.ok ? { ok: true, edits: r.out.edits, result: r.out.result } : { ok: false, code: r.error.code, message_pt: r.error.message_pt };
}

/** The status change of the task whose box is at `box`, planned on
 *  `text`; null when there is no task there or the change is refused. */
export function taskStatusEditsAt(text: string, box: number, change: TaskStatusChange, ctx: Ctx = {}): Edit[] | null {
  const call = taskStatusCallAt(text, box, change);
  if (!call) return null;
  const p = planTaskStatus(text, call, ctx);
  return p.ok ? p.edits : null;
}
