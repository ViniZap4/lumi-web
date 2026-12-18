// The sprint ruler, the cycle picker and the cycle jumps
// (SPEC-NAVEGACAO-PROJETOS §6.1–§6.4): port of lumi-spec go/projnav
// cycles.go, ruler.go, picker.go and the number / name half of jump.go,
// held to spec/vectors/projnav ruler.json, picker.json and jump.json. Pure.

import { foldStatus } from '../../ops/status.ts';
import { naturalLess } from '../../ops/projects2-cycles.ts';
import { MAX_COUNT } from '../../shell-keymap.ts';

/** What the ruler and the picker read of a cycle (a `cycle.summary` row decodes as is). */
export interface Cycle {
  path: string;
  title?: string;
  aliases?: string[];
  start?: string;
  end?: string;
  status?: string;
  goal?: string;
  capacity?: number;
  done?: number;
  planned?: number;
  issues?: number;
  done_issues?: number;
  carried_out?: number;
}

export type CycleState = 'active' | 'closed' | 'planned';
export type Tone = 'primary' | 'warning' | 'muted';
export type TickStyle = 'solid' | 'outline' | 'dotted';

export const stem = (p: string): string => {
  const b = p.slice(p.lastIndexOf('/') + 1);
  const dot = b.lastIndexOf('.');
  return dot > 0 ? b.slice(0, dot) : b;
};

/** The display name: the title, else the file stem. */
export const nameOf = (c: Cycle): string => (c.title ?? '').trim() || stem(c.path);

/** Status read tolerantly: active and closed as written, anything else planned. */
export function stateOf(c: Cycle): CycleState {
  const s = (c.status ?? '').trim().toLowerCase();
  return s === 'active' || s === 'closed' ? s : 'planned';
}

/** A closed cycle that delivered under 80 % of its plan. */
export const under = (c: Cycle): boolean => stateOf(c) === 'closed' && (c.planned ?? 0) > 0 && (c.done ?? 0) < 0.8 * (c.planned ?? 0);

/** The ruler order: start ascending, undated last, then the name in natural order. */
export function order(cs: readonly Cycle[]): Cycle[] {
  return [...cs].sort((a, b) => {
    if (!a.start !== !b.start) return a.start ? -1 : 1;
    if ((a.start ?? '') !== (b.start ?? '')) return (a.start ?? '') < (b.start ?? '') ? -1 : 1;
    const x = nameOf(a);
    const y = nameOf(b);
    return naturalLess(x, y) ? -1 : naturalLess(y, x) ? 1 : 0;
  });
}

/** The active cycle (the last in order when several claim it), -1 when none. */
export function activeIndex(ordered: readonly Cycle[]): number {
  for (let i = ordered.length - 1; i >= 0; i--) if (stateOf(ordered[i]) === 'active') return i;
  return -1;
}

/** Where Ciclo opens: active, else the first dated planned, else the last closed, else the first undated planned. */
export function defaultIndex(ordered: readonly Cycle[]): number {
  const a = activeIndex(ordered);
  if (a >= 0) return a;
  let i = ordered.findIndex((c) => stateOf(c) === 'planned' && !!c.start);
  if (i >= 0) return i;
  for (i = ordered.length - 1; i >= 0; i--) if (stateOf(ordered[i]) === 'closed') return i;
  return ordered.findIndex((c) => stateOf(c) === 'planned');
}

// ---- ticks ------------------------------------------------------------------------

export interface Tick {
  height: number;
  tone: Tone;
  style: TickStyle;
  under?: boolean;
}

export const FLOOR_HEIGHT = 0.18;
const round = (x: number, places: number): number => {
  const p = 10 ** places;
  return Math.round(x * p) / p;
};

export function maxPoints(cs: readonly Cycle[]): number {
  let m = 0;
  for (const c of cs) m = Math.max(m, c.done ?? 0, c.planned ?? 0);
  return m;
}

/** One cycle's tick: planned points for a planned cycle, done otherwise, over max with a floor. */
export function tickOf(c: Cycle, max: number, active: boolean): Tick {
  const pts = stateOf(c) === 'planned' ? (c.planned ?? 0) : (c.done ?? 0);
  const h = max > 0 ? Math.max(FLOOR_HEIGHT, pts / max) : FLOOR_HEIGHT;
  const u = under(c);
  const t: Tick = { height: round(h, 3), tone: active ? 'primary' : u ? 'warning' : 'muted', style: !c.start ? 'dotted' : stateOf(c) === 'planned' ? 'outline' : 'solid' };
  if (u) t.under = true;
  return t;
}

/** Every tick, with only `activeIndex` as the active one. `max` defaults to the set's MaxPoints
 *  (pass `cycle.summary`'s `max_points` when the list is one page of more). */
export function ticks(ordered: readonly Cycle[], max = maxPoints(ordered)): Tick[] {
  const act = activeIndex(ordered);
  return ordered.map((c, i) => tickOf(c, max, i === act));
}

// ---- the window and the positions ---------------------------------------------------

export const LABEL_SHARE = 40;
export const MIN_PITCH_PX = 2;

export const labelsForWidth = (px: number): 1 | 3 | 5 => (px >= 520 ? 5 : px >= 360 ? 3 : 1);

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));

/** The labelled range, centred on the viewed cycle and clamped at the ends; null with no cycles. */
export function rulerWindow(n: number, viewed: number, labels: number): { first: number; last: number; centre: number } | null {
  if (n <= 0) return null;
  viewed = clamp(viewed, 0, n - 1);
  if (labels >= n) return { first: 0, last: n - 1, centre: viewed };
  const h = Math.floor(labels / 2);
  const centre = clamp(viewed, h, n - 1 - h);
  return { first: centre - h, last: centre + h, centre };
}

/** The x centres (% of the track) for a fractional window centre: continuous in c. O(n). */
export function positions(n: number, labels: number, c: number): number[] {
  const xs = new Array<number>(Math.max(0, n)).fill(0);
  if (n <= 0) return xs;
  if (labels >= n) {
    for (let k = 0; k < n; k++) xs[k] = ((k + 0.5) * 100) / n;
    return xs;
  }
  const h = Math.floor(labels / 2);
  c = Math.max(h, Math.min(n - 1 - h, c));
  const lab = LABEL_SHARE / labels;
  const rest = (100 - LABEL_SHARE) / (n - labels);
  const lo = c - labels / 2;
  const hi = c + labels / 2;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const inside = Math.max(0, Math.min(k + 0.5, hi) - Math.max(k - 0.5, lo));
    const w = inside * lab + (1 - inside) * rest;
    xs[k] = acc + w / 2;
    acc += w;
  }
  return xs;
}

/** How many adjacent ticks merge so marks sit at least minPitch apart. */
export function groupSize(n: number, labels: number, track: number, minPitch: number): number {
  if (n <= labels || track <= 0) return 1;
  const pitch = (track * (100 - LABEL_SHARE)) / 100 / (n - labels);
  if (pitch >= minPitch) return 1;
  return Math.ceil(minPitch / pitch - 1e-9);
}

export interface Bucket {
  from: number;
  to: number;
  height: number;
  tone: Tone;
  style: TickStyle;
}

function merge(ts: readonly Tick[], from: number, to: number): Bucket {
  const b: Bucket = { from, to, height: 0, tone: 'muted', style: ts[from].style };
  for (const t of ts.slice(from, to + 1)) {
    b.height = Math.max(b.height, t.height);
    if (t.tone === 'primary') b.tone = 'primary';
    else if (t.tone === 'warning' && b.tone !== 'primary') b.tone = 'warning';
    if (t.style !== b.style) b.style = 'solid';
  }
  return b;
}

/** The marks outside [first, last], grouped by m counting outward from the window. */
export function buckets(ts: readonly Tick[], first: number, last: number, m: number): Bucket[] {
  m = Math.max(1, m);
  const left: Bucket[] = [];
  const right: Bucket[] = [];
  for (let to = first - 1; to >= 0; to -= m) left.unshift(merge(ts, Math.max(0, to - m + 1), to));
  for (let from = last + 1; from < ts.length; from += m) right.push(merge(ts, from, Math.min(ts.length - 1, from + m - 1)));
  return [...left, ...right];
}

/** `[c` / `]c` / `[C` / `]C`: clamped; a move that changes nothing refuses at its edge. */
export function stepCycle(n: number, viewed: number, by: number): { to: number; edge: '' | 'first' | 'last' | 'none' } {
  if (n <= 0) return { to: -1, edge: 'none' };
  viewed = clamp(viewed, 0, n - 1);
  const to = clamp(viewed + by, 0, n - 1);
  if (to === viewed && by !== 0) return { to, edge: by < 0 ? 'first' : 'last' };
  return { to, edge: '' };
}

/** The index nearest to x (% of the track) over ascending positions: a binary search. */
export function nearest(xs: readonly number[], x: number): number {
  if (!xs.length) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && Math.abs(xs[lo - 1] - x) <= Math.abs(xs[lo] - x) ? lo - 1 : lo;
}

// ---- jumps (§6.3) -----------------------------------------------------------------------

/** The number a display name carries: its final ASCII digit run, when that run
 *  starts the name or follows a letter or a space (`S42`, `2026 sem 7`). */
export function cycleNumber(name: string): number | null {
  name = name.trim();
  let i = name.length;
  while (i > 0 && name.charCodeAt(i - 1) >= 48 && name.charCodeAt(i - 1) <= 57) i--;
  if (i === name.length || name.length - i > 9) return null;
  if (i > 0) {
    const prev = [...name.slice(0, i)].pop()!;
    if (!/[\p{L}\s]/u.test(prev)) return null;
  }
  return Number(name.slice(i));
}

export interface NotFound {
  first: string;
  last: string;
}

/** The cycle n reaches: the one whose name carries n (the last in order); only when no name
 *  carries a number, the n-th in order. */
export function resolveNumber(ordered: readonly Cycle[], n: number): { index: number } | { error: NotFound } {
  let numbered = false;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const k = cycleNumber(nameOf(ordered[i]));
    if (k != null && k === n) return { index: i };
    numbered ||= k != null;
  }
  if (!numbered && n >= 1 && n <= ordered.length) return { index: n - 1 };
  return { error: ordered.length ? { first: nameOf(ordered[0]), last: nameOf(ordered[ordered.length - 1]) } : { first: '', last: '' } };
}

/** `:ciclo <name>`: display name, stem or alias, folded; the last in order. -1: open the picker. */
export function resolveName(ordered: readonly Cycle[], name: string): number {
  const want = foldStatus(name);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const c = ordered[i];
    if ([nameOf(c), stem(c.path), ...(c.aliases ?? [])].some((k) => foldStatus(k) === want)) return i;
  }
  return -1;
}

const ACTIVE_WORDS = new Set(['ativo', 'atual', 'active', 'current']);
const PROJECT_VERBS: Record<string, string> = { regras: 'project.rules', rules: 'project.rules', adotar: 'project.adopt', adopt: 'project.adopt', nota: 'project.note', note: 'project.note' };

/** The project command line (`:ciclo`, `:cycle`, the bar verbs); null when the line is not one. */
export function parseCommand(line: string): { command: string; args?: Record<string, unknown> } | null {
  let s = line.trim();
  if (s.startsWith(':')) s = s.slice(1);
  s = s.trim();
  const m = /\s/u.exec(s);
  const word = m ? s.slice(0, m.index) : s;
  const rest = m ? s.slice(m.index).trim() : '';
  const w = word.toLowerCase();
  if (PROJECT_VERBS[w] && rest === '') return { command: PROJECT_VERBS[w] };
  if (w !== 'ciclo' && w !== 'cycle') return null;
  if (rest === '') return { command: 'project.tab', args: { view: 'cycle' } };
  if (ACTIVE_WORDS.has(foldStatus(rest))) return { command: 'cycle.active' };
  const num = rest.replace(/^#/, '');
  if (/^[0-9]+$/.test(num)) {
    let n = 0;
    for (const ch of num) n = Math.min(MAX_COUNT, n * 10 + Number(ch));
    return { command: 'cycle.goto', args: { n } };
  }
  return { command: 'cycle.goto', args: { name: rest } };
}

// ---- the picker (§6.4) ---------------------------------------------------------------

export type PickerRow =
  | { kind: 'cycle'; path: string; name: string }
  | { kind: 'label'; key: 'planned' | 'closed'; count: number }
  | { kind: 'group'; key: string; count: number; open?: boolean };

/** "YYYY-Qn", "none" without a date. */
export function quarter(date: string | undefined): string {
  if (!date || date.length < 7) return 'none';
  const m = Number(date.slice(5, 7));
  if (!Number.isInteger(m) || m < 1 || m > 12) return 'none';
  return `${date.slice(0, 4)}-Q${Math.floor((m - 1) / 3) + 1}`;
}

const MONTHS = {
  pt: ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'],
  ptLong: ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'],
  en: ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'],
  enLong: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
};
const STATE_WORDS: Record<CycleState, string> = { planned: 'planejado planned', active: 'ativo active', closed: 'encerrado closed' };

function dateWords(date: string | undefined): string {
  if (!date || date.length < 7) return '';
  const m = Number(date.slice(5, 7));
  if (!Number.isInteger(m) || m < 1 || m > 12) return '';
  const i = m - 1;
  return [MONTHS.pt[i], MONTHS.ptLong[i], MONTHS.en[i], MONTHS.enLong[i], date.slice(0, 4)].join(' ');
}

export const haystack = (c: Cycle): string => foldStatus([nameOf(c), (c.aliases ?? []).join(' '), c.goal ?? '', dateWords(c.start), dateWords(c.end), STATE_WORDS[stateOf(c)]].join(' '));

/** Every whitespace token of the folded query is a substring of the cycle's haystack. */
export function matches(c: Cycle, query: string): boolean {
  const h = haystack(c);
  return foldStatus(query)
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => h.includes(t));
}

/** The picker's rows: the active cycle, "planned" ascending, "closed" descending by quarter
 *  (the most recent and the viewed cycle's quarter open; every match open under a query). */
export function pickerRows(ordered: readonly Cycle[], query: string, viewed: string, folds: ReadonlyMap<string, boolean> = new Map()): PickerRow[] {
  const q = query.trim() !== '';
  const active: Cycle[] = [];
  const planned: Cycle[] = [];
  let closed: Cycle[] = [];
  const undated: Cycle[] = [];
  for (const c of ordered) {
    if (!matches(c, query)) continue;
    const s = stateOf(c);
    if (s === 'active') active.push(c);
    else if (s === 'closed') (c.start ? closed.unshift(c) : undated.push(c));
    else planned.push(c);
  }
  closed = [...closed, ...undated];
  const row = (c: Cycle): PickerRow => ({ kind: 'cycle', path: c.path, name: nameOf(c) });
  const rows: PickerRow[] = active.map(row);
  if (planned.length) rows.push({ kind: 'label', key: 'planned', count: planned.length }, ...planned.map(row));
  if (!closed.length) return rows;
  rows.push({ kind: 'label', key: 'closed', count: closed.length });
  const open = new Set([quarter(closed[0].start)]);
  for (const c of closed) if (c.path === viewed) open.add(quarter(c.start));
  const groups = new Map<string, Cycle[]>();
  for (const c of closed) {
    const k = quarter(c.start);
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(c);
  }
  for (const [key, cs] of groups) {
    const isOpen = q || (folds.get(key) ?? open.has(key));
    const g: PickerRow = { kind: 'group', key, count: cs.length };
    if (isOpen) g.open = true;
    rows.push(g);
    if (isOpen) rows.push(...cs.map(row));
  }
  return rows;
}

/** The cycle row the cursor lands on: the viewed one (empty query), else the first whose name
 *  equals the query, else the first match. */
export function pickerCursor(rows: readonly PickerRow[], query: string, viewed: string): string {
  const q = foldStatus(query);
  let first = '';
  for (const r of rows) {
    if (r.kind !== 'cycle') continue;
    if ((q !== '' && foldStatus(r.name) === q) || (q === '' && r.path === viewed)) return r.path;
    if (first === '') first = r.path;
  }
  return first;
}
