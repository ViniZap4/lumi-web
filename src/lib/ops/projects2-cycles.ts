// Cycle points (registry 1.13.0; SPEC-NAVEGACAO-PROJETOS §6.1.1,
// SPEC-PROJECTS-V2 §3.3): `cycle.summary` (every cycle in ruler order with
// its planned and done points, one pass) and `cycle.report` (one cycle in
// detail). Port of lumi-spec go/ops/projects2_cycles.go, held to
// spec/vectors/projects2/ops.json.
//
// The arithmetic lives in pure cores over neutral shapes (`CycleIn`,
// `PointRow`) so the web reads the same numbers from its issue index as
// the planner reads from notes. Restricted folders: the planner only sees
// the notes it is handed (the executor hands over the caller's visible
// ones), and the index rows are already filtered the same way.

import { ErrAmbiguous, ErrInvalidArgs, ErrNotFound, ErrWrongKind, OpError, argIntPtr, argStr, argsObj, errf, goCompare, isoDate, oneLine, parseISODate, trimSpace, addDaysISO } from './core.ts';
import { metaNumber, metaString, round2, stringList } from './projects.ts';
import { foldStatus } from '@lumi/lfm/status';
import { CatDone, categoryOpen } from './projects2-parse.ts';
import { isPathRef, loadBook, RefOK, RefStale, RefAmbiguous, type Book, type IssueRow } from './projects2.ts';
import type { MultiPlanner } from './multi.ts';

type Meta = Record<string, unknown>;

/** Bounds of the `carried` list on an issue (the oldest drop). */
export const CarriedMax = 8;
/** The goal cut in a summary row, in UTF-16 units. */
export const CycleGoalMax = 200;
/** The page size cap (and default) of cycle.summary. */
export const CycleSummaryLimit = 1000;
/** Longer cycles are sampled weekly. */
export const BurndownDailyMax = 92;
export const ReasonCycleClosed = 'cycle_closed';
export const ReasonBadCursor = 'bad_cursor';

// ---- ordering ------------------------------------------------------------------

const enc = new TextEncoder();
const isDigit = (c: number): boolean => c >= 48 && c <= 57;

function trimLeftZeros(b: Uint8Array, i: number, j: number): string {
  while (i < j && b[i] === 48) i++;
  return String.fromCharCode(...b.subarray(i, j));
}

/** Names with digit runs compared as numbers ("S9" < "S10"), then byte order (UTF-8, as Go). */
export function naturalLess(as: string, bs: string): boolean {
  const a = enc.encode(as);
  const b = enc.encode(bs);
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (isDigit(a[i]) && isDigit(b[j])) {
      const si = i;
      const sj = j;
      while (i < a.length && isDigit(a[i])) i++;
      while (j < b.length && isDigit(b[j])) j++;
      const x = trimLeftZeros(a, si, i);
      const y = trimLeftZeros(b, sj, j);
      if (x.length !== y.length) return x.length < y.length;
      if (x !== y) return x < y;
      continue;
    }
    if (a[i] !== b[j]) return a[i] < b[j];
    i++;
    j++;
  }
  if (a.length - i !== b.length - j) return a.length - i < b.length - j;
  return goCompare(as, bs) < 0;
}

/** A cycle's place in the ruler order. */
export interface CycleKey {
  s: string;
  n: string;
  p: string;
}

/** Start ascending (undated last), then the display name in natural order, then the path. */
export function cycleLess(a: CycleKey, b: CycleKey): boolean {
  if ((a.s === '') !== (b.s === '')) return b.s === '';
  if (a.s !== b.s) return a.s < b.s;
  if (a.n !== b.n) return naturalLess(a.n, b.n);
  return goCompare(a.p, b.p) < 0;
}

const HTML_UNSAFE = new RegExp('[<>&\\u2028\\u2029]', 'g');

/** Go's json.Marshal escaping (HTML-safe) of the cursor key, then raw base64url. */
export function encodeCycleCursor(k: CycleKey): string {
  const j = JSON.stringify({ s: k.s, n: k.n, p: k.p }).replace(HTML_UNSAFE, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  let bin = '';
  for (const x of enc.encode(j)) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeCycleCursor(s: string): CycleKey | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    const k = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as Partial<CycleKey>;
    if (!k || typeof k !== 'object' || typeof k.p !== 'string' || k.p === '') return null;
    if ((k.s != null && typeof k.s !== 'string') || (k.n != null && typeof k.n !== 'string')) return null;
    return { s: k.s ?? '', n: k.n ?? '', p: k.p };
  } catch {
    return null;
  }
}

// ---- the cores ----------------------------------------------------------------

/** A cycle note as the cores read it (raw frontmatter values). */
export interface CycleIn {
  path: string;
  /** The trimmed `title` ('' when absent). */
  title: string;
  aliases: string[];
  /** Raw `start` / `end`, `status`, `goal`. */
  start: string;
  end: string;
  status: string;
  goal: string;
  capacity: number | null;
}

/** One issue as the cores read it. */
export interface PointRow {
  /** The resolved `cycle` path ('' when none or broken). */
  cycle: string;
  /** The resolved `carried` paths, deduplicated, in written order. */
  carried: string[];
  category: string;
  /** `est`, else 1. */
  est: number;
  closedAt: string;
  assignee: string;
}

/** active and closed as written (folded), anything else planned. */
export function cycleStateOf(status: string): 'active' | 'closed' | 'planned' {
  const s = foldStatus(status);
  return s === 'active' || s === 'closed' ? s : 'planned';
}

const stemOf = (p: string): string => {
  const b = p.slice(p.lastIndexOf('/') + 1);
  const dot = b.lastIndexOf('.');
  return dot > 0 ? b.slice(0, dot) : b;
};

export const cycleDisplayName = (c: { title?: string; path: string }): string => trimSpace(c.title ?? '') || stemOf(c.path);

/** Cuts s to at most n UTF-16 units without splitting a surrogate pair. */
function cutUTF16(s: string, n: number): string {
  if (s.length <= n) return s;
  let i = n;
  const c = s.charCodeAt(i - 1);
  if (c >= 0xd800 && c <= 0xdbff) i--;
  return s.slice(0, i);
}

export interface CycleAcc {
  planned: number;
  done: number;
  issues: number;
  doneIssues: number;
  carriedOut: number;
  open: number;
  openIssues: number;
  byCategory: Record<string, number>;
}

/** One pass: a row counts in planned(C) when its cycle is C or C is in its
 *  `carried` (once); done(C) counts rows linking C in category done, bounded
 *  by closed_at ≤ end on a closed cycle with an end (velocity). */
export function cyclePoints(cycles: readonly CycleIn[], rows: readonly PointRow[]): Map<string, CycleAcc> {
  const accs = new Map<string, CycleAcc>();
  const meta = new Map<string, { end: string; closed: boolean }>();
  for (const c of cycles) {
    accs.set(c.path, { planned: 0, done: 0, issues: 0, doneIssues: 0, carriedOut: 0, open: 0, openIssues: 0, byCategory: {} });
    meta.set(c.path, { end: c.end, closed: cycleStateOf(c.status) === 'closed' });
  }
  for (const r of rows) {
    const a = r.cycle ? accs.get(r.cycle) : undefined;
    if (a) {
      const m = meta.get(r.cycle)!;
      a.planned += r.est;
      a.issues++;
      a.byCategory[r.category] = (a.byCategory[r.category] ?? 0) + 1;
      if (r.category === CatDone) {
        a.doneIssues++;
        if (!m.closed || m.end === '' || (r.closedAt !== '' && r.closedAt <= m.end)) a.done += r.est;
      }
      if (categoryOpen(r.category)) {
        a.open += r.est;
        a.openIssues++;
      }
    }
    for (const cp of r.carried) {
      if (cp === r.cycle) continue;
      const c = accs.get(cp);
      if (c) {
        c.planned += r.est;
        c.carriedOut++;
      }
    }
  }
  return accs;
}

/** One cycle.summary row (`projnav.Cycle` decodes it as is). */
export interface SummaryRow {
  path: string;
  title?: string;
  aliases?: string[];
  start?: string;
  end?: string;
  status: 'active' | 'closed' | 'planned';
  goal?: string;
  capacity?: number;
  planned: number;
  done: number;
  issues: number;
  done_issues: number;
  carried_out: number;
}

export interface Summary {
  project: string;
  cycles: SummaryRow[];
  total: number;
  max_points: number;
  more: boolean;
  next?: string;
}

/** Every cycle in ruler order with its points, plus the whole-set max. */
export function summarize(cycles: readonly CycleIn[], rows: readonly PointRow[]): { all: { key: CycleKey; row: SummaryRow }[]; maxPoints: number } {
  const accs = cyclePoints(cycles, rows);
  const all: { key: CycleKey; row: SummaryRow }[] = [];
  let maxPts = 0;
  for (const c of cycles) {
    const ac = accs.get(c.path)!;
    const row: SummaryRow = { path: c.path, status: cycleStateOf(c.status), planned: round2(ac.planned), done: round2(ac.done), issues: ac.issues, done_issues: ac.doneIssues, carried_out: ac.carriedOut };
    if (c.title !== '') row.title = c.title;
    if (c.aliases.length) row.aliases = [...c.aliases];
    if (isoDate(c.start)) row.start = c.start;
    if (isoDate(c.end)) row.end = c.end;
    const g = oneLine(c.goal);
    if (g !== '') row.goal = cutUTF16(g, CycleGoalMax);
    if (c.capacity != null) row.capacity = c.capacity;
    all.push({ key: { s: row.start ?? '', n: cycleDisplayName(c), p: c.path }, row });
    maxPts = Math.max(maxPts, round2(ac.planned), round2(ac.done));
  }
  // stable: Array.prototype.sort is stable
  all.sort((x, y) => (cycleLess(x.key, y.key) ? -1 : cycleLess(y.key, x.key) ? 1 : 0));
  return { all, maxPoints: round2(maxPts) };
}

export interface BurnPoint {
  date: string;
  ideal: number;
  /** null after today. */
  remaining: number | null;
}

export interface Report {
  cycle: { path: string; title?: string; start?: string; end?: string; status: string; goal?: string; capacity?: number };
  points: { planned: number; done: number; open: number; carried_out: number };
  issues: { total: number; done: number; open: number; by_category: Record<string, number> };
  load?: number;
  burndown: BurnPoint[];
  step?: number;
  by_assignee: { assignee: string | null; planned: number; done: number }[];
}

/** One cycle in detail: points, counts, load, burndown, by assignee. */
export function reportOf(cn: CycleIn, rows: readonly PointRow[], today: string): Report {
  const ac = cyclePoints([cn], rows).get(cn.path)!;
  const st = cycleStateOf(cn.status);
  const { start, end } = cn;
  const closedBound = st === 'closed' && end !== '';
  const cv: Report['cycle'] = { path: cn.path, status: st };
  if (cn.title !== '') cv.title = cn.title;
  if (isoDate(start)) cv.start = start;
  if (isoDate(end)) cv.end = end;
  const g = oneLine(cn.goal);
  if (g !== '') cv.goal = g;
  if (cn.capacity != null) cv.capacity = cn.capacity;

  const members: { r: PointRow; linking: boolean }[] = [];
  for (const r of rows) {
    const linking = r.cycle === cn.path;
    if (linking || r.carried.includes(cn.path)) members.push({ r, linking });
  }
  const countsDone = (m: { r: PointRow; linking: boolean }): boolean => m.linking && m.r.category === CatDone && (!closedBound || (m.r.closedAt !== '' && m.r.closedAt <= end));

  const res: Report = {
    cycle: cv,
    points: { planned: round2(ac.planned), done: round2(ac.done), open: round2(ac.open), carried_out: ac.carriedOut },
    issues: { total: ac.issues, done: ac.doneIssues, open: ac.openIssues, by_category: { ...ac.byCategory } },
    burndown: [],
    by_assignee: [],
  };
  if (cn.capacity != null && cn.capacity > 0) res.load = round2(ac.planned / cn.capacity);

  const ts = parseISODate(start);
  const te = parseISODate(end);
  if (ts != null && te != null && te >= ts) {
    const span = Math.floor((te - ts) / 86_400_000 + 0.5);
    const step = span + 1 > BurndownDailyMax ? 7 : 1;
    const planned = round2(ac.planned);
    const days: number[] = [];
    for (let d = 0; d <= span; d += step) days.push(d);
    if (days[days.length - 1] !== span) days.push(span);
    for (const d of days) {
      const date = addDaysISO(start, d);
      const ideal = span > 0 ? round2((planned * (span - d)) / span) : 0;
      if (date > today) {
        res.burndown.push({ date, ideal, remaining: null });
        continue;
      }
      let burned = 0;
      for (const m of members) if (countsDone(m) && m.r.closedAt !== '' && m.r.closedAt <= date) burned += m.r.est;
      res.burndown.push({ date, ideal, remaining: round2(planned - burned) });
    }
    if (step !== 1) res.step = step;
  }

  const per = new Map<string, { who: string; planned: number; done: number }>();
  for (const m of members) {
    const w = m.r.assignee;
    let x = per.get(w);
    if (!x) per.set(w, (x = { who: w, planned: 0, done: 0 }));
    x.planned += m.r.est;
    if (countsDone(m)) x.done += m.r.est;
  }
  const order = [...per.values()].sort((x, y) => {
    if ((x.who === '') !== (y.who === '')) return y.who === '' ? -1 : 1;
    if (x.planned !== y.planned) return y.planned - x.planned;
    return goCompare(x.who, y.who);
  });
  res.by_assignee = order.map((x) => ({ assignee: x.who === '' ? null : x.who, planned: round2(x.planned), done: round2(x.done) }));
  return res;
}

// ---- the planners (notes → cores) ---------------------------------------------------

const mdPath = (s: string): string => {
  s = trimSpace(s);
  return s.endsWith('.md') ? s : s + '.md';
};

/** go/ops findNote: a path of the kind, else a name among notes of the kind. */
function findNote(b: Book, kind: string, arg: string) {
  arg = trimSpace(arg);
  if (arg === '') throw errf(ErrInvalidArgs, `a ${kind} is required`);
  const direct = b.noteOf(kind, mdPath(arg));
  if (direct) return direct;
  if (Object.prototype.hasOwnProperty.call(b.inp.notes, mdPath(arg)) && isPathRef(arg)) throw errf(ErrWrongKind, `${mdPath(arg)} is not a ${kind} (lumi: ${kind})`);
  const res = b.resolve(kind, '', arg);
  if ((res.state === RefOK || res.state === RefStale) && res.path) return b.noteOf(kind, res.path)!;
  if (res.state === RefAmbiguous) throw errf(ErrAmbiguous, `${JSON.stringify(arg)} matches several ${kind}s`);
  throw errf(ErrNotFound, `${kind} ${JSON.stringify(arg)} not found`);
}

function projectRows(b: Book, arg: string): { rows: IssueRow[]; project: string } {
  if (arg === '' || foldStatus(arg) === 'all') return { rows: b.rows, project: 'all' };
  const n = findNote(b, 'project', arg);
  if (n.overall) return { rows: b.rows, project: n.path };
  return { rows: b.rows.filter((r) => r.projects.includes(n.path)), project: n.path };
}

function cyclesOf(b: Book): CycleIn[] {
  return (b.kinds.get('cycle')?.notes ?? []).map((n) => {
    const m = n.meta as Meta;
    return { path: n.path, title: trimSpace(metaString(m, 'title')), aliases: [...n.aliases], start: metaString(m, 'start'), end: metaString(m, 'end'), status: metaString(m, 'status'), goal: metaString(m, 'goal'), capacity: metaNumber(m, 'capacity') };
  });
}

/** An issue's `carried` entries resolved to cycle paths (broken and ambiguous drop), deduplicated. */
function carriedOf(b: Book, r: IssueRow): string[] {
  const out: string[] = [];
  for (const raw of stringList(r.meta.carried)) {
    const res = b.resolve('cycle', r.path, raw);
    if ((res.state !== RefOK && res.state !== RefStale) || !res.path || out.includes(res.path)) continue;
    out.push(res.path);
  }
  return out;
}

function pointRows(b: Book, rows: readonly IssueRow[]): PointRow[] {
  return rows.map((r) => ({
    cycle: r.cycle && (r.cycle.state === RefOK || r.cycle.state === RefStale) && r.cycle.path ? r.cycle.path : '',
    carried: carriedOf(b, r),
    category: r.category,
    est: r.est != null ? r.est : 1,
    closedAt: r.closedAt,
    assignee: r.assignee,
  }));
}

function needProject(a: Meta): string {
  const p = argStr(a, 'project');
  if (trimSpace(p) === '') throw errf(ErrInvalidArgs, 'project is required (a project note or "all")');
  return p;
}

export const planCycleSummary: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['project', 'after', 'limit']);
  const project = needProject(a);
  let limit = CycleSummaryLimit;
  const l = argIntPtr(a, 'limit');
  if (l != null) {
    if (l < 1 || l > CycleSummaryLimit) throw errf(ErrInvalidArgs, `limit is 1 to ${CycleSummaryLimit}`);
    limit = l;
  }
  const afterRaw = argStr(a, 'after');
  let after: CycleKey | null = null;
  if (afterRaw !== '') {
    after = decodeCycleCursor(afterRaw);
    if (!after) throw new OpError(ErrInvalidArgs, 'the cursor no longer decodes; restart without after', { reason: ReasonBadCursor });
  }
  const b = loadBook(inp, ctx);
  const pr = projectRows(b, project);
  const { all, maxPoints } = summarize(cyclesOf(b), pointRows(b, pr.rows));
  const page: SummaryRow[] = [];
  let more = false;
  let last: CycleKey | null = null;
  for (const x of all) {
    if (after && !cycleLess(after, x.key)) continue;
    if (page.length === limit) {
      more = true;
      break;
    }
    page.push(x.row);
    last = x.key;
  }
  const res: Summary = { project: pr.project, cycles: page, total: all.length, max_points: maxPoints, more };
  if (more && last) res.next = encodeCycleCursor(last);
  return { steps: [], result: res };
};

export const planCycleReport: MultiPlanner = (inp, raw, ctx) => {
  const a = argsObj(raw, ['cycle', 'project']);
  const project = needProject(a);
  const b = loadBook(inp, ctx);
  const cn = findNote(b, 'cycle', argStr(a, 'cycle'));
  const pr = projectRows(b, project);
  const cin = cyclesOf(b).find((c) => c.path === cn.path)!;
  return { steps: [], result: reportOf(cin, pointRows(b, pr.rows), b.today) };
};
