// The Issues table (SPEC-PROJECTS §4.5) as pure functions: columns,
// sorting, filtering, grouping and the value an inline edit sends to
// `issue.set`. The view (components/projects/IssuesView.svelte) draws.

import type { Issue, IssueField } from './api.ts';
import tp from '../i18n/catalog/projects.ts';

export type IssueCol = 'key' | 'title' | 'status' | 'assignee' | 'est' | 'sprint' | 'epic' | 'milestone' | 'due' | 'priority' | 'labels';

export const ISSUE_COLUMNS: { id: IssueCol; label: string; field?: IssueField }[] = [
  { id: 'key', get label() { return tp.cols.key; } },
  { id: 'title', get label() { return tp.fields.title; }, field: 'title' },
  { id: 'status', get label() { return tp.fields.status; }, field: 'status' },
  { id: 'assignee', get label() { return tp.fields.assignee; }, field: 'assignee' },
  { id: 'est', get label() { return tp.cols.est; }, field: 'est' },
  { id: 'sprint', get label() { return tp.fields.sprint; }, field: 'sprint' },
  { id: 'epic', get label() { return tp.fields.epic; }, field: 'epic' },
  { id: 'milestone', get label() { return tp.fields.milestone; }, field: 'milestone' },
  { id: 'due', get label() { return tp.fields.due; }, field: 'due' },
];

export type GroupBy = 'none' | 'status' | 'sprint' | 'epic' | 'milestone' | 'assignee';

export const GROUPS: { id: GroupBy; label: string }[] = [
  { id: 'none', get label() { return tp.group.none; } },
  { id: 'status', get label() { return tp.fields.status; } },
  { id: 'sprint', get label() { return tp.fields.sprint; } },
  { id: 'epic', get label() { return tp.fields.epic; } },
  { id: 'milestone', get label() { return tp.fields.milestone; } },
  { id: 'assignee', get label() { return tp.fields.assignee; } },
];

export interface IssueQuery {
  state: 'open' | 'closed' | 'all';
  assignee?: string;
  epic?: string;
  milestone?: string;
  label?: string;
  text?: string;
}

/** A book path's display name (`a/b/APP-3 Perfil.md` → `APP-3 Perfil`). */
export function nameOf(p: string | undefined | null): string {
  if (!p) return '';
  return (p.split('/').pop() ?? p).replace(/\.(md|canvas)$/, '');
}

/** Number part of a KEY-n (for natural order); Infinity without a key. */
function keyNum(k: string | undefined): number {
  const m = /-(\d+)$/.exec(k ?? '');
  return m ? Number(m[1]) : Infinity;
}

/** The display text of a cell. */
export function cellText(i: Issue, c: IssueCol): string {
  switch (c) {
    case 'key':
      return i.key ?? '';
    case 'title':
      return i.title ?? '';
    case 'status':
      return i.status ?? i.lane ?? '';
    case 'assignee':
      return i.assignee ? '@' + i.assignee : '';
    case 'est':
      return i.est != null ? String(i.est) : '';
    case 'sprint':
      return i.sprint ? nameOf(i.sprint) : i.board ? tp.group.backlog : '';
    case 'epic':
      return nameOf(i.epic);
    case 'milestone':
      return nameOf(i.milestone);
    case 'due':
      return i.due ?? '';
    case 'priority':
      return i.priority ?? '';
    case 'labels':
      return (i.labels ?? []).join(', ');
  }
}

function cmp(a: Issue, b: Issue, c: IssueCol): number {
  if (c === 'key') return keyNum(a.key) - keyNum(b.key) || (a.key ?? '').localeCompare(b.key ?? '');
  if (c === 'est') return (a.est ?? 0) - (b.est ?? 0);
  const x = cellText(a, c);
  const y = cellText(b, c);
  // Empty values sort last whatever the direction.
  if (!x !== !y) return !x ? 1 : -1;
  return x.localeCompare(y, 'pt-BR', { numeric: true, sensitivity: 'base' });
}

/** Stable sort by a column (empty cells last), ties by key. */
export function sortIssues(list: readonly Issue[], col: IssueCol, dir: 1 | -1): Issue[] {
  return list
    .map((i, n) => ({ i, n }))
    .sort((p, q) => {
      const x = cellText(p.i, col);
      const y = cellText(q.i, col);
      if (col !== 'est' && col !== 'key' && !x !== !y) return !x ? 1 : -1;
      return dir * cmp(p.i, q.i, col) || keyNum(p.i.key) - keyNum(q.i.key) || p.n - q.n;
    })
    .map((p) => p.i);
}

/** The next sort of `s` (cycles the columns, ascending). */
export function nextSort(col: IssueCol): IssueCol {
  const ids = ISSUE_COLUMNS.map((c) => c.id);
  return ids[(ids.indexOf(col) + 1) % ids.length];
}

export function filterIssues(list: readonly Issue[], q: IssueQuery): Issue[] {
  const t = (q.text ?? '').trim().toLowerCase();
  return list.filter((i) => {
    if (q.state === 'open' && i.done) return false;
    if (q.state === 'closed' && !i.done) return false;
    if (q.assignee && i.assignee !== q.assignee) return false;
    if (q.epic && i.epic !== q.epic) return false;
    if (q.milestone && i.milestone !== q.milestone) return false;
    if (q.label && !(i.labels ?? []).includes(q.label)) return false;
    if (t && !`${i.key ?? ''} ${i.title} ${i.status ?? ''} ${i.assignee ?? ''} ${(i.labels ?? []).join(' ')}`.toLowerCase().includes(t)) return false;
    return true;
  });
}

export interface IssueGroup {
  key: string;
  label: string;
  issues: Issue[];
  est: number;
  done: number;
}

/** Groups in first-seen order of the (sorted) list; the empty group last. */
export function groupIssues(list: readonly Issue[], by: GroupBy): IssueGroup[] {
  if (by === 'none') return [{ key: '', label: '', issues: [...list], est: sum(list), done: list.filter((i) => i.done).length }];
  const m = new Map<string, Issue[]>();
  for (const i of list) {
    const k = groupKey(i, by);
    const arr = m.get(k);
    if (arr) arr.push(i);
    else m.set(k, [i]);
  }
  const keys = [...m.keys()].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : 0));
  return keys.map((k) => {
    const is = m.get(k)!;
    return { key: k, label: groupLabel(k, by), issues: is, est: sum(is), done: is.filter((i) => i.done).length };
  });
}

function sum(l: readonly Issue[]): number {
  return Math.round(l.reduce((s, i) => s + (i.est ?? 0), 0) * 100) / 100;
}

function groupKey(i: Issue, by: GroupBy): string {
  switch (by) {
    case 'status':
      return i.status ?? i.lane ?? '';
    case 'sprint':
      return i.sprint ?? (i.board ? '\u0000backlog' : '');
    case 'epic':
      return i.epic ?? '';
    case 'milestone':
      return i.milestone ?? '';
    case 'assignee':
      return i.assignee ?? '';
  }
  return '';
}

function groupLabel(k: string, by: GroupBy): string {
  if (k === '') return by === 'assignee' ? tp.group.noAssignee : by === 'epic' ? tp.group.noEpic : by === 'milestone' ? tp.group.noMilestone : by === 'sprint' ? tp.group.noBoard : tp.group.noStatus;
  if (k === '\u0000backlog') return tp.group.backlog;
  if (by === 'assignee') return '@' + k;
  if (by === 'status') return k;
  return nameOf(k);
}

/** Distinct values for the filter selects. */
export function facets(list: readonly Issue[]): { assignees: string[]; labels: string[]; statuses: string[] } {
  const a = new Set<string>();
  const l = new Set<string>();
  const s = new Set<string>();
  for (const i of list) {
    if (i.assignee) a.add(i.assignee);
    for (const x of i.labels ?? []) l.add(x);
    if (i.status) s.add(i.status);
    if (i.lane) s.add(i.lane);
  }
  const srt = (x: Set<string>) => [...x].sort((p, q) => p.localeCompare(q, 'pt-BR'));
  return { assignees: srt(a), labels: srt(l), statuses: srt(s) };
}

/** Common lane names offered beside the board's own. */
export const COMMON_STATUSES = ['A fazer', 'Fazendo', 'Revisão', 'Feito'];

/**
 * The `issue.set` value of an edited cell, or an error (pt-BR). Text
 * fields: trimmed, empty = null (unset). est: a non-negative number.
 * due: YYYY-MM-DD. labels: comma list. assignee: without `@`.
 */
export function editValue(field: IssueField, raw: string | null): { ok: true; value: unknown } | { ok: false; error: string } {
  if (raw === null) return { ok: true, value: null };
  const v = raw.trim();
  if (v === '') return { ok: true, value: field === 'title' ? '' : null };
  switch (field) {
    case 'title':
      return { ok: true, value: v };
    case 'est': {
      const n = Number(v.replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) return { ok: false, error: tp.fieldErr.estNumber };
      return { ok: true, value: n };
    }
    case 'due':
    case 'start':
    case 'target':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { ok: false, error: tp.misc.dateFormat };
      return { ok: true, value: v };
    case 'labels':
    case 'tags':
      return { ok: true, value: v.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean) };
    case 'assignee':
      return { ok: true, value: v.replace(/^@/, '') };
    default:
      return { ok: true, value: v };
  }
}

/** Optimistic local copy of an issue after an edit. */
export function patchIssue(i: Issue, field: IssueField, value: unknown): Issue {
  const n: Issue = { ...i };
  const r = n as unknown as Record<string, unknown>;
  if (field === 'sprint') {
    if (value) n.sprint = String(value);
    else delete n.sprint;
    return n;
  }
  if (value === null || value === undefined) delete r[field];
  else r[field] = value;
  if (field === 'status' && typeof value === 'string') n.lane = value;
  return n;
}
