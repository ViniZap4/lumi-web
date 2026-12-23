// Status changes of a task marker (SPEC-PROJECTS §2.3) as the minimal
// ranged change on the text, for surfaces that change a marker locally
// before (or instead of) the planner: the optimistic reader update and
// the fallback when the planners do not see the task (inside a quote).
// The planners (`task.setStatus`, lib/ops) add the ✅/❌ stamps and
// recurrence; this never does.

import { fmt } from './i18n/core.svelte.ts';
import tn from './i18n/catalog/notes.ts';
import { isModifier, type StatusSet } from '@lumi/lfm/status';
import { drawnTasks, renderTaskStatuses, taskAtPlace, type TaskMarker, type TaskPlace } from './markdown.ts';

/** A click (`cycle`), a picked status and/or modifier (`""` clears). */
export type StatusChange = { cycle: true; modifier?: undefined; symbol?: undefined } | { symbol?: string; modifier?: string; cycle?: undefined };

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

/** The task.setStatus args of a change (address added by the caller). */
export function statusArgs(ch: StatusChange): { cycle?: true; symbol?: string; modifier?: string } {
  if (ch.cycle) return { cycle: true };
  const a: { symbol?: string; modifier?: string } = {};
  if (ch.symbol !== undefined) a.symbol = ch.symbol;
  if (ch.modifier !== undefined) a.modifier = ch.modifier;
  return a;
}

/** The text changes that apply `ch` to the marker `m` (empty = no-op). */
export function markerChanges(m: TaskMarker, ch: StatusChange, set: StatusSet = renderTaskStatuses()): TextChange[] {
  const out: TextChange[] = [];
  const sym = ch.cycle ? set.of(m.symbol).next || m.symbol : (ch.symbol ?? m.symbol);
  if (sym !== m.symbol) out.push({ from: m.box, to: m.box + 1, insert: sym });
  if (ch.modifier !== undefined && ch.modifier !== m.modifier && (ch.modifier === '' || isModifier(ch.modifier))) {
    out.push({ from: m.box + 1, to: m.box + 1 + m.modifier.length, insert: ch.modifier });
  }
  return out;
}

/** The changes for the task drawn at `at`; null when its line is not in
 *  `src` as it was drawn. */
export function taskStatusChanges(src: string, at: TaskPlace, ch: StatusChange, set: StatusSet = renderTaskStatuses()): { marker: TaskMarker; changes: TextChange[] } | null {
  const m = taskAtPlace(src, at);
  if (!m) return null;
  return { marker: m, changes: markerChanges(m, ch, set) };
}

/** Applies non-overlapping changes (any order) to a string. */
export function applyChanges(src: string, changes: readonly TextChange[]): string {
  return [...changes].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), src);
}

/** The place in `now` of the task drawn at `at` from `drawn`, a text that
 *  may be behind: the same line while nothing above it changed, or the one
 *  line that reads the same. Null when its line changed, or two tasks read
 *  the same: one may stand where the other was. */
export function followTask(drawn: string, now: string, at: TaskPlace): TaskPlace | null {
  const was = taskAtPlace(drawn, at);
  if (was && taskAtPlace(now, at) && drawn.slice(0, was.box) === now.slice(0, was.box)) return at;
  const same = (src: string) => drawnTasks(src).filter((p) => p.text === at.text);
  const here = same(now);
  return here.length === 1 && was && same(drawn).length === 1 ? here[0] : null;
}

/** The toast after a change (reader "Desfazer"). A status keeps the book's
 *  own name. */
export function statusToast(after: string, set: StatusSet = renderTaskStatuses()): string {
  const st = set.of(after);
  if (st.type === 'DONE') return tn.taskToast.done;
  if (st.type === 'TODO' && after === ' ') return tn.taskToast.reopened;
  return fmt(tn.taskToast.set, { status: st.name });
}
