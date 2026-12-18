// Status changes of a task marker (SPEC-PROJECTS §2.3) as the minimal
// ranged change on the text, for surfaces that change a marker locally
// before (or instead of) the planner: the optimistic reader update and
// the fallback when the planners do not see the task (inside a quote).
// The planners (`task.setStatus`, lib/ops) add the ✅/❌ stamps and
// recurrence; this never does.

import { isModifier, type StatusSet } from '@lumi/lfm/status';
import { renderTaskStatuses, taskMarkerInfo, type TaskMarker } from './markdown.ts';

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

/** The changes for task `index` of `src`; null when there is no task. */
export function taskStatusChanges(src: string, index: number, ch: StatusChange, set: StatusSet = renderTaskStatuses()): { marker: TaskMarker; changes: TextChange[] } | null {
  const m = taskMarkerInfo(src)[index];
  if (!m) return null;
  return { marker: m, changes: markerChanges(m, ch, set) };
}

/** Applies non-overlapping changes (any order) to a string. */
export function applyChanges(src: string, changes: readonly TextChange[]): string {
  return [...changes].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), src);
}

/** The task marker whose status character is at `box`, if any. */
export function markerAt(src: string, box: number): { index: number; marker: TaskMarker } | null {
  const all = taskMarkerInfo(src);
  const i = all.findIndex((m) => m.box === box);
  return i < 0 ? null : { index: i, marker: all[i] };
}

/** The pt-BR toast after a change (reader "Desfazer"). */
export function statusToast(after: string, set: StatusSet = renderTaskStatuses()): string {
  const st = set.of(after);
  if (st.type === 'DONE') return 'Tarefa concluída.';
  if (st.type === 'TODO' && after === ' ') return 'Tarefa reaberta.';
  return `Tarefa: ${st.name}.`;
}
