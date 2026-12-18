// Ciclo's and Relatórios' view models (SPEC-NAVEGACAO-PROJETOS §2, §6,
// §6.2.1): the two columns, the client-side refusals of `L` / `H`, the
// next cycle `C` suggests, and the chart series. Pure; no DOM, no network.

import { categoryOpen } from '../ops/projects2-parse.ts';
import type { SummaryRow } from '../ops/projects2-cycles.ts';
import { cycleNumber, nameOf, stateOf } from './nav/ruler.ts';
import type { Row } from './types.ts';

export interface CycleColumns {
  /** Open issues with no cycle, rank order. */
  backlog: Row[];
  /** Issues linking the viewed cycle, rank order. */
  cycle: Row[];
  /** Issues a close carried out of the viewed cycle (`carried`), after the cycle's own. */
  carried: Row[];
}

/** The two columns over the filtered rows (already in rank order). */
export function cycleColumns(hits: readonly Row[], viewed: string | null): CycleColumns {
  const out: CycleColumns = { backlog: [], cycle: [], carried: [] };
  for (const r of hits) {
    if (!r.cycle) {
      if (categoryOpen(r.category)) out.backlog.push(r);
    } else if (viewed && r.cycle === viewed) out.cycle.push(r);
    if (viewed && r.cycle !== viewed && r.carried?.includes(viewed)) out.carried.push(r);
  }
  return out;
}

export type PlanRefusal = 'inCycle' | 'inBacklog' | 'closed' | 'notHere' | null;

/** `L` (in) and `H` (out) refuse in the client before any request (§6.2.1). */
export function planRefusal(rows: readonly Row[], viewed: SummaryRow | null, dir: 'in' | 'out'): PlanRefusal {
  if (!viewed || !rows.length) return null;
  if (dir === 'in') {
    if (stateOf(viewed) === 'closed') return 'closed';
    return rows.every((r) => r.cycle === viewed.path) ? 'inCycle' : null;
  }
  if (rows.every((r) => !r.cycle)) return 'inBacklog';
  return rows.some((r) => r.cycle === viewed.path) ? null : 'notHere';
}

/** The rows `L` / `H` actually send (the others would be no-ops). */
export function planTargets(rows: readonly Row[], viewed: string, dir: 'in' | 'out'): Row[] {
  return rows.filter((r) => (dir === 'in' ? r.cycle !== viewed : r.cycle === viewed));
}

const DAY = 86_400_000;
const toDay = (s: string): number | null => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00Z') : null);
const fromDay = (t: number): string => new Date(t).toISOString().slice(0, 10);

/** What `C` offers: the next number after the last dated cycle and the span that follows it. */
export function suggestNext(ordered: readonly SummaryRow[], today: string): { title: string; start: string; end: string } {
  const dated = ordered.filter((c) => c.start && c.end);
  const last = dated[dated.length - 1];
  const name = last ? nameOf(last) : '';
  const n = name ? cycleNumber(name) : null;
  const title = n != null ? name.slice(0, name.length - String(n).length) + String(n + 1) : '';
  const s = last ? toDay(last.start!) : null;
  const e = last ? toDay(last.end!) : null;
  if (s != null && e != null && e >= s) {
    const span = Math.round((e - s) / DAY);
    const start = e + DAY;
    return { title, start: fromDay(start), end: fromDay(start + span * DAY) };
  }
  const t0 = toDay(today) ?? Date.now();
  return { title, start: fromDay(t0), end: fromDay(t0 + 13 * DAY) };
}

/** `C`'s line: a name, then optionally start and end dates (`S92 2026-12-21 2027-01-03`). */
export function parseNewCycle(line: string, fallback: { start: string; end: string }): { title: string; start: string; end: string } | null {
  const words = line.trim().split(/\s+/).filter(Boolean);
  const dates: string[] = [];
  while (words.length && toDay(words[words.length - 1]) != null && dates.length < 2) dates.unshift(words.pop()!);
  const title = words.join(' ');
  if (!title) return null;
  const start = dates[0] ?? fallback.start;
  const end = dates[1] ?? (dates[0] ? fromDay(toDay(dates[0])! + ((toDay(fallback.end) ?? 0) - (toDay(fallback.start) ?? 0))) : fallback.end);
  if ((toDay(end) ?? 0) < (toDay(start) ?? 0)) return null;
  return { title, start, end };
}

/** The `X` carry target: the not-closed cycle that starts first after `path` ends (null: none). */
export function nextOpenCycle(ordered: readonly SummaryRow[], path: string): SummaryRow | null {
  // The planner's rule (cycle.close carry next): the not-closed cycle with the
  // earliest start after the closed one's end; undated cycles never qualify.
  const viewed = ordered.find((c) => c.path === path);
  if (!viewed) return null;
  const end = viewed.end ?? '';
  let best: SummaryRow | null = null;
  for (const c of ordered) {
    if (c.path === path || stateOf(c) === 'closed' || !c.start || !(c.start > end)) continue;
    if (!best || c.start < best.start!) best = c;
  }
  return best;
}

// ---- Relatórios ----------------------------------------------------------------------

export interface VelocityBar {
  path: string;
  name: string;
  planned: number;
  done: number;
  under: boolean;
}

/** Closed cycles' done points (planned as the ghost bar), in ruler order. */
export function velocity(ordered: readonly SummaryRow[]): VelocityBar[] {
  return ordered
    .filter((c) => stateOf(c) === 'closed')
    .map((c) => ({ path: c.path, name: nameOf(c), planned: c.planned, done: c.done, under: c.planned > 0 && c.done < 0.8 * c.planned }));
}

/** The average done points of the last n closed cycles (null when there are none). */
export function averageOf(bars: readonly VelocityBar[], n: number): number | null {
  const xs = bars.slice(-n);
  if (!xs.length) return null;
  return Math.round((xs.reduce((s, b) => s + b.done, 0) / xs.length) * 10) / 10;
}

export interface FlowWeek {
  week: string;
  created: number;
  closed: number;
}

/** Burn-up / flow: cumulative created and closed issues per week (Monday), over the rows. */
export function flowBands(rows: readonly Row[], today: string, weeks = 12): FlowWeek[] {
  const t = toDay(today);
  if (t == null) return [];
  const dow = (new Date(t).getUTCDay() + 6) % 7;
  const lastMonday = t - dow * DAY;
  const first = lastMonday - (weeks - 1) * 7 * DAY;
  const created = rows.map((r) => (r.created ? toDay(r.created) : null));
  if (created.every((x) => x == null)) return [];
  const closedAt = rows.map((r) => (r.closed_at && r.category === 'done' ? toDay(r.closed_at.slice(0, 10)) : null));
  const out: FlowWeek[] = [];
  for (let w = first; w <= lastMonday; w += 7 * DAY) {
    const end = w + 7 * DAY;
    let c = 0;
    let d = 0;
    for (let i = 0; i < rows.length; i++) {
      if (created[i] != null && created[i]! < end) c++;
      if (closedAt[i] != null && closedAt[i]! < end) d++;
    }
    out.push({ week: fromDay(w), created: c, closed: d });
  }
  return out;
}

/** Open issues linking `cycle`, over rows of the WHOLE book (cycle.close carries
 *  every one of them, whatever its project): the offline count of the `X` prompt. */
export function openInCycle(rows: readonly Row[], cycle: string): number {
  let n = 0;
  for (const r of rows) if (r.cycle === cycle && r.category !== 'done' && r.category !== 'canceled') n++;
  return n;
}
