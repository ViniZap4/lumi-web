// Kanban drag geometry (batch 12-03, owner: "o drag e drop do web não
// está muito bom, o efeito, a responsividade"). Pure functions, so the
// board's per-frame work is a handful of comparisons and the rules are
// unit-tested:
//   - a slot changes only once the pointer passes a sibling's midpoint
//     by HYSTERESIS px (no jitter on card boundaries);
//   - the target lane is the one under x, and a pointer in the gutter
//     between two lanes keeps the current one;
//   - edge auto-scroll speed grows with how deep the pointer is in the
//     edge zone (px/s, so 60 and 120 Hz scroll alike);
//   - the ghost's lean follows the pointer's horizontal velocity, ≤ 2°.

/** Pointer travel past a midpoint before the slot moves (px). */
export const HYSTERESIS = 6;
/** Press travel before a mouse/pen press becomes a drag (px). */
export const DRAG_THRESHOLD = 4;
/** Touch: hold this long before the card lifts (ms). */
export const LONG_PRESS_MS = 200;
/** Touch: moving this far before the long press fires is a scroll (px). */
export const LONG_PRESS_SLOP = 8;
/** Largest lean of the ghost (deg). */
export const MAX_TILT = 2;
/** Edge auto-scroll: zone depth (px) and top speed (px/s). */
export const EDGE_ZONE = 56;
export const EDGE_MAX_SPEED = 1400;

/**
 * Slot index in a list whose siblings (dragged card and placeholder
 * excluded) have vertical midpoints `mids` (ascending), for a pointer at
 * `y`. `current` is the slot the placeholder holds in this list (null
 * when the pointer just entered it: no hysteresis then).
 */
export function pickSlot(mids: readonly number[], y: number, current: number | null, hyst = HYSTERESIS): number {
  const count = (v: number) => {
    let n = 0;
    while (n < mids.length && mids[n] < v) n++;
    return n;
  };
  const raw = count(y);
  if (current == null || raw === current) return raw;
  // Moving down: every midpoint up to the new slot must be passed by hyst.
  if (raw > current) return Math.max(current, count(y - hyst));
  return Math.min(current, count(y + hyst));
}

export interface Span {
  left: number;
  right: number;
}

/**
 * Lane under x: the lane whose box contains x, else the nearest one.
 * In the gutter (or past the ends) the current lane wins while it is
 * within `hyst` px of being the nearest.
 */
export function pickLane(spans: readonly Span[], x: number, current: number | null, hyst = HYSTERESIS): number {
  if (!spans.length) return -1;
  const dist = (s: Span) => (x < s.left ? s.left - x : x > s.right ? x - s.right : 0);
  let best = 0;
  for (let i = 1; i < spans.length; i++) if (dist(spans[i]) < dist(spans[best])) best = i;
  if (current != null && current >= 0 && current < spans.length && current !== best && dist(spans[best]) > 0 && dist(spans[current]) <= dist(spans[best]) + hyst) return current;
  return best;
}

/** Lanes of a flow board can stand one over the other: of those that share the
 *  x of lane `at`, the one under y, else the nearest. */
export function pickStacked(spans: readonly (Span & { top: number; bottom: number })[], at: number, y: number): number {
  const a = spans[at];
  if (!a) return at;
  const dist = (s: { top: number; bottom: number }) => (y < s.top ? s.top - y : y > s.bottom ? y - s.bottom : 0);
  let best = at;
  spans.forEach((s, i) => {
    if (s.left < a.right && s.right > a.left && dist(s) < dist(spans[best]!)) best = i;
  });
  return best;
}

/** Lane-drag slot: how many other lanes' centres lie left of x. */
export function pickLaneSlot(centres: readonly number[], x: number, current: number | null, hyst = HYSTERESIS): number {
  return pickSlot(centres, x, current, hyst);
}

/**
 * Auto-scroll velocity (px/s, signed) for a pointer at `p` on an axis
 * whose visible range is [lo, hi]. Quadratic in the depth into the
 * edge zone: a nudge scrolls slowly, the very edge (or past it) at
 * full speed.
 */
export function edgeVelocity(p: number, lo: number, hi: number, zone = EDGE_ZONE, max = EDGE_MAX_SPEED): number {
  const z = Math.min(zone, (hi - lo) / 4);
  if (z <= 0) return 0;
  const f = (d: number) => max * Math.min(1, d / z) ** 2;
  if (p < lo + z) return -f(lo + z - p);
  if (p > hi - z) return f(p - (hi - z));
  return 0;
}

/** The ghost's lean for a horizontal pointer velocity (px/ms). */
export function tiltFor(vx: number, max = MAX_TILT): number {
  const t = vx * 1.2;
  return Math.max(-max, Math.min(max, t));
}

// ---- flow boards (SPEC-QUADRO-VIVO §4.1): a drag obeys the keys' policy ----

/** How a lane receives a dragged card: in flow, out of flow (warn or
 *  ask), or refused (`block`). */
export type FlowVerdict = 'in' | 'off' | 'block';

/** The verdict of a `flowCheck` outcome (lib/ops/flow.ts). */
export function flowVerdict(o: { action: string; in_flow?: boolean }): FlowVerdict {
  return o.action === 'refuse' ? 'block' : o.in_flow ? 'in' : 'off';
}

/** A drop waiting for its confirmation (policy `confirm`). */
export interface DropAsk {
  key: string;
  lane: number;
  at: number;
}

/** Window for the second drop that confirms an out-of-flow move (ms),
 *  the same as the second `H`/`L` press. */
export const DROP_ASK_MS = 2500;

/**
 * A card dropped on another lane of a flow board: move (with an
 * off-flow notice when it left the flow), refuse (`block`), or ask
 * (`confirm`: the card goes home; the same drop again within
 * DROP_ASK_MS moves it).
 */
export function flowDrop(
  o: { action: string; in_flow?: boolean },
  ask: DropAsk | null,
  key: string,
  lane: number,
  now: number,
): { act: 'move' | 'refuse' | 'ask'; offFlow: boolean; ask: DropAsk | null } {
  if (o.action === 'refuse') return { act: 'refuse', offFlow: true, ask: null };
  if (o.action === 'confirm') {
    if (ask && ask.key === key && ask.lane === lane && now - ask.at < DROP_ASK_MS) return { act: 'move', offFlow: true, ask: null };
    return { act: 'ask', offFlow: true, ask: { key, lane, at: now } };
  }
  return { act: 'move', offFlow: o.in_flow === false, ask: null };
}
