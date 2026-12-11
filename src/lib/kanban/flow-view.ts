// A note board's flow (docs/SPEC-QUADRO-VIVO.md §2.2) for the Kanban view:
// layout (stacked steps as grid placements), arrows, H/L resolution and the
// card progress. Lazy: loaded only when a board has `lumi-flow`, so plain
// boards keep the Kanban chunk as it was.

import { normalizeBoardFlow, boardFlowColumns, boardFlowStages } from '../ops/boardflow.ts';
import { flowArrows, flowCheck, flowResolve, flowPicker, type FlowArrow, type FlowOutcome } from '../ops/flow.ts';
import type { IssueStatus } from '../ops/core.ts';
import { toneVar } from '../tones.ts';
import { fmt } from '../i18n/core.svelte.ts';
import tq from '../i18n/catalog/quadro.ts';

export { default as NoteFlowArrows } from '../../components/kanban/NoteFlowArrows.svelte';
export { default as TaskProgressBar } from '../../components/projects2/TaskProgressBar.svelte';

export interface FlowLayout {
  place: Map<string, string>;
  rows: number;
  arrows: FlowArrow[];
  tones: Record<string, string>;
  stages: IssueStatus[];
  policy: string;
  /** Stacked lanes of one step: the lane above / below (J/K cross, j/k walk). */
  above: Map<string, string>;
  below: Map<string, string>;
}

export const invalidLabel = (): string => tq.board.invalidFlow;

/** The flow over the board's lanes, or the reason it is invalid. */
export function flowLayout(flow: unknown, lanes: readonly { title: string; complete?: boolean }[]): FlowLayout | { warn: string } {
  const titles = lanes.map((l) => l.title);
  try {
    const f = normalizeBoardFlow(flow, titles);
    const cols = boardFlowColumns(f, titles);
    const rows = Math.max(1, ...cols.map((c) => c.length));
    const place = new Map<string, string>();
    const above = new Map<string, string>();
    const below = new Map<string, string>();
    for (const c of cols) for (let i = 1; i < c.length; i++) {
      above.set(c[i], c[i - 1]);
      below.set(c[i - 1], c[i]);
    }
    cols.forEach((c, ci) => c.forEach((t, ri) => place.set(t, `grid-column: ${ci + 1}; grid-row: ${ri + 1}${ri === c.length - 1 && rows > ri + 1 ? ` / span ${rows - ri}` : ''}`)));
    const done = new Set(lanes.filter((l) => l.complete).map((l) => l.title));
    const stages = boardFlowStages(f, titles, done);
    return { place, rows, arrows: flowArrows(stages), tones: f.tones ?? {}, stages, policy: f.policy ?? 'free', above, below };
  } catch (e) {
    return { warn: (e as Error).message };
  }
}

export function laneColor(l: FlowLayout, title: string, complete: boolean): string {
  return toneVar(l.tones[title]) ?? (complete ? 'var(--ok)' : 'var(--ink-3)');
}

/** H / L on a card of lane `from` (§4.1): the target lane title, or a
 *  message; `ask` when the policy wants a second press. */
export function flowStep(l: FlowLayout, from: string, key: 'H' | 'L'): { to?: string; msg?: string; ask?: boolean } {
  const o = flowResolve(l.stages, l.policy, from, key);
  switch (o.action) {
    case 'none':
      return { msg: o.reason === 'start' ? tq.move.start : tq.move.noNext };
    case 'pick':
      return { msg: (o.targets ?? []).join(' / ') };
    case 'refuse':
      return { msg: fmt(tq.move.blocked, { from, to: o.to ?? '' }) };
    case 'confirm':
      return { to: o.to, ask: true, msg: fmt(tq.move.confirm, { from, to: o.to ?? '' }) + ' ' + key };
    case 'move':
      return { to: o.to, msg: o.warn ? fmt(tq.move.offFlow, { from, to: o.to ?? '' }) : undefined };
  }
  return {};
}

/** A drag from lane `from` to lane `to` (titles): the policy outcome,
 *  the same check as `m` and the keys (§4.1). */
export function flowOutcome(l: FlowLayout, from: string, to: string): FlowOutcome {
  return flowCheck(l.stages, l.policy, from, to);
}

/** The notice of a refused / asked drop (§4.1). */
export function dropNotice(kind: 'refuse' | 'ask' | 'off', from: string, to: string): string {
  return fmt(kind === 'refuse' ? tq.move.blocked : kind === 'ask' ? tq.move.dropAgain : tq.move.offFlow, { from, to });
}

/** A card's checklist as progress counts (§8.1); null without tasks. */
export function cardProgress(rest: string, typeOf: (sym: string) => string): { done: number; doing: number; todo: number; canceled: number } | null {
  if (!rest) return null;
  const c = { done: 0, doing: 0, todo: 0, canceled: 0 };
  let n = 0;
  for (const line of rest.split('\n')) {
    const m = /^[ \t]*[-*+][ \t]+\[(.)\]/.exec(line);
    if (!m) continue;
    const ty = typeOf(m[1]);
    if (ty === 'NON_TASK') continue;
    n++;
    if (ty === 'DONE') c.done++;
    else if (ty === 'CANCELLED') c.canceled++;
    else if (ty === 'IN_PROGRESS') c.doing++;
    else c.todo++;
  }
  return n ? c : null;
}

/** The `m` picker rows over the flow (§4.3): in-flow lanes first. */
export function pickRows(l: FlowLayout, from: string, complete: (t: string) => boolean): { id: string; name: string; color: string; off: boolean | null }[] {
  return flowPicker(l.stages, from).map((r) => ({ id: r.id, name: r.id, color: laneColor(l, r.id, complete(r.id)), off: r.off }));
}

/** j/k/J/K (and Shift+arrows) at a lane's edge on a stacked step (§12): the
 *  lane above/below; `move` for J/K (the card crosses), else the cursor. */
export function crossStack(
  l: FlowLayout,
  lanes: readonly { title: string }[],
  cur: { lane: number; card: number },
  e: { key: string; shiftKey?: boolean },
  count: (lane: number) => number,
): { lane: number; index: number; move: boolean } | null {
  const k = e.shiftKey && e.key === 'ArrowDown' ? 'J' : e.shiftKey && e.key === 'ArrowUp' ? 'K' : e.key;
  const down = k === 'j' || k === 'ArrowDown' || k === 'J';
  const up = k === 'k' || k === 'ArrowUp' || k === 'K';
  if (!down && !up) return null;
  const title = lanes[cur.lane]?.title ?? '';
  const n = count(cur.lane);
  const nb = down ? l.below.get(title) : l.above.get(title);
  if (nb == null || (down ? cur.card < n - 1 : cur.card > 0)) return null;
  const to = lanes.findIndex((x) => x.title === nb);
  if (to < 0) return null;
  const tn = count(to);
  if (k === 'J' || k === 'K') return { lane: to, index: k === 'J' ? 0 : tn, move: true };
  return { lane: to, index: tn ? (down ? 0 : tn - 1) : -1, move: false };
}

let ask: { key: string; to: number; at: number } | null = null;
/** H / L on a card of lane `lane` (§4.1): the lane to move to (-1: none), a
 *  message, and whether the key was taken. `confirm` asks for a second press. */
export function flowKey(l: FlowLayout, lanes: readonly { title: string }[], lane: number, key: 'H' | 'L', now = Date.now()): { to: number; msg?: string; handled: boolean } {
  const from = lanes[lane]?.title;
  if (from == null) return { to: -1, handled: false };
  const r = flowStep(l, from, key);
  const to = r.to != null ? lanes.findIndex((x) => x.title === r.to) : -1;
  if (r.ask) {
    if (ask && ask.key === key && ask.to === to && now - ask.at < 2500) {
      ask = null;
      return { to, handled: true };
    }
    ask = { key, to, at: now };
    return { to: -1, msg: r.msg, handled: true };
  }
  return { to, msg: r.msg, handled: r.msg != null || to >= 0 };
}
