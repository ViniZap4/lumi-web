// The v2 Roadmap (SPEC-NAVEGACAO-PROJETOS §2, view `5`; SPEC-PROJECTS-V2 §6):
// releases as diamonds, cycles as bands, dated issues as bars, over the
// shapes `roadmap.read` returns (go/ops planRoadmapRead2). The view reads the
// cycles and releases from the store's `roadmap.read` and the dated issues
// from the same filtered rows the other views use (the filter applies to the
// bars, §2). Pure: the lazy RoadmapView2.svelte only draws.

import type { CycleNote, ReleaseNote, Row } from './types.ts';

const MS_DAY = 86_400_000;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since 1970-01-01 (UTC) of an ISO date; null when invalid. */
export function dayOf(iso: string | null | undefined): number | null {
  const m = iso ? ISO.exec(iso) : null;
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(t).getUTCMonth() === Number(m[2]) - 1 ? Math.round(t / MS_DAY) : null;
}

export function isoOf(day: number): string {
  const d = new Date(day * MS_DAY);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** One row of the timeline the cursor stops on. */
export interface RoadBar {
  /** The note path: the release's or the issue's (the shared cursor). */
  id: string;
  kind: 'release' | 'issue';
  title: string;
  key?: string;
  /** First and last day (inclusive); a release is one day (its `due`). Null: undated. */
  start: number | null;
  end: number | null;
  depth: number;
  category?: string;
  type?: string;
  status: string;
  /** Releases: done / total issues. */
  done?: number;
  total?: number;
  row?: Row;
}

export interface RoadBand {
  path: string;
  title: string;
  start: number;
  end: number;
  status: string;
}

export interface RoadModel {
  bars: RoadBar[];
  bands: RoadBand[];
  /** The span every bar and band fits in (ISO), with today. */
  from: string;
  to: string;
  today: string;
}

const cmpDay = (a: number | null, b: number | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);

/**
 * The timeline: releases first (by due, undated last), then the dated issues
 * of `rows` in start order, each child right under its shown parent (depth
 * guides). `all` is every row of the project (release progress counts every
 * issue, not only the filtered ones).
 */
export function roadmapModel(rows: readonly Row[], all: readonly Row[], cycles: readonly CycleNote[], releases: readonly ReleaseNote[], today: string): RoadModel {
  const bars: RoadBar[] = [];
  const rel = [...releases].sort((a, b) => cmpDay(dayOf(a.due), dayOf(b.due)) || a.path.localeCompare(b.path));
  for (const r of rel) {
    const d = dayOf(r.due);
    let total = 0;
    let done = 0;
    for (const x of all) {
      if (x.release !== r.path) continue;
      total++;
      if (x.category === 'done') done++;
    }
    bars.push({ id: r.path, kind: 'release', title: r.title, start: d, end: d, depth: 0, status: r.status, done, total });
  }
  const dated = rows.filter((r) => dayOf(r.start) !== null || dayOf(r.due) !== null);
  const span = (r: Row): [number, number] => {
    let a = dayOf(r.start);
    let b = dayOf(r.due);
    if (a === null) a = b;
    if (b === null) b = a;
    return a! <= b! ? [a!, b!] : [b!, a!];
  };
  const shown = new Set(dated.map((r) => r.path));
  const kids = new Map<string, Row[]>();
  const roots: Row[] = [];
  for (const r of dated) {
    if (r.parent && r.parent !== r.path && shown.has(r.parent)) kids.set(r.parent, [...(kids.get(r.parent) ?? []), r]);
    else roots.push(r);
  }
  const order = (xs: Row[]): Row[] => [...xs].sort((a, b) => span(a)[0] - span(b)[0] || span(a)[1] - span(b)[1] || a.path.localeCompare(b.path));
  const seen = new Set<string>();
  const walk = (r: Row, depth: number): void => {
    if (seen.has(r.path)) return;
    seen.add(r.path);
    const [a, b] = span(r);
    bars.push({ id: r.path, kind: 'issue', title: r.title, key: r.key, start: a, end: b, depth, category: r.category, type: r.type, status: r.status, row: r });
    for (const k of order(kids.get(r.path) ?? [])) walk(k, Math.min(depth + 1, 6));
  };
  for (const r of order(roots)) walk(r, 0);
  // A parent cycle in the data (a → b → a) leaves rows unwalked: show them flat.
  for (const r of order(dated)) walk(r, 0);

  const bands: RoadBand[] = [];
  for (const c of cycles) {
    const a = dayOf(c.start);
    const b = dayOf(c.end);
    if (a === null || b === null) continue;
    bands.push({ path: c.path, title: c.title, start: Math.min(a, b), end: Math.max(a, b), status: c.status });
  }
  bands.sort((x, y) => x.start - y.start);

  const t = dayOf(today) ?? Math.floor(Date.now() / MS_DAY);
  let lo = t;
  let hi = t;
  for (const x of bars) {
    if (x.start !== null) lo = Math.min(lo, x.start);
    if (x.end !== null) hi = Math.max(hi, x.end);
  }
  for (const x of bands) {
    lo = Math.min(lo, x.start);
    hi = Math.max(hi, x.end);
  }
  return { bars, bands, from: isoOf(lo), to: isoOf(hi), today: isoOf(t) };
}

/** The parent chain of an issue, nearest first (Roadmap's cursor fallback, `cursorIn`). */
export function ancestorsOf(path: string, all: readonly Row[]): string[] {
  const by = new Map(all.map((r) => [r.path, r]));
  const out: string[] = [];
  const seen = new Set([path]);
  let p = by.get(path)?.parent;
  while (p && !seen.has(p)) {
    out.push(p);
    seen.add(p);
    p = by.get(p)?.parent;
  }
  return out;
}

/** The writes of `h l H L` on a bar (`project.date.shift`): field → ISO value.
 *  `both` moves the whole bar; `end` moves the due date, never before the
 *  start. A release has one date (`due`); an issue with one date keeps one. */
export function shiftChange(bar: RoadBar, edge: 'both' | 'end', days: number): Record<string, string> {
  if (!days || bar.start === null || bar.end === null) return {};
  if (bar.kind === 'release') return { due: isoOf(bar.end + days) };
  const r = bar.row;
  const hasStart = dayOf(r?.start) !== null;
  const hasDue = dayOf(r?.due) !== null;
  if (edge === 'end') {
    if (!hasDue) return hasStart ? { due: isoOf(Math.max(bar.end + days, bar.start)) } : {};
    const n = Math.max(bar.end + days, bar.start);
    return n === bar.end ? {} : { due: isoOf(n) };
  }
  const out: Record<string, string> = {};
  if (hasStart) out.start = isoOf(dayOf(r!.start)! + days);
  if (hasDue) out.due = isoOf(dayOf(r!.due)! + days);
  return out;
}

export type Zoom = 'weeks' | 'months';
export const PX_PER_DAY: Record<Zoom, number> = { weeks: 24, months: 6 };

export interface Scale {
  from: number;
  to: number;
  ppd: number;
  width: number;
  x(day: number): number;
}

/** A scale over the model's span padded by whole weeks (weeks) or months (months). */
export function scaleOf(m: Pick<RoadModel, 'from' | 'to'>, zoom: Zoom): Scale {
  let a = dayOf(m.from)!;
  let b = dayOf(m.to)!;
  if (zoom === 'weeks') {
    a -= 7;
    a -= (((a + 3) % 7) + 7) % 7; // the Monday before (day 0 was a Thursday)
    b += 14;
  } else {
    const s = new Date(a * MS_DAY);
    a = Math.round(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - 1, 1) / MS_DAY);
    const e = new Date(b * MS_DAY);
    b = Math.round(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 2, 1) / MS_DAY) - 1;
  }
  const ppd = PX_PER_DAY[zoom];
  return { from: a, to: b, ppd, width: (b - a + 1) * ppd, x: (d) => (d - a) * ppd };
}

export interface Tick {
  day: number;
  x: number;
  /** Day of month and month index (labels are the view's, localised). */
  dom: number;
  month: number;
  year: number;
  major: boolean;
}

/** Axis ticks: every Monday (weeks) or every 1st (months). */
export function ticksOf(s: Scale, zoom: Zoom): Tick[] {
  const out: Tick[] = [];
  for (let d = s.from; d <= s.to; d++) {
    const dt = new Date(d * MS_DAY);
    const dom = dt.getUTCDate();
    const t = { day: d, x: s.x(d), dom, month: dt.getUTCMonth(), year: dt.getUTCFullYear() };
    if (zoom === 'weeks' && dt.getUTCDay() === 1) out.push({ ...t, major: dom <= 7 });
    else if (zoom === 'months' && dom === 1) out.push({ ...t, major: true });
  }
  return out;
}
