// A note-board card's own tasks (SPEC-QUADRO-VIVO §12 E16, §9.2): `x`/`gt`
// advance the next task one step of the book's cycle, `X` cancels it.
// Lazy: loaded on the first such key.

import { nextSubtask, setSubtaskSymbol } from './card-view.ts';
import type { TaskStatus } from '../ops/status.ts';

/** The card's continuation after the change; null: the card has no open task. */
export function cardTaskRest(rest: string, how: 'advance' | 'cancel', set: { of(sym: string): { type: string; next: string } }, list: readonly TaskStatus[]): string | null {
  const nx = nextSubtask(rest, (s) => set.of(s).type);
  if (!nx) return null;
  const sym = how === 'advance' ? set.of(nx.sym).next || 'x' : (list.find((s) => s.type === 'CANCELLED')?.symbol ?? '-');
  return setSubtaskSymbol(rest, nx.line, sym);
}

/** The `m` picker rows on a board without a flow: every other lane. */
export function lanePickRows(lanes: readonly { index: number; title: string; complete?: boolean }[], from: number, untitled: string): { id: string; name: string; color: string; off: null }[] {
  return lanes.filter((l) => l.index !== from).map((l) => ({ id: l.title, name: l.title || untitled, color: l.complete ? 'var(--ok)' : 'var(--ink-3)', off: null }));
}
