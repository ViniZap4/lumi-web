// Chart math for the project views (SPEC-PROJECTS §4): burndown with its
// ideal line, burn-up, velocity, capacity and the scales the hand-drawn
// SVG charts use. Pure: no DOM, no Svelte (vitest covers it).
//
// Burn-up derivation (documented, Relatórios): `sprint.status` gives the
// burndown `remaining(d)` = Σ est of cards whose ➕ is absent or ≤ d and
// whose ✅ is absent or > d (finished cards without ✅ count as done from
// the start). The scope known on day d is `scope(d)` = Σ est of the
// sprint's cards whose ➕ is absent or ≤ d (board.read card meta), so the
// work done by day d is `done(d) = scope(d) − remaining(d)`.
import t from '../i18n/catalog/projects.ts';
import { fmt, formatNumber } from '../i18n/core.svelte.ts';

export interface BurnPoint {
  date: string;
  remaining: number;
}

/** Whole days from a to b (ISO dates, UTC-safe). */
export function daysBetween(a: string, b: string): number {
  const pa = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const pb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((pb - pa) / 86_400_000);
}

/** ISO date + n days. */
export function addDaysISO(d: string, n: number): string {
  const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n));
  return t.toISOString().slice(0, 10);
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The ideal line: from the first day's scope down to 0 on the last day. */
export function idealLine(points: readonly BurnPoint[]): number[] {
  const n = points.length;
  if (!n) return [];
  const top = points[0].remaining;
  if (n === 1) return [top];
  return points.map((_, i) => round2(top * (1 - i / (n - 1))));
}

/** Index of `today` in the burndown (−1 before, n after the sprint). */
export function todayIndex(points: readonly BurnPoint[], today: string): number {
  if (!points.length) return -1;
  if (today < points[0].date) return -1;
  const i = points.findIndex((p) => p.date === today);
  return i >= 0 ? i : points.length;
}

/** The burndown up to today (future days are not drawn as actuals). */
export function actualUpTo(points: readonly BurnPoint[], today: string): BurnPoint[] {
  return points.filter((p) => p.date <= today);
}

export interface CardStamp {
  est: number;
  /** ➕ date, when stamped. */
  created?: string;
}

export interface BurnUpPoint {
  date: string;
  scope: number;
  done: number;
}

/** Burn-up from the burndown plus each card's ➕ (see the header). */
export function burnUp(points: readonly BurnPoint[], cards: readonly CardStamp[]): BurnUpPoint[] {
  return points.map((p) => {
    let scope = 0;
    for (const c of cards) if (!c.created || c.created <= p.date) scope += c.est;
    return { date: p.date, scope: round2(scope), done: round2(Math.max(0, scope - p.remaining)) };
  });
}

/** Mean of the velocity samples, 2 decimals (0 when empty). */
export function velocityAverage(xs: readonly number[]): number {
  if (!xs.length) return 0;
  return round2(xs.reduce((a, b) => a + b, 0) / xs.length);
}

export type CapacityState = 'none' | 'ok' | 'near' | 'over';

/** Capacity meter: `used` against `capacity` (≥ 90 % = near, > 100 % = over). */
export function capacityState(used: number, capacity: number | null | undefined): { state: CapacityState; ratio: number } {
  if (!capacity || capacity <= 0) return { state: 'none', ratio: 0 };
  const ratio = used / capacity;
  return { state: ratio > 1 ? 'over' : ratio >= 0.9 ? 'near' : 'ok', ratio };
}

/** Clean axis ticks from 0 to ≥ max (at most ~5). */
export function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) out.push(round2(v));
  return out;
}

/** A linear scale [d0,d1] → [r0,r1]. */
export function linear(d0: number, d1: number, r0: number, r1: number): (v: number) => number {
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  return (v) => r0 + (v - d0) * k;
}

/** An SVG polyline path through points. */
export function pathOf(xy: readonly [number, number][]): string {
  return xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
}

/** A column with a 4px rounded data end and a square baseline. */
export function columnPath(x: number, y: number, w: number, h: number, r = 4): string {
  if (h <= 0) return '';
  const rr = Math.min(r, w / 2, h);
  return `M${x} ${y + h} L${x} ${y + rr} Q${x} ${y} ${x + rr} ${y} L${x + w - rr} ${y} Q${x + w} ${y} ${x + w} ${y + rr} L${x + w} ${y + h} Z`;
}

/** Label of a sprint health state (active locale). */
export function healthLabel(state: string | undefined): string {
  switch (state) {
    case 'on_track':
      return t.health.on_track;
    case 'at_risk':
      return t.health.at_risk;
    case 'behind':
      return t.health.behind;
  }
  return '';
}

/** Label of a computed milestone / epic state (active locale). */
export function stateLabel(state: string | undefined): string {
  switch (state) {
    case 'concluído':
      return t.state.done;
    case 'atrasado':
      return t.state.late;
    case 'aberto':
      return t.state.open;
  }
  return state ?? '';
}

/** dd/mm of an ISO date (short axis labels). */
export function shortDate(d: string | undefined): string {
  if (!d || d.length < 10) return d ?? '';
  return fmt(t.misc.dayMonthNum, { d: d.slice(8, 10), m: d.slice(5, 7) });
}

/** Formats an estimate (no trailing .0). */
export function fmtEst(n: number | undefined): string {
  if (n === undefined || n === null || Number.isNaN(n)) return '–';
  return Number.isInteger(n) ? String(n) : formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false });
}
