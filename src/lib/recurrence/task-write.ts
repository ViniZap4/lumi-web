// The recurrence editor's write on a task line (SPEC-QUADRO-VIVO §9.3):
// one or two `date.set` ops (`due` first when the editor returned one, then
// `recurrence`), planned locally in order so the second op addresses the
// line as the first leaves it. Callers send `calls` in one executor request
// (one changeset, one undo) or apply `edits` to a live session.

import { runOp } from '../ops/run.ts';
import type { RecurrenceResult } from './open.ts';

/** The current rule and due of a task line (Tasks emoji tokens, SPEC-DATES §1). */
export function lineDates(line: string): { current: string | null; due: string | null } {
  const due = /📅\s*(\d{4}-\d{2}-\d{2})/u.exec(line)?.[1] ?? null;
  const rec = /🔁\s*([^📅⏳🛫✅❌➕⏰🆔⛔🔺⏫🔼🔽⏬]+)/u.exec(line)?.[1]?.trim() ?? null;
  return { current: rec || null, due };
}

export interface RecurrencePlan {
  calls: { op: 'date.set'; args: { target: unknown; field: string; value: string | null } }[];
  /** The text after both ops. */
  text: string;
}

export function planRecurrence(text: string, addr: unknown, r: RecurrenceResult, ctx: Record<string, unknown> = {}): RecurrencePlan | null {
  const steps: [string, string | null][] = [];
  if (r.due) steps.push(['due', r.due]);
  steps.push(['recurrence', r.recurrence]);
  let cur = text;
  let target = addr;
  const calls: RecurrencePlan['calls'] = [];
  for (const [field, value] of steps) {
    const args = { target, field, value };
    const out = runOp('date.set', cur, args, ctx);
    if (!out.ok) return null;
    calls.push({ op: 'date.set', args });
    cur = out.out.edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), cur);
    target = (out.out.result as { target?: unknown } | null)?.target ?? target;
  }
  return { calls, text: cur };
}
