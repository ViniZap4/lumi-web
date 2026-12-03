// The Kanban "Calendário" toggle (CONTRACT §3): the board's cards as
// agenda items (the shared planner, so the calendar files cards exactly
// like agenda.read) and a drop as `date.set` on the card. Lazy chunk.

import { PlanCtx } from '../ops/core.ts';
import { agendaNote, type AgendaItem } from '../ops/dates-ops.ts';
import { runOp } from '../ops/run.ts';
import { diffRange, type TextEdit } from '../text-diff.ts';

/** Every card of the board text as an agenda item (dated or not). */
export function boardItems(text: string, title = 'Quadro'): AgendaItem[] {
  return agendaNote((title || 'Quadro') + '.md', { text, kind: 'board' }, new PlanCtx({ frontmatter: 'external' }));
}

/** The edits that move a card to `date` (and `time` when given). */
export function planReschedule(text: string, addr: Record<string, unknown>, date: string, time?: string): TextEdit[] {
  const r = runOp('date.set', text, { target: addr, field: 'due', value: date }, { kind: 'board' });
  if (!r.ok) return [];
  if (!time) return r.out.edits;
  // A second date.set on the result: one combined minimal edit list.
  const mid = r.out.edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);
  const target = (r.out.result as { target: Record<string, unknown> }).target;
  const r2 = runOp('date.set', mid, { target, field: 'time', value: time }, { kind: 'board' });
  if (!r2.ok || !r2.out.edits.length) return r.out.edits;
  const after = r2.out.edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), mid);
  // One minimal edit text → after (one transaction, one undo step).
  const e = diffRange(text, after, 0);
  return e ? [e] : [];
}
