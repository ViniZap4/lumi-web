// Calendar layout (calendar redesign 2026-12-03), pure and DOM-free:
// which items are multi-day spans (continuous bars across a week row,
// stacked, clipped at the week edges), which are single-day rows, and
// where timed items sit on the hour grid (side by side when they
// overlap). The component only positions what this returns.

import type { AgendaItem } from '../ops/dates-ops.ts';
import { addDays, diffDays, isoWeek } from './when.ts';

/** Spans longer than this are not drawn as bars (a stale `end`). */
export type CalMode = 'month' | 'week' | 'day';

export const MAX_SPAN_DAYS = 62;
/** A timed item without an end lasts this long on the grid. */
export const DEFAULT_MINUTES = 30;
export const SNAP_MINUTES = 15;

export const itemKey = (it: AgendaItem): string => `${(it as { vault?: string }).vault ?? ''}\u0001${it.note}\u0001${it.kind}\u0001${it.order}`;

/** The end time of a timed item, when known on the client: a note's
 *  frontmatter `end: YYYY-MM-DDTHH:MM` on the same day (agenda.read
 *  carries `end` as a date only; Tasks items have no end). */
export type Timed = AgendaItem & { endTime?: string };

/** The days an item covers when it spans several (start–end, or a
 *  start with a later due); null for a one-day item. */
export function itemSpan(it: AgendaItem): { s: string; e: string } | null {
  if (it.kind === 'daily') return null;
  const s = it.start || it.date;
  const e = it.end || (it.start && it.due && it.due > it.start ? it.due : null);
  if (!s || !e || e <= s || diffDays(s, e) > MAX_SPAN_DAYS) return null;
  return { s, e };
}

export function isTimed(it: AgendaItem): boolean {
  return !!it.time && !itemSpan(it) && it.kind !== 'daily';
}

export interface SpanBar {
  item: AgendaItem;
  /** First / last column (0–6) inside the week. */
  from: number;
  to: number;
  /** Stack row (0 = top). */
  row: number;
  /** The span continues before / after this week (square ends). */
  clipStart: boolean;
  clipEnd: boolean;
}

/** The multi-day bars of one week row (`week` = its 7 days), stacked
 *  greedily: earlier start first, then longer first. */
export function weekSpans(items: readonly AgendaItem[], week: readonly string[]): { bars: SpanBar[]; rows: number } {
  const first = week[0];
  const last = week[week.length - 1];
  const cand: { it: AgendaItem; s: string; e: string }[] = [];
  for (const it of items) {
    const sp = itemSpan(it);
    if (!sp || sp.e < first || sp.s > last) continue;
    cand.push({ it, ...sp });
  }
  cand.sort((a, b) => a.s.localeCompare(b.s) || b.e.localeCompare(a.e) || a.it.title.localeCompare(b.it.title));
  const rowEnds: number[] = [];
  const bars: SpanBar[] = [];
  for (const c of cand) {
    const from = Math.max(0, diffDays(first, c.s));
    const to = Math.min(week.length - 1, diffDays(first, c.e));
    let row = rowEnds.findIndex((end) => end < from);
    if (row < 0) {
      row = rowEnds.length;
      rowEnds.push(to);
    } else rowEnds[row] = to;
    bars.push({ item: c.it, from, to, row, clipStart: c.s < first, clipEnd: c.e > last });
  }
  return { bars, rows: rowEnds.length };
}

/** One-day items of `day` (no spans, no daily notes): timed first by
 *  time, then the rest by title. */
export function dayItems(items: readonly AgendaItem[], day: string): AgendaItem[] {
  return items
    .filter((it) => it.kind !== 'daily' && it.date === day && !itemSpan(it))
    .sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || (a.time ?? '').localeCompare(b.time ?? '') || Number(a.done) - Number(b.done) || a.title.localeCompare(b.title));
}

/** Every item of `day` (spans covering it included), for lists. */
export function allOfDay(items: readonly AgendaItem[], day: string): AgendaItem[] {
  const spans = items.filter((it) => {
    const sp = itemSpan(it);
    return !!sp && sp.s <= day && day <= sp.e;
  });
  return [...spans, ...dayItems(items, day)];
}

export function minutesOf(t: string | undefined | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  if (!m) return null;
  const v = +m[1] * 60 + +m[2];
  return v >= 0 && v < 24 * 60 ? v : null;
}

export function hhmm(min: number): string {
  const v = Math.max(0, Math.min(24 * 60 - 1, Math.round(min)));
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}

export function snap(min: number, step = SNAP_MINUTES): number {
  return Math.round(min / step) * step;
}

export interface TimedBlock {
  item: AgendaItem;
  start: number;
  end: number;
  /** Column inside its overlap cluster and the cluster's width. */
  col: number;
  cols: number;
}

/** Timed items of one day on the hour grid: overlapping items share the
 *  width side by side (cluster columns, greedy). */
export function timedBlocks(items: readonly AgendaItem[]): TimedBlock[] {
  const evs = items
    .filter(isTimed)
    .map((item) => {
      const start = minutesOf(item.time)!;
      const e = minutesOf((item as Timed).endTime);
      return { item, start, end: e != null && e > start ? e : Math.min(24 * 60, start + DEFAULT_MINUTES), col: 0, cols: 1 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const out: TimedBlock[] = [];
  let cluster: TimedBlock[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    for (const b of cluster) b.cols = colEnds.length;
    out.push(...cluster);
    cluster = [];
    colEnds = [];
  };
  for (const e of evs) {
    if (cluster.length && e.start >= clusterEnd) flush();
    let col = colEnds.findIndex((end) => end <= e.start);
    if (col < 0) {
      col = colEnds.length;
      colEnds.push(e.end);
    } else colEnds[col] = e.end;
    e.col = col;
    cluster.push(e);
    clusterEnd = Math.max(clusterEnd, e.end);
  }
  flush();
  return out;
}

/** The hours the grid shows: 07–22 by default, widened to the earliest
 *  and latest timed item; `full` = the whole day. */
export function hourRange(items: readonly AgendaItem[], full = false, def: [number, number] = [7, 22]): [number, number] {
  if (full) return [0, 24];
  let [a, b] = def;
  for (const it of items) {
    const m = minutesOf(isTimed(it) ? it.time : null);
    if (m == null) continue;
    a = Math.min(a, Math.floor(m / 60));
    b = Math.max(b, Math.min(24, Math.ceil((m + DEFAULT_MINUTES) / 60)));
  }
  return [a, b];
}

/** Rows of a month grid (7 days each). */
export function weeksOf(days: readonly string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < days.length; i += 7) out.push(days.slice(i, i + 7));
  return out;
}

/** ISO week number of a week row (week numbers setting). */
export function weekNumber(week: readonly string[]): number {
  return isoWeek(week[0]);
}

/** Days a 390 px month list shows: today, and every day with an item. */
export function listDays(items: readonly AgendaItem[], days: readonly string[], today: string): string[] {
  const set = new Set<string>();
  for (const d of days) {
    if (d === today || allOfDay(items, d).length) set.add(d);
  }
  return days.filter((d) => set.has(d));
}

/** Move a date by `n` days (with count prefixes). */
export const shiftDay = (d: string, n: number): string => addDays(d, n);
