// The issue properties header (projects v2 §2): which fields, how they
// show and how an edit parses into an `issue.set` value. Pure.

import type { IssueField } from './api.ts';

export type FieldKind = 'text' | 'status' | 'person' | 'number' | 'date' | 'priority' | 'list' | 'link';

export interface IssueFieldDef {
  id: IssueField | 'lane';
  label: string;
  kind: FieldKind;
  /** Shown from the card (issue.list), not editable here. */
  readonly?: boolean;
  placeholder?: string;
}

export const ISSUE_FIELDS: IssueFieldDef[] = [
  { id: 'status', label: 'Status', kind: 'status' },
  { id: 'assignee', label: 'Responsável', kind: 'person', placeholder: 'ana' },
  { id: 'est', label: 'Estimativa', kind: 'number', placeholder: '3' },
  { id: 'priority', label: 'Prioridade', kind: 'priority' },
  { id: 'due', label: 'Prazo', kind: 'date' },
  { id: 'start', label: 'Início', kind: 'date' },
  { id: 'target', label: 'Alvo', kind: 'date' },
  { id: 'labels', label: 'Rótulos', kind: 'list', placeholder: 'ui, sync' },
  { id: 'epic', label: 'Épico', kind: 'link', placeholder: 'nome do épico' },
  { id: 'milestone', label: 'Marco', kind: 'link', placeholder: 'nome do marco' },
  { id: 'sprint', label: 'Sprint', kind: 'text', placeholder: 'S2 (vazio = backlog)' },
  { id: 'lane', label: 'Coluna', kind: 'text', readonly: true },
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
      return Number.isFinite(n) && n >= 0 && n <= 1000 ? { value: n } : { error: 'Estimativa: um número de 0 a 1000.' };
    }
    case 'date':
      return /^\d{4}-\d{2}-\d{2}$/.test(s) ? { value: s } : { error: 'Data: AAAA-MM-DD.' };
    case 'priority':
      return /^p[123]$/.test(s) ? { value: s } : { error: 'Prioridade: p1, p2 ou p3.' };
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
