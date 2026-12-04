// The project sheet's state (SPEC-PROJECTS §4): the book's projects,
// the chosen one, and its `project.status` (the Projeto home, the sprint
// card and the velocity of Relatórios all read it). Views load their own
// extra reads (roadmap.read, issue.list, sprint.status) through api.ts.
//
// Lazy chunk only.

import { notes } from '../notes.svelte.ts';
import { listProjects, projectStatus, ProjectOpError, type ProjectStatus, type ProjectSummary } from './api.ts';
import t from '../i18n/catalog/projects.ts';

const LAST_KEY = 'lumi.v2.project.last';

function readLast(vaultID: string): string | null {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') as Record<string, string>;
    return all[vaultID] ?? null;
  } catch {
    return null;
  }
}

function writeLast(vaultID: string, path: string): void {
  try {
    const all = JSON.parse(localStorage.getItem(LAST_KEY) ?? '{}') as Record<string, string>;
    all[vaultID] = path;
    localStorage.setItem(LAST_KEY, JSON.stringify(all));
  } catch {
    /* private mode */
  }
}

/** The project.md that holds `notePath` (deepest folder first). */
export function projectOfNote(projects: readonly ProjectSummary[], notePath: string | null | undefined): string | null {
  if (!notePath) return null;
  let best: string | null = null;
  for (const p of projects) {
    const dir = p.path.replace(/\/?project\.md$/, '');
    if ((dir === '' || notePath.startsWith(dir + '/')) && (!best || dir.length > best.replace(/\/?project\.md$/, '').length)) best = p.path;
  }
  return best;
}

/** Note id of a book path (the executor speaks paths, the app ids). */
export function noteIDOf(path: string | null | undefined): string | null {
  if (!path) return null;
  return notes.list.find((n) => n.path === path)?.id ?? null;
}

/** `.` on a project tab: the tab's own verb again, at its cursor. */
export interface ProjectRepeat {
  tab: string;
  /** false: the tab that recorded it is gone (nothing repeated). */
  run: () => boolean | void | Promise<boolean | void>;
}

export class ProjectStore {
  readonly vaultID: string;
  projects = $state.raw<ProjectSummary[]>([]);
  /** The chosen project's project.md. */
  path = $state<string | null>(null);
  status = $state.raw<ProjectStatus | null>(null);
  loading = $state(false);
  error = $state<string | null>(null);
  /** Bumped after every write, so views reload their own reads. */
  rev = $state(0);
  /** A quick action asked the next view to open in a mode: the backlog
   *  in plan mode ("Planejar sprint"), the sprint with its close dialog
   *  ("Fechar sprint"). The view clears it once it has acted. */
  intent = $state<'plan' | 'close' | null>(null);
  private ctl: AbortController | null = null;
  /** The project view's journal (`u` / `.`, ProjectActions.record): set
   *  by the view; tabs report their writes through `wrote`. */
  onWrite: ((changeset: string | undefined, repeat: ProjectRepeat | null) => void) | null = null;

  constructor(vaultID: string) {
    this.vaultID = vaultID;
  }

  /** A tab wrote (one changeset): `u` can revert it; `repeat` is what `.`
   *  runs on that tab's cursor row (null: `.` has nothing). */
  wrote(changeset: string | undefined, repeat: ProjectRepeat | null = null): void {
    this.onWrite?.(changeset, repeat);
  }

  /** Loads the project list and picks `want`, else the project of the
   *  open note, else the last used, else the first. */
  async init(want: string | null): Promise<void> {
    this.loading = true;
    this.error = null;
    try {
      this.projects = await listProjects(this.vaultID);
      const has = (p: string | null) => !!p && this.projects.some((x) => x.path === p);
      const pick = [want, projectOfNote(this.projects, notes.selected?.path), readLast(this.vaultID)].find(has) ?? this.projects[0]?.path ?? null;
      await this.select(pick);
    } catch (e) {
      this.error = e instanceof ProjectOpError ? e.message : t.lib.readProjects;
    } finally {
      this.loading = false;
    }
  }

  async select(path: string | null): Promise<void> {
    this.path = path;
    if (path) writeLast(this.vaultID, path);
    this.status = null;
    await this.reload();
  }

  /** Re-reads project.status (after a write or a feed change). */
  async reload(): Promise<void> {
    const p = this.path;
    if (!p) return;
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    try {
      const st = await projectStatus(this.vaultID, p, 6, ctl.signal);
      if (ctl.signal.aborted || this.path !== p) return;
      this.status = st;
      this.error = null;
    } catch (e) {
      if (ctl.signal.aborted) return;
      this.error = e instanceof ProjectOpError ? e.message : t.lib.readProject;
    }
  }

  /** After a write: reload the status and tell views to re-read. */
  async changed(): Promise<void> {
    this.rev++;
    await this.reload();
  }

  /** The chosen project's summary. */
  get current(): ProjectSummary | null {
    return this.projects.find((p) => p.path === this.path) ?? null;
  }

  /** The chosen project's folder ('' at the book root). */
  get dir(): string {
    return (this.path ?? '').replace(/\/?project\.md$/, '');
  }

  destroy(): void {
    this.ctl?.abort();
  }
}
