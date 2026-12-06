// The filter grammar over loaded rows (SPEC-PROJECTS-V2 §6.1): the same
// terms, negation, OR lists and defaults as go/ops `issue.list`, matched
// against the rows the executor returned, so a keystroke repaints without
// a round trip (budget: ≤ 50 ms at 5 000 issues).

import { categoryOpen, parseQuery, type IssueRegistry, type Query } from '../ops/projects2-parse.ts';
import { foldStatus } from '../ops/status.ts';
import type { CycleNote, ProjectNote, ReleaseNote, Row } from './types.ts';

const fold = foldStatus;

export interface MatchCtx {
  me: string;
  today: string;
  reg: IssueRegistry;
  /** Row path → row (the `parent:` term reads the parent's key). */
  byPath: ReadonlyMap<string, Row>;
  projects: ReadonlyMap<string, ProjectNote>;
  cycles: ReadonlyMap<string, CycleNote>;
  releases: ReadonlyMap<string, ReleaseNote>;
  /** Cycle paths `cycle:current` / `cycle:next` mean. */
  current: string;
  next: string;
}

const stem = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/, '');

function nameIs(path: string, title: string | undefined, name: string): boolean {
  const f = fold(name);
  return fold(stem(path)) === f || (title !== undefined && fold(title) === f);
}

/** The first active cycle, else the one holding today; the next planned after it. */
export function currentCycles(cycles: Iterable<CycleNote>, today: string): { current: string; next: string } {
  const cs = [...cycles].sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '') || a.path.localeCompare(b.path));
  let current = cs.find((c) => fold(c.status) === 'active')?.path ?? '';
  if (!current) current = cs.find((c) => fold(c.status) !== 'closed' && c.start && c.end && c.start <= today && today <= c.end)?.path ?? '';
  const after = cs.find((c) => c.path === current)?.end ?? today;
  const next = cs.find((c) => c.path !== current && fold(c.status) !== 'closed' && (c.start ?? '') > after)?.path ?? '';
  return { current, next };
}

function addDays(date: string, n: number): string {
  const t = Date.parse(date + 'T00:00:00Z');
  return Number.isNaN(t) ? '' : new Date(t + n * 86_400_000).toISOString().slice(0, 10);
}

function value(c: MatchCtx, r: Row, field: string, v: string): boolean {
  const fv = fold(v);
  const cat = r.category;
  switch (field) {
    case 'type': {
      const t = c.reg.type(v);
      if (t) return t.id === r.type || fold(r.type) === fold(t.id) || fold(r.type) === fold(t.name);
      return fold(r.type) === fv;
    }
    case 'status': {
      if (fv === 'all') return true;
      if (fv === 'open') return categoryOpen(cat);
      if (fv === 'backlog' || fv === 'todo' || fv === 'active' || fv === 'done' || fv === 'canceled') return cat === fv;
      const s = c.reg.status(v);
      if (s) return r.status === s.id || fold(r.status) === fold(s.name) || fold(r.status) === s.id;
      return fold(r.status) === fv;
    }
    case 'project':
      if (fv === 'none') return r.projects.length === 0;
      return r.projects.some((p) => nameIs(p, c.projects.get(p)?.title, v));
    case 'assignee':
      if (fv === 'none') return !r.assignee;
      if (fv === 'me') return c.me !== '' && r.assignee === c.me;
      return r.assignee === v || fold(r.assignee ?? '') === fv;
    case 'cycle':
      if (!r.cycle) return fv === 'none';
      if (fv === 'none') return false;
      if (fv === 'current') return c.current !== '' && r.cycle === c.current;
      if (fv === 'next') return c.next !== '' && r.cycle === c.next;
      return nameIs(r.cycle, c.cycles.get(r.cycle)?.title, v);
    case 'release':
      if (!r.release) return fv === 'none';
      if (fv === 'none') return false;
      return nameIs(r.release, c.releases.get(r.release)?.title, v);
    case 'parent': {
      const p = r.parent && !r.broken_parent ? c.byPath.get(r.parent) : undefined;
      if (fv === 'none') return !p;
      return !!p && (p.key === v || fold(p.key) === fv);
    }
    case 'label':
      return (r.labels ?? []).some((l) => fold(l) === fv);
    case 'priority':
      return fold(r.priority ?? '') === fv;
    case 'due':
      if (fv === 'none') return !r.due;
      if (fv === 'overdue') return !!r.due && r.due < c.today && categoryOpen(cat);
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return r.due === v;
      if (/^\d+d$/.test(fv)) {
        const n = Number(fv.slice(0, -1));
        return n <= 3650 && !!r.due && r.due >= c.today && r.due <= addDays(c.today, n);
      }
      return false;
  }
  return false;
}

/** One row against a parsed query (the default `status:open` included). */
export function matchRow(c: MatchCtx, r: Row, q: Query): boolean {
  if (!q.terms.some((t) => t.field === 'status') && !categoryOpen(r.category)) return false;
  for (const t of q.terms) {
    const m = t.values.some((v) => value(c, r, t.field, v));
    if (m === !!t.negate) return false;
  }
  if (q.text?.length) {
    const hay = fold(r.key + ' ' + r.title);
    for (const w of q.text) if (!hay.includes(fold(w))) return false;
  }
  return true;
}

/** Rows (in their order) that match a filter text. */
export function filterRows(c: MatchCtx, rows: readonly Row[], text: string): Row[] {
  const q = parseQuery(text);
  return rows.filter((r) => matchRow(c, r, q));
}
