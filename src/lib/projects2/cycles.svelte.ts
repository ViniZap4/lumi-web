// Ciclo and Relatórios data (SPEC-NAVEGACAO-PROJETOS §6.1.1): the book's
// cycles with the project's points (`cycle.summary`, one request), the
// viewed cycle in detail (`cycle.report`) and Relatórios' counts
// (`project.status`). The executor's answers are the source: they see
// `carried`, hidden folders and the cycle notes' goal / capacity. Offline
// (or on a server without 1.13.0) the same cores (ops/projects2-cycles.ts)
// run over the persisted issue index, which holds only what the server
// already let this person see.
//
// Refresh: at most once per 2 s per view, never while the window is hidden
// (one catch-up when it shows again). Lazy chunk only.

import { cycleDisplayName, reportOf, summarize, type CycleIn, type PointRow, type Report, type Summary, type SummaryRow } from '../ops/projects2-cycles.ts';
import { P2Error, readCycleReport, readCycleSummary, readProjectStatus, type ProjectStatus2 } from './p2api.ts';
import type { CycleNote, Row } from './types.ts';
import { cachedRows } from './issue-index.ts';
import { openInCycle } from './cycle-view.ts';

/** N of the `X` carry prompt: the book's open issues linking `cycle` (every
 *  project: `cycle.report {project: "all"}`), else this device's whole index. */
export async function closeCount(vaultID: string, cycle: string): Promise<number> {
  try {
    return (await readCycleReport(vaultID, cycle, 'all')).issues.open;
  } catch {
    return openInCycle((await cachedRows(vaultID)) ?? [], cycle);
  }
}

export const REFRESH_MS = 2000;

/** A cycle.summary row back to the cores' input (status is already normalised). */
const cycleIn = (c: SummaryRow | CycleNote): CycleIn => ({
  path: c.path,
  title: (c.title ?? '').trim(),
  aliases: 'aliases' in c && c.aliases ? [...c.aliases] : [],
  start: c.start ?? '',
  end: c.end ?? '',
  status: c.status ?? '',
  goal: c.goal ?? '',
  capacity: c.capacity ?? null,
});

/** The index rows as the cores read them: a reference to a cycle not listed counts nowhere. */
export function pointRows(rows: readonly Row[], known: ReadonlySet<string>): PointRow[] {
  return rows.map((r) => ({
    cycle: r.cycle && known.has(r.cycle) ? r.cycle : '',
    carried: (r.carried ?? []).filter((c) => known.has(c)),
    category: r.category,
    est: r.est ?? 1,
    closedAt: r.closed_at ?? '',
    assignee: r.assignee ?? '',
  }));
}

/** cycle.summary computed from the index rows (one pass, no request). */
export function localSummary(project: string, rows: readonly Row[], cycles: readonly (SummaryRow | CycleNote)[]): Summary {
  const ins = cycles.map(cycleIn);
  const { all, maxPoints } = summarize(ins, pointRows(rows, new Set(ins.map((c) => c.path))));
  return { project, cycles: all.map((x) => x.row), total: all.length, max_points: maxPoints, more: false };
}

/** cycle.report computed from the index rows. */
export function localReport(cycle: SummaryRow | CycleNote, rows: readonly Row[], known: readonly string[], today: string): Report {
  return reportOf(cycleIn(cycle), pointRows(rows, new Set(known)), today);
}

export const cycleName = (c: { title?: string; path: string }): string => cycleDisplayName(c);

export interface CycleSource {
  readonly vaultID: string;
  readonly project: string;
  readonly rows: readonly Row[];
  readonly cycles: readonly CycleNote[];
  readonly today: string;
}

export class CycleData {
  summary = $state.raw<Summary | null>(null);
  report = $state.raw<Report | null>(null);
  status = $state.raw<ProjectStatus2 | null>(null);
  /** The first summary is on its way ("calculando"). */
  calculating = $state(true);
  /** The numbers came from this device's index (offline or an older server). */
  local = $state(false);
  error = $state<string | null>(null);

  private ctl: AbortController | null = null;
  private last = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private reportFor = '';
  private wantStatus = false;
  private readonly onVisible = (): void => {
    if (document.visibilityState === 'visible' && this.dirty) this.refresh();
  };

  constructor(private readonly src: CycleSource) {
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
  }

  destroy(): void {
    this.ctl?.abort();
    if (this.timer) clearTimeout(this.timer);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
  }

  /** The summary rows in ruler order. */
  get cycles(): SummaryRow[] {
    return this.summary?.cycles ?? [];
  }

  /** Reads the summary, the viewed cycle's report and (Relatórios) the counts. */
  async load(viewed = this.reportFor, withStatus = this.wantStatus): Promise<void> {
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    this.last = Date.now();
    this.dirty = false;
    this.reportFor = viewed;
    this.wantStatus = withStatus;
    const { vaultID, project } = this.src;
    try {
      const s = await readCycleSummary(vaultID, project, ctl.signal);
      if (ctl.signal.aborted) return;
      this.summary = s;
      this.local = false;
      this.error = null;
      const [rep, st] = await Promise.all([
        viewed && s.cycles.some((c) => c.path === viewed) ? readCycleReport(vaultID, viewed, project, ctl.signal).catch(() => null) : Promise.resolve(null),
        withStatus ? readProjectStatus(vaultID, project, ctl.signal).catch(() => null) : Promise.resolve(this.status),
      ]);
      if (ctl.signal.aborted) return;
      if (this.reportFor === viewed) this.report = rep;
      this.status = st;
    } catch (e) {
      if (ctl.signal.aborted) return;
      this.fallback();
      if (!(e as P2Error).offline && !this.summary?.cycles.length) this.error = (e as Error).message;
    } finally {
      if (!ctl.signal.aborted) this.calculating = false;
    }
  }

  /** The viewed cycle changed: only its report is read again. */
  async view(path: string): Promise<void> {
    if (path === this.reportFor && this.report?.cycle.path === path) return;
    this.reportFor = path;
    if (this.local || !this.summary) return this.fallback();
    const ctl = this.ctl ?? new AbortController();
    try {
      const rep = await readCycleReport(this.src.vaultID, path, this.src.project, ctl.signal);
      if (this.reportFor === path) this.report = rep;
    } catch {
      if (this.reportFor === path) this.report = this.localReportOf(path);
    }
  }

  /** Relatórios is on screen: its counts (`project.status`) join the reads. */
  async wantCounts(): Promise<void> {
    if (this.wantStatus && this.status) return;
    this.wantStatus = true;
    try {
      this.status = await readProjectStatus(this.src.vaultID, this.src.project, this.ctl?.signal);
    } catch {
      /* the counts chart stays hidden */
    }
  }

  /** Optimistic paint of a cycle's state (`S`, `X`) until the next read. */
  setState(path: string, status: SummaryRow['status']): void {
    const s = this.summary;
    if (!s) return;
    this.summary = { ...s, cycles: s.cycles.map((c) => (c.path === path ? { ...c, status } : c)) };
  }

  /** The index or the notes changed: re-read, at most once per 2 s, never while hidden. */
  refresh(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this.dirty = true;
      return;
    }
    if (this.timer) return;
    const wait = Math.max(0, this.last + REFRESH_MS - Date.now());
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.load();
    }, wait);
  }

  private known(): (SummaryRow | CycleNote)[] {
    return this.summary?.cycles.length ? this.summary.cycles : [...this.src.cycles];
  }

  private localReportOf(path: string): Report | null {
    const cs = this.known();
    const c = cs.find((x) => x.path === path);
    return c ? localReport(c, this.src.rows, cs.map((x) => x.path), this.src.today) : null;
  }

  /** The same numbers from this device's index. */
  private fallback(): void {
    const cs = this.known();
    this.summary = localSummary(this.src.project, this.src.rows, cs);
    this.local = true;
    this.report = this.reportFor ? this.localReportOf(this.reportFor) : null;
  }
}
