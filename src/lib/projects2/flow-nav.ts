// Keyboard walk of a flow board (docs/SPEC-QUADRO-VIVO.md §12), pure and
// DOM-free, shared by the project Quadro and (through lane ids) note
// boards: j / k walk a step's cards top to bottom THROUGH its stacked
// stages (an empty stage is one stop), h / l remember the card each step
// had by id (not index), gg / G are the whole step's ends.

import type { Row } from './types.ts';

/** One stage of a step: an issue status (Quadro) or a lane (note board). */
export interface FlowStageView {
  id: string;
  name: string;
  /** The stage's tone as CSS (`var(--…)`), never a hex. */
  color: string;
  icon: 'dashed' | 'circle' | 'half' | 'cross' | 'check';
  rows: Row[];
  /** "Outros": outside the flow. */
  other?: boolean;
}
export interface FlowStepView {
  key: string;
  stages: FlowStageView[];
}
export interface FlowArrowView {
  from: string;
  to: string;
  kind: 'branch' | 'return';
}

/** A focus: a card, or an empty stage (path null). */
export interface Slot {
  stage: string;
  path: string | null;
}

export function stepIndexOf(steps: readonly FlowStepView[], stage: string | null): number {
  return steps.findIndex((s) => s.stages.some((g) => g.id === stage));
}

export function stageOfPath(steps: readonly FlowStepView[], path: string | null): string | null {
  if (!path) return null;
  for (const s of steps) for (const g of s.stages) if (g.rows.some((r) => r.path === path)) return g.id;
  return null;
}

/** The stops of a step, top to bottom: every card, an empty stage once. */
export function stepSlots(step: FlowStepView): Slot[] {
  const out: Slot[] = [];
  for (const g of step.stages) {
    if (g.rows.length) for (const r of g.rows) out.push({ stage: g.id, path: r.path });
    else out.push({ stage: g.id, path: null });
  }
  return out;
}

/** The first stop of the board (first step with a card, else the first stage). */
export function firstSlot(steps: readonly FlowStepView[]): Slot | null {
  for (const s of steps) for (const g of s.stages) if (g.rows.length) return { stage: g.id, path: g.rows[0].path };
  const g = steps[0]?.stages[0];
  return g ? { stage: g.id, path: null } : null;
}

/** j / k (counts): n stops down (negative: up) inside the step. */
export function vertical(steps: readonly FlowStepView[], at: Slot, n: number): Slot {
  const si = stepIndexOf(steps, at.stage);
  if (si < 0) return firstSlot(steps) ?? at;
  const seq = stepSlots(steps[si]);
  let i = seq.findIndex((x) => x.stage === at.stage && x.path === at.path);
  if (i < 0) i = seq.findIndex((x) => x.stage === at.stage);
  i = Math.max(0, Math.min(seq.length - 1, Math.max(0, i) + n));
  return seq[i];
}

/** gg / G: the first / last card of the whole step. */
export function edge(steps: readonly FlowStepView[], at: Slot, top: boolean): Slot {
  const si = stepIndexOf(steps, at.stage);
  if (si < 0) return at;
  const seq = stepSlots(steps[si]);
  const cards = seq.filter((x) => x.path);
  const pool = cards.length ? cards : seq;
  return (top ? pool[0] : pool[pool.length - 1]) ?? at;
}

/**
 * h / l (counts): n steps left / right. Returning to a step focuses the
 * card last focused there when it is still there; else the first stage
 * with a card, its first card; else the step's first (empty) stage.
 * `memory` is step key → the slot left there (updated here).
 */
export function horizontal(steps: readonly FlowStepView[], at: Slot, n: number, memory: Map<string, Slot>): Slot {
  const si = stepIndexOf(steps, at.stage);
  if (si < 0) return firstSlot(steps) ?? at;
  memory.set(steps[si].key, at);
  const ti = Math.max(0, Math.min(steps.length - 1, si + n));
  if (ti === si) return at;
  const to = steps[ti];
  const mem = memory.get(to.key);
  if (mem) {
    const g = to.stages.find((x) => x.id === mem.stage);
    if (g && (mem.path === null ? !g.rows.length : g.rows.some((r) => r.path === mem.path))) return mem;
  }
  const withCard = to.stages.find((g) => g.rows.length);
  if (withCard) return { stage: withCard.id, path: withCard.rows[0].path };
  return { stage: to.stages[0].id, path: null };
}
