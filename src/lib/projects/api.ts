// Project management over the ops executor (docs/SPEC-PROJECTS.md §3):
// typed wrappers for the multi-note reads (`project.list`,
// `project.status`, `roadmap.read`, `issue.list`), the single-note
// `sprint.status`, and the writes (`issue.set`, `issue.create`,
// `milestone.create`, `epic.create`, `sprint.*`, `project.create`).
// Shapes follow lumi-spec `ops/vectors/projects.json` and `multi.json`.
//
// Lazy-only: imported by the project sheet chunk, never by the shell.

import { ops } from '../api.ts';
import type { OpCallWire, OpResultWire } from '../ops-wire.ts';
import t from '../i18n/catalog/projects.ts';
import { serverText } from '../dates/server-text.ts';

export interface ProjectSummary {
  path: string;
  key?: string;
  title?: string;
  status?: string;
  cadence?: string;
}

export interface Progress {
  issues: number;
  done: number;
  est: number;
  done_est: number;
  percent: number;
}

export type ComputedState = 'aberto' | 'concluído' | 'atrasado';

export interface MilestoneView extends Progress {
  path: string;
  title: string;
  status?: string;
  due?: string;
  goal?: string;
  state: ComputedState | string;
  tasks: number;
  tasks_done: number;
}

export interface EpicView extends Progress {
  path: string;
  title: string;
  status?: string;
  milestone?: string;
  owner?: string;
  color?: string;
  start?: string;
  target?: string;
  state: ComputedState | string;
}

export interface Issue {
  path: string;
  key?: string;
  title: string;
  status?: string;
  done: boolean;
  est: number;
  assignee?: string;
  due?: string;
  start?: string;
  target?: string;
  priority?: string;
  labels?: string[];
  epic?: string;
  milestone?: string;
  board?: string;
  lane?: string;
  sprint?: string;
}

export interface SprintRow {
  path: string;
  name?: string;
  status?: string;
  start?: string;
  end?: string;
  goal?: string;
  current?: boolean;
  total_est: number;
  done_est: number;
}

export interface SprintHealth {
  sprint: string;
  days: number;
  elapsed: number;
  days_left: number;
  total_est: number;
  done_est: number;
  expected_est: number;
  scope_added: number;
  state: 'on_track' | 'at_risk' | 'behind' | string;
}

export interface ProjectStatus {
  project: string;
  key?: string;
  title?: string;
  status?: string;
  backlog_cards?: number;
  current?: string;
  sprints: SprintRow[];
  overdue: { note: string; card: unknown }[];
  milestones: MilestoneView[];
  epics: EpicView[];
  issues: { total: number; open: number; closed: number };
  recent_issues: Issue[];
  velocity: { sprints: { path: string; name: string; done_est: number }[]; average: number };
  health?: SprintHealth;
}

export interface Roadmap {
  project: string;
  today: string;
  key?: string;
  title?: string;
  start?: string;
  target?: string;
  from?: string;
  to?: string;
  sprints: SprintRow[];
  milestones: MilestoneView[];
  epics: EpicView[];
}

export interface SprintLaneStat {
  title: string;
  cards: number;
  est: number;
  complete: boolean;
}

/** `sprint.status` (single note; SPEC-OPS §7.5). */
export interface SprintStatus {
  lanes: SprintLaneStat[];
  total_est: number;
  done_est: number;
  overdue: unknown[];
  days_left?: number;
  start?: string;
  end?: string;
  goal?: string;
  status?: string;
  /** One point per day of [start, end] (absent without valid dates). */
  burndown?: { date: string; remaining: number }[];
}

export interface IssueFilter {
  open?: boolean;
  sprint?: string;
  assignee?: string;
  epic?: string;
  milestone?: string;
  label?: string;
}

/** A failed op, with the executor's pt-BR message. */
export class ProjectOpError extends Error {
  readonly code: string;
  constructor(code: string, message_pt: string) {
    super(serverText(message_pt, t.lib.opFailed));
    this.code = code;
  }
}

function unwrap<T>(r: OpResultWire | undefined): T {
  if (!r) throw new ProjectOpError('internal', t.lib.emptyResponse);
  if (!r.ok) throw new ProjectOpError(r.error?.code ?? 'internal', r.error?.message_pt ?? t.lib.internal);
  return r.result as T;
}

/** Runs one op and returns its result (throws ProjectOpError). */
export async function runOne<T>(vaultID: string, call: OpCallWire, o: { signal?: AbortSignal; linkStyle?: 'markdown' | 'wiki'; onChangeset?: Wrote } = {}): Promise<T> {
  const { onChangeset, ...wire } = o;
  const res = await ops(vaultID, [call], wire);
  const out = unwrap<T>(res.results[0]);
  onChangeset?.(res.changeset_id);
  return out;
}

/** Told the changeset of a successful write (the project view's `u`). */
export type Wrote = (changesetID: string | undefined) => void;

/** Project folder of a project.md path (`a/b/project.md` → `a/b`). */
export function projectDir(p: string): string {
  return p.replace(/\/?project\.md$/, '');
}

export async function listProjects(vaultID: string, signal?: AbortSignal): Promise<ProjectSummary[]> {
  const r = await runOne<{ projects: ProjectSummary[] }>(vaultID, { op: 'project.list', args: {} }, { signal });
  return r?.projects ?? [];
}

export function projectStatus(vaultID: string, project: string, velocity = 6, signal?: AbortSignal): Promise<ProjectStatus> {
  return runOne<ProjectStatus>(vaultID, { op: 'project.status', args: { project: projectDir(project), velocity } }, { signal });
}

export function roadmap(vaultID: string, project: string, signal?: AbortSignal): Promise<Roadmap> {
  return runOne<Roadmap>(vaultID, { op: 'roadmap.read', args: { project: projectDir(project) } }, { signal });
}

export async function listIssues(vaultID: string, project: string, f: IssueFilter = {}, signal?: AbortSignal): Promise<Issue[]> {
  const r = await runOne<{ issues: Issue[] }>(vaultID, { op: 'issue.list', args: { project: projectDir(project), ...f } }, { signal });
  return r?.issues ?? [];
}

/** `sprint.status` of the sprint note with this id. */
export function sprintStatus(vaultID: string, noteID: string, signal?: AbortSignal): Promise<SprintStatus> {
  return runOne<SprintStatus>(vaultID, { op: 'sprint.status', note: noteID }, { signal });
}

export type IssueField = 'title' | 'status' | 'assignee' | 'est' | 'due' | 'start' | 'target' | 'priority' | 'labels' | 'tags' | 'epic' | 'milestone' | 'sprint';

export function setIssue(vaultID: string, issue: string, field: IssueField, value: unknown, linkStyle?: 'markdown' | 'wiki', onChangeset?: Wrote): Promise<unknown> {
  return runOne(vaultID, { op: 'issue.set', args: { issue, field, value } }, { linkStyle, onChangeset });
}

export interface IssueCreateArgs {
  project: string;
  title: string;
  status?: string;
  assignee?: string;
  est?: number;
  due?: string;
  priority?: string;
  labels?: string[] | string;
  epic?: string;
  milestone?: string;
  sprint?: string;
  lane?: string;
  body?: string;
  card?: boolean;
  template?: string;
}

export function createIssue(vaultID: string, a: IssueCreateArgs, linkStyle?: 'markdown' | 'wiki'): Promise<{ path: string; key: string; board?: string }> {
  return runOne(vaultID, { op: 'issue.create', args: { ...a, project: projectDir(a.project) } }, { linkStyle });
}

export function createMilestone(vaultID: string, a: { project: string; name: string; due?: string; goal?: string; description?: string }): Promise<{ path: string }> {
  return runOne(vaultID, { op: 'milestone.create', args: { ...a, project: projectDir(a.project) } });
}

export function createEpic(vaultID: string, a: { project: string; name: string; milestone?: string; owner?: string; color?: string; start?: string; target?: string; description?: string }, linkStyle?: 'markdown' | 'wiki'): Promise<{ path: string }> {
  return runOne(vaultID, { op: 'epic.create', args: { ...a, project: projectDir(a.project) } }, { linkStyle });
}

export function createSprint(vaultID: string, a: { project: string; start?: string; end?: string; name?: string; goal?: string; capacity?: number }): Promise<{ path: string; name: string; start: string; end: string }> {
  return runOne(vaultID, { op: 'sprint.create', args: { ...a, project: projectDir(a.project) } });
}

export function createProject(vaultID: string, a: { path: string; key: string; name?: string; owner?: string; cadence?: string; workflow?: string[] }): Promise<{ project: string; backlog: string }> {
  return runOne(vaultID, { op: 'project.create', args: a });
}

export function planSprint(vaultID: string, a: { sprint: string; cards: unknown[]; backlog?: string; lane?: string }, onChangeset?: Wrote): Promise<{ cards: unknown[] }> {
  return runOne(vaultID, { op: 'sprint.plan', args: a }, { onChangeset });
}

export function closeSprint(vaultID: string, a: { sprint: string; carry?: 'backlog' | 'next'; next?: string; backlog?: string }, onChangeset?: Wrote): Promise<{ carried: number; to: string; already_closed?: boolean }> {
  return runOne(vaultID, { op: 'sprint.close', args: a }, { onChangeset });
}

/** Sets one frontmatter key on a note (`note.meta.set`): roadmap drags of
 *  milestone `due` and epic `start`/`target`. */
export function setNoteMeta(vaultID: string, noteID: string, set: Record<string, unknown>, onChangeset?: Wrote): Promise<unknown> {
  return runOne(vaultID, { op: 'note.meta.set', note: noteID, args: { set } }, { onChangeset });
}

// ---- views (fork C1) ---------------------------------------------------------

/** `board.read` of a board note. */
export function readBoard(vaultID: string, noteID: string, signal?: AbortSignal): Promise<import('./plan.ts').BoardRead> {
  return runOne(vaultID, { op: 'board.read', note: noteID }, { signal });
}

/** `note.create {path, text}` (ceremony notes and default templates). */
export function createNoteAt(vaultID: string, path: string, text: string): Promise<unknown> {
  return runOne(vaultID, { op: 'note.create', args: { path, text } });
}
