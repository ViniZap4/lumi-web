// Branching flow and the stage history (docs/SPEC-QUADRO-VIVO.md §2–§5),
// port of go/ops flow.go + trail.go: steps and transitions over the issue
// status registry (and over note-board lanes through BoardFlow.stages),
// the H/L/J/K resolution with the reopen fallback, the flow policy, the
// move picker, the drawn arrows and the bounded `trail`. Pure: the
// vectors in lumi-spec vectors/quadro hold Go, TS and Swift together.
// Small on purpose (no book, no links): the Quadro view imports it.

import { ErrInvalidArgs, errf, type IssueStatus, type OpError } from './core.ts';
import { parseTrail } from './trail.ts';

const CatCanceled = 'canceled';

/** Flow policies (issues.flow_policy, lumi-flow.policy). */
export const FlowFree = 'free';
export const FlowConfirm = 'confirm';
export const FlowBlock = 'block';
export type FlowPolicy = typeof FlowFree | typeof FlowConfirm | typeof FlowBlock | '';

const flowMaxStep = 11;
const flowMaxPerStep = 4;
export const FLOW_MAX_STEP = flowMaxStep;
export const FLOW_MAX_PER_STEP = flowMaxPerStep;

/** The flow keys of a registry (§2.1): '' when valid, else one code:
 *  step_partial, step_range, step_full, step_canceled, to_unknown, to_self. */
export function validateIssueFlow(list: readonly IssueStatus[]): string {
  const ids = new Set(list.map((s) => s.id));
  let withStep = 0;
  let board = 0;
  for (const s of list) {
    if (s.category === CatCanceled) {
      if (s.step != null) return 'step_canceled';
      continue;
    }
    board++;
    if (s.step != null) withStep++;
  }
  if (withStep > 0 && withStep < board) return 'step_partial';
  const perStep = new Map<number, number>();
  for (const s of list) {
    if (s.step == null) continue;
    if (s.step < 0 || s.step > flowMaxStep) return 'step_range';
    const n = (perStep.get(s.step) ?? 0) + 1;
    perStep.set(s.step, n);
    if (n > flowMaxPerStep) return 'step_full';
  }
  for (const s of list) {
    if (s.to == null) continue;
    const seen = new Set<string>();
    for (const t of s.to) {
      if (!ids.has(t)) return 'to_unknown';
      if (t === s.id || seen.has(t)) return 'to_self';
      seen.add(t);
    }
  }
  return '';
}

/** A registry read as a flow. */
export class FlowGraph {
  readonly byID = new Map<string, number>();
  /** Only entries on the board (never canceled). */
  readonly step = new Map<string, number>();
  readonly explicit: boolean;
  /** Distinct steps, ascending. */
  readonly steps: number[];

  constructor(readonly list: readonly IssueStatus[]) {
    let stepped = false;
    let explicit = false;
    for (const s of list) {
      if (s.category !== CatCanceled && s.step != null) stepped = true;
      if (s.to != null) explicit = true;
    }
    this.explicit = explicit;
    let n = 0;
    list.forEach((s, i) => {
      if (!this.byID.has(s.id)) this.byID.set(s.id, i);
      if (s.category === CatCanceled) return;
      if (stepped && s.step != null) this.step.set(s.id, s.step);
      else if (!stepped) this.step.set(s.id, n); // implicit layout: one step per entry
      n++;
    });
    this.steps = [...new Set(this.step.values())].sort((a, b) => a - b);
  }

  entry(id: string): IssueStatus | undefined {
    const i = this.byID.get(id);
    return i === undefined ? undefined : this.list[i];
  }

  canceled(id: string): boolean {
    return this.entry(id)?.category === CatCanceled;
  }

  closedDone(id: string): boolean {
    return this.entry(id)?.category === 'done';
  }

  /** The step of a board stage (undefined when not one). */
  stage(id: string): number | undefined {
    return this.step.get(id);
  }

  /** The stages of one step, registry order. */
  stack(step: number): string[] {
    const out: string[] = [];
    for (const s of this.list) if (this.step.get(s.id) === step && !out.includes(s.id)) out.push(s.id);
    return out;
  }

  columns(): string[][] {
    return this.steps.map((st) => this.stack(st));
  }

  /** Its `to`, else the first entry of the next step (none from the last). */
  targets(id: string): string[] {
    const s = this.entry(id);
    if (!s) return [];
    if (s.to != null) return [...s.to];
    const st = this.stage(id);
    if (st === undefined) return [];
    for (const n of this.steps) if (n > st) return this.stack(n).slice(0, 1);
    return [];
  }

  split(id: string): { fwd: string[]; branch: string[]; ret: string[] } {
    const out = { fwd: [] as string[], branch: [] as string[], ret: [] as string[] };
    const st = this.stage(id);
    if (st === undefined) return out;
    for (const t of this.targets(id)) {
      const ts = this.stage(t);
      if (ts === undefined) continue;
      if (ts > st) out.fwd.push(t);
      else if (ts === st) out.branch.push(t);
      else out.ret.push(t);
    }
    return out;
  }

  /** from → to is a transition (implicit flow and canceled moves always are). */
  inFlow(from: string, to: string): boolean {
    if (!this.explicit || this.canceled(from) || this.canceled(to)) return true;
    return this.targets(from).includes(to);
  }

  /** A hop into an earlier step. */
  isReturn(from: string, to: string): boolean {
    const fs = this.stage(from);
    const ts = this.stage(to);
    return fs !== undefined && ts !== undefined && ts < fs;
  }

  outcome(policy: string, from: string, to: string, fallback: boolean): FlowOutcome {
    const inF = this.inFlow(from, to);
    const o: FlowOutcome = { action: FlowMove, to, in_flow: inF, return: this.isReturn(from, to) };
    if (fallback) o.fallback = true;
    if (inF) o.warn = false;
    else if (policy === FlowConfirm) o.action = FlowAsk;
    else if (policy === FlowBlock) o.action = FlowRefuse;
    else o.warn = true;
    return o;
  }

  /** The reopen fallback (§4.1). */
  reopenTarget(status: string, st: number, trail: unknown): string {
    const t = parseTrail(trail);
    if (t && t.path.length >= 2 && t.path[t.path.length - 1] === status) {
      const prev = t.path[t.path.length - 2];
      const ps = this.stage(prev);
      if (ps !== undefined && ps < st) return prev;
    }
    let prevStep = this.steps[0];
    for (const n of this.steps) if (n < st) prevStep = n;
    return this.stack(prevStep)[0];
  }
}

const graphCache = new WeakMap<readonly IssueStatus[], FlowGraph>();

/** The (cached) flow graph of a registry. */
export function flowGraph(list: readonly IssueStatus[]): FlowGraph {
  let g = graphCache.get(list);
  if (!g) graphCache.set(list, (g = new FlowGraph(list)));
  return g;
}

/** Outcome actions. */
export const FlowMove = 'move';
export const FlowAsk = 'confirm';
export const FlowRefuse = 'refuse';
export const FlowPick = 'pick';
export const FlowNothing = 'none';

/** What a gesture does (vectors flow.json `expect`). */
export interface FlowOutcome {
  action: string;
  to?: string;
  in_flow?: boolean;
  return?: boolean;
  warn?: boolean;
  fallback?: boolean;
  targets?: string[];
  /** none: start | no_forward | stack_edge | unknown_status | unknown_key. */
  reason?: string;
}

const flowNone = (reason: string): FlowOutcome => ({ action: FlowNothing, reason });

/** The stages of each step, left to right, top to bottom. */
export function flowColumns(list: readonly IssueStatus[]): string[][] {
  return flowGraph(list).columns();
}

export interface FlowTargets {
  forward: string[];
  branch: string[];
  return: string[];
}

/** The transitions of every board stage; explicit is false for the implicit flow. */
export function flowTransitions(list: readonly IssueStatus[]): { targets: Record<string, FlowTargets>; explicit: boolean } {
  const g = flowGraph(list);
  const out: Record<string, FlowTargets> = {};
  for (const id of g.step.keys()) {
    const { fwd, branch, ret } = g.split(id);
    out[id] = { forward: fwd, branch, return: ret };
  }
  return { targets: out, explicit: g.explicit };
}

export interface FlowArrow {
  from: string;
  to: string;
  kind: 'branch' | 'return';
}

/** What the board draws (never forward transitions), registry order. */
export function flowArrows(list: readonly IssueStatus[]): FlowArrow[] {
  const g = flowGraph(list);
  const out: FlowArrow[] = [];
  for (const s of list) {
    if (g.stage(s.id) === undefined) continue;
    const { branch, ret } = g.split(s.id);
    for (const t of g.targets(s.id)) {
      if (branch.includes(t)) out.push({ from: s.id, to: t, kind: 'branch' });
      else if (ret.includes(t)) out.push({ from: s.id, to: t, kind: 'return' });
    }
  }
  return out;
}

/** A board key on a card in status (§4.1): L/H follow the transitions (H
 *  falls back to where the card came from), J/K cross stacked stages. */
export function flowResolve(list: readonly IssueStatus[], policy: string, status: string, key: 'H' | 'L' | 'J' | 'K' | string, trail?: unknown): FlowOutcome {
  const g = flowGraph(list);
  const st = g.stage(status);
  if (st === undefined) return flowNone('unknown_status');
  if (key === 'L' || key === 'H') {
    const { fwd, ret } = g.split(status);
    const ts = key === 'H' ? ret : fwd;
    if (ts.length === 1) return g.outcome(policy, status, ts[0], false);
    if (ts.length > 1) return { action: FlowPick, targets: ts };
    if (key === 'L') return flowNone('no_forward');
    if (st === g.steps[0]) return flowNone('start');
    return g.outcome(policy, status, g.reopenTarget(status, st, trail), true);
  }
  if (key === 'J' || key === 'K') {
    const stack = g.stack(st);
    const i = stack.indexOf(status) + (key === 'J' ? 1 : -1);
    if (i < 0 || i >= stack.length) return flowNone('stack_edge');
    return g.outcome(policy, status, stack[i], false);
  }
  return flowNone('unknown_key');
}

/** A drag or picker move from → to. */
export function flowCheck(list: readonly IssueStatus[], policy: string, from: string, to: string): FlowOutcome {
  return flowGraph(list).outcome(policy, from, to, false);
}

/** One row of the move picker; off = "fora do fluxo". */
export interface FlowPickRow {
  id: string;
  off: boolean;
}

/** The `m` picker order (§4.3): in-flow first, then out-of-flow, each by
 *  step then registry order; canceled last and never off. */
export function flowPicker(list: readonly IssueStatus[], status: string): FlowPickRow[] {
  const g = flowGraph(list);
  const rows: { r: FlowPickRow; group: number; step: number; order: number }[] = [];
  list.forEach((s, i) => {
    if (s.id === status) return;
    const row = { r: { id: s.id, off: false }, group: 0, step: 0, order: i };
    const st = g.stage(s.id);
    if (st !== undefined) {
      row.step = st;
      if (!g.inFlow(status, s.id)) {
        row.r.off = true;
        row.group = 1;
      }
    } else row.group = 2;
    rows.push(row);
  });
  rows.sort((x, y) => x.group - y.group || x.step - y.step || x.order - y.order);
  return rows.map((x) => x.r);
}

/** The planners' `block` enforcement: invalid_args out_of_flow. */
export function flowMoveCheck(list: readonly IssueStatus[], policy: string, from: string, to: string): OpError | null {
  if (policy !== FlowBlock || from === to) return null;
  const g = flowGraph(list);
  if (!g.entry(from)) return null; // "Outros" and absent statuses leave the flow freely
  if (g.inFlow(from, to)) return null;
  return errf(ErrInvalidArgs, `${from} → ${to} is not in the flow (flow_policy block)`, { reason: 'out_of_flow', from, to });
}

/** The step (column index source) of a board stage; undefined off the board. */
export function flowStepOf(list: readonly IssueStatus[], id: string): number | undefined {
  return flowGraph(list).stage(id);
}
