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
import { scanMarkdown, isTask, lineAddrOf, planTaskToggle as planTaskToggleOp, type LineAddr } from './markdown-ops.ts';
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
