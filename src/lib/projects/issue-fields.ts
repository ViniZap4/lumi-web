// The issue properties header (projects v2 §2): which fields, how they
// show and how an edit parses into an `issue.set` value. Pure.

import type { IssueField } from './api.ts';
import tp from '../i18n/catalog/projects.ts';

export type FieldKind = 'text' | 'status' | 'person' | 'number' | 'date' | 'priority' | 'list' | 'link';

export interface IssueFieldDef {
  id: IssueField | 'lane';
  label: string;
  kind: FieldKind;
  /** Shown from the card (issue.list), not editable here. */
  readonly?: boolean;
  placeholder?: string;
}

/** Labels and placeholders are getters: they read the active locale. */
export const ISSUE_FIELDS: IssueFieldDef[] = [
  { id: 'status', get label() { return tp.fields.status; }, kind: 'status' },
  { id: 'assignee', get label() { return tp.fields.assignee; }, kind: 'person', get placeholder() { return tp.fieldPh.assignee; } },
  { id: 'est', get label() { return tp.fields.est; }, kind: 'number', placeholder: '3' },
  { id: 'priority', get label() { return tp.fields.priority; }, kind: 'priority' },
  { id: 'due', get label() { return tp.fields.due; }, kind: 'date' },
  { id: 'start', get label() { return tp.fields.start; }, kind: 'date' },
  { id: 'target', get label() { return tp.fields.target; }, kind: 'date' },
  { id: 'labels', get label() { return tp.fields.labels; }, kind: 'list', get placeholder() { return tp.fieldPh.labels; } },
  { id: 'epic', get label() { return tp.fields.epic; }, kind: 'link', get placeholder() { return tp.fieldPh.epic; } },
  { id: 'milestone', get label() { return tp.fields.milestone; }, kind: 'link', get placeholder() { return tp.fieldPh.milestone; } },
  { id: 'sprint', get label() { return tp.fields.sprint; }, kind: 'text', get placeholder() { return tp.fieldPh.sprint; } },
  { id: 'lane', get label() { return tp.fields.lane; }, kind: 'text', readonly: true },
];

/** A frontmatter value as the header shows it (and as the editor starts). */
export function fieldText(f: IssueFieldDef, v: unknown): string {
  if (v == null || v === '') return '';
  if (Array.isArray(v)) return v.map((x) => String(x)).join(', ');
  if (f.kind === 'date' && typeof v === 'string') return v.slice(0, 10);
  return String(v);
}

/** The `issue.set` value of an edit ('' = unset). */
export function parseFieldInput(f: IssueFieldDef, raw: string): { value: unknown } | { error: string } {
  const s = raw.trim();
  if (!s) return { value: null };
  switch (f.kind) {
    case 'number': {
      const n = Number(s.replace(',', '.'));
      return Number.isFinite(n) && n >= 0 && n <= 1000 ? { value: n } : { error: tp.fieldErr.est };
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { value: s } : { error: tp.fieldErr.date };
    case 'priority':
      return /^p[123]$/.test(s) ? { value: s } : { error: tp.fieldErr.priority };
    case 'list':
      return { value: s.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean) };
    case 'person':
      return { value: s.replace(/^@/, '') };
    default:
      return { value: s };
  }
}

/** `APP-7` of `…/notas/APP-7 Busca por tags.md`. */
export function issueKeyOf(path: string): string | null {
  const m = /(?:^|\/)([A-Z][A-Z0-9]{1,9}-\d+)(?:\s[^/]*)?\.md$/.exec(path);
  return m ? m[1] : null;
}

/** The project.md enclosing a note (deepest), from the book's paths. */
export function projectOfIssue(path: string, list: readonly { path: string }[]): string | null {
  const parts = path.split('/');
  for (let i = parts.length - 1; i > 0; i--) {
    const p = [...parts.slice(0, i), 'project.md'].join('/');
    if (list.some((n) => n.path === p)) return p;
  }
  return list.some((n) => n.path === 'project.md') ? 'project.md' : null;
}

/** A board of a project: `<P>/backlog.md` or `<P>/sprints/<x>.md` with
 *  `<P>/project.md` in the book. */
export function projectOfBoard(path: string, list: readonly { path: string }[]): { project: string; kind: 'backlog' | 'sprint' } | null {
  let m = /^(?:(.*)\/)?backlog\.md$/.exec(path);
  if (m) {
    const p = (m[1] ? m[1] + '/' : '') + 'project.md';
    return list.some((n) => n.path === p) ? { project: p, kind: 'backlog' } : null;
  }
  m = /^(?:(.*)\/)?sprints\/[^/]+\.md$/.exec(path);
  if (m) {
    const p = (m[1] ? m[1] + '/' : '') + 'project.md';
    return list.some((n) => n.path === p) ? { project: p, kind: 'sprint' } : null;
  }
  return null;
}
