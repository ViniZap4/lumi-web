// Roadmap timeline math (SPEC-PROJECTS §4.4): ISO dates ↔ day numbers,
// the scale for a zoom (semanas / meses), axis ticks, the rows of
// `roadmap.read` and what a drag writes. Pure, unit-tested; the view
// (components/projects/RoadmapView.svelte) only draws.

import type { EpicView, MilestoneView, Roadmap, SprintRow } from './api.ts';
import tp from '../i18n/catalog/projects.ts';
import tc from '../i18n/catalog/common.ts';
import { fmt } from '../i18n/core.svelte.ts';

export type Zoom = 'weeks' | 'months';

/** Pixels per day per zoom. */
export const PX_PER_DAY: Record<Zoom, number> = { weeks: 28, months: 7 };

const MS_DAY = 86_400_000;
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Day number (days since 1970-01-01, UTC) of an ISO date; null if invalid. */
export function dayOf(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const m = ISO.exec(iso);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  if (d.getUTCMonth() !== Number(m[2]) - 1) return null;
  return Math.round(t / MS_DAY);
}

/** ISO date of a day number. */
export function isoOf(day: number): string {
  const d = new Date(day * MS_DAY);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function addDaysISO(iso: string, n: number): string {
  const d = dayOf(iso);
  return d === null ? iso : isoOf(d + n);
}

export interface Scale {
  zoom: Zoom;
  /** First and last day shown (inclusive). */
  from: number;
  to: number;
  pxPerDay: number;
  width: number;
  /** x of the start of a day. */
  x(day: number): number;
  /** Day under an x (floor). */
  dayAt(x: number): number;
}

/** A scale over [from, to] padded to whole weeks/months plus a margin. */
export function makeScale(fromISO: string | undefined, toISO: string | undefined, today: string, zoom: Zoom): Scale {
  const t = dayOf(today) ?? Math.floor(Date.now() / MS_DAY);
  let a = dayOf(fromISO) ?? t - 14;
  let b = dayOf(toISO) ?? t + 28;
  a = Math.min(a, t);
  b = Math.max(b, t);
  if (zoom === 'weeks') {
    // Monday before (1970-01-01 was a Thursday: day 0 → weekday 4, Mon=1).
    a -= 7;
    a -= (((a + 3) % 7) + 7) % 7;
    b += 14;
  } else {
    const s = new Date(a * MS_DAY);
    a = Math.round(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - 1, 1) / MS_DAY);
    const e = new Date(b * MS_DAY);
    b = Math.round(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 2, 1) / MS_DAY) - 1;
  }
  const ppd = PX_PER_DAY[zoom];
  return {
    zoom,
    from: a,
    to: b,
    pxPerDay: ppd,
    width: (b - a + 1) * ppd,
    x: (d) => (d - a) * ppd,
    dayAt: (x) => a + Math.floor(x / ppd),
  };
}

export interface Tick {
  day: number;
  x: number;
  label: string;
  /** A month boundary (stronger grid line). */
  major: boolean;
}


/** Axis ticks: every Monday (weeks) or every 1st (months). */
export function ticks(s: Scale): Tick[] {
  const out: Tick[] = [];
  const MONTHS = tc.date.monthsShort;
  for (let d = s.from; d <= s.to; d++) {
    const dt = new Date(d * MS_DAY);
    const dom = dt.getUTCDate();
    const mon = dt.getUTCDay() === 1;
    if (s.zoom === 'weeks' && mon) {
      out.push({ day: d, x: s.x(d), label: fmt(tc.date.dayMonth, { d: dom, month: MONTHS[dt.getUTCMonth()] }), major: dom <= 7 });
    } else if (s.zoom === 'months' && dom === 1) {
      out.push({ day: d, x: s.x(d), label: dt.getUTCMonth() === 0 ? `${MONTHS[0]} ${dt.getUTCFullYear()}` : MONTHS[dt.getUTCMonth()], major: true });
    }
  }
  return out;
}

/** A drawable item of the timeline. */
export interface RoadItem {
  kind: 'milestone' | 'epic';
  path: string;
  title: string;
  /** Bars: start/end day (inclusive); diamonds: start = end = due. */
  start: number | null;
  end: number | null;
  state: string;
  percent: number;
  color?: string;
  src: MilestoneView | EpicView;
}

export interface Band {
  path: string;
  name: string;
  start: number;
  end: number;
  current: boolean;
  closed: boolean;
  goal?: string;
  sprint: SprintRow;
}

/** Sprint bands (dated sprints only). */
export function bands(r: Roadmap): Band[] {
  const out: Band[] = [];
  for (const s of r.sprints ?? []) {
    const a = dayOf(s.start);
    const b = dayOf(s.end);
    if (a === null || b === null) continue;
    out.push({ path: s.path, name: s.name ?? baseName(s.path), start: a, end: b, current: !!s.current, closed: s.status === 'closed', goal: s.goal, sprint: s });
  }
  return out;
}

/** Rows: milestones first (by due), then epics (by start), as the read sorts them. */
export function items(r: Roadmap): RoadItem[] {
  const out: RoadItem[] = [];
  for (const m of r.milestones ?? []) {
    const d = dayOf(m.due);
    out.push({ kind: 'milestone', path: m.path, title: m.title, start: d, end: d, state: m.state, percent: m.percent ?? 0, src: m });
  }
  for (const e of r.epics ?? []) {
    let a = dayOf(e.start);
    let b = dayOf(e.target);
    if (a === null && b !== null) a = b;
    if (b === null && a !== null) b = a;
    out.push({ kind: 'epic', path: e.path, title: e.title, start: a, end: b, state: e.state, percent: e.percent ?? 0, color: e.color, src: e });
  }
  return out;
}

export function baseName(p: string): string {
  return (p.split('/').pop() ?? p).replace(/\.(md|canvas)$/, '');
}

export type DragMode = 'move' | 'start' | 'end';

/**
 * The frontmatter a drag (or h/l) of `days` writes: a milestone's `due`;
 * an epic's `start` and `target` (move), or one of them (edges, never
 * crossing the other). Empty when nothing changes.
 */
export function dragChange(it: RoadItem, mode: DragMode, days: number): Record<string, string> {
  if (!days || it.start === null || it.end === null) return {};
  if (it.kind === 'milestone') return { due: isoOf(it.start + days) };
  const e = it.src as EpicView;
  if (mode === 'move') {
    const out: Record<string, string> = {};
    if (e.start || !e.target) out.start = isoOf(it.start + days);
    if (e.target || !e.start) out.target = isoOf(it.end + days);
    return out;
  }
  if (mode === 'start') {
    const n = Math.min(it.start + days, it.end);
    return n === it.start ? {} : { start: isoOf(n) };
  }
  const n = Math.max(it.end + days, it.start);
  return n === it.end ? {} : { target: isoOf(n) };
}

/** The item after applying a change (optimistic update). */
export function withChange(it: RoadItem, ch: Record<string, string>): RoadItem {
  if (it.kind === 'milestone') {
    const d = ch.due ? dayOf(ch.due) : it.start;
    return { ...it, start: d, end: d, src: { ...it.src, ...ch } };
  }
  const start = ch.start ? dayOf(ch.start) : it.start;
  const end = ch.target ? dayOf(ch.target) : it.end;
  return { ...it, start, end, src: { ...it.src, ...ch } };
}

const TONES: Record<string, string> = {
  muted: 'var(--ink-3)',
  primary: 'var(--color-primary)',
  accent: 'var(--color-accent)',
  success: 'var(--ok)',
  warning: 'var(--color-warning)',
  danger: 'var(--color-error)',
  info: 'var(--color-info)',
  secondary: 'var(--color-secondary)',
};

/** CSS colour of an epic `color` (canvas preset 1–6, #hex, or a tone
 *  token); never passes arbitrary CSS through. */
export function colorCSS(c: string | undefined, fallback = 'var(--accent)'): string {
  if (!c) return fallback;
  if (/^[1-6]$/.test(c)) return `var(--canvas-${c})`;
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)) return c;
  return TONES[c] ?? fallback;
}

/** Label of a computed state (active locale). */
export function stateLabel(s: string): string {
  return s === 'atrasado' ? tp.state.late : s === 'concluído' ? tp.state.done : tp.state.open;
}

/** Short date (`3 dez`, en `Dec 3`). */
export function shortDate(iso: string | undefined | null): string {
  const d = dayOf(iso);
  if (d === null) return '';
  const dt = new Date(d * MS_DAY);
  return fmt(tc.date.dayMonth, { d: dt.getUTCDate(), month: tc.date.monthsShort[dt.getUTCMonth()] });
}
