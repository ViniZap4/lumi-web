// Pure view models over loaded rows (SPEC-PROJECTS-V2 §6): order, groups,
// board columns, the parent tree with ghosts and rollups, and the optimistic
// rank of a move. Nothing here touches the DOM or the network.

import { rankBetween, rankCompare, validRank } from '../ops/rank.ts';
import { categoryClosed, categoryOpen, type IssueRegistry } from '../ops/projects2-parse.ts';
import { foldStatus } from '@lumi/lfm/status';
import type { GroupBy, ProjectNote, Row } from './types.ts';

/** Rows in the global order (rank, then key, then path). */
export function sortRows(rows: readonly Row[]): Row[] {
  return [...rows].sort((a, b) => rankCompare(a, b));
}

export interface Group {
  id: string;
  label: string;
  rows: Row[];
  /** Registry status id (grouping by status). */
  status?: string;
}

const stem = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/, '');

/** Rows grouped for the Lista (`s g` cycles `by`); empty groups are dropped. */
export function groupRows(rows: readonly Row[], by: GroupBy, reg: IssueRegistry, projects: ReadonlyMap<string, ProjectNote>, labels: { none: string; other: string; noProject: string; noCycle: string; noParent?: string }): Group[] {
  if (by === 'none') return [{ id: '*', label: '', rows: [...rows] }];
  const out = new Map<string, Group>();
  const put = (id: string, label: string, r: Row, status?: string): void => {
    let g = out.get(id);
    if (!g) out.set(id, (g = { id, label, rows: [], status }));
    g.rows.push(r);
  };
  if (by === 'status') {
    for (const s of reg.statuses) out.set(s.id, { id: s.id, label: s.name, rows: [], status: s.id });
    for (const r of rows) {
      const s = reg.status(r.status);
      if (s) out.get(s.id)!.rows.push(r);
      else put('~other', labels.other, r);
    }
  } else if (by === 'type') {
    for (const t of [...reg.types].sort((a, b) => a.level - b.level)) out.set(t.id, { id: t.id, label: t.name, rows: [] });
    for (const r of rows) {
      const t = reg.type(r.type);
      if (t) out.get(t.id)!.rows.push(r);
      else put('~other', labels.other, r);
    }
  } else if (by === 'project') {
    // A shared issue shows under each of its projects (marked ⧉ by the row).
    for (const r of rows) {
      if (!r.projects.length) put('~none', labels.noProject, r);
      for (const p of r.projects) put(p, projects.get(p)?.title ?? stem(p), r);
    }
  } else if (by === 'parent') {
    const title = new Map(rows.map((r) => [r.path, r.key ? `${r.key} ${r.title}` : r.title]));
    for (const r of rows) put(r.parent ?? '~none', r.parent ? (title.get(r.parent) ?? stem(r.parent)) : (labels.noParent ?? labels.none), r);
  } else {
    for (const r of rows) put(r.cycle ?? '~none', r.cycle ? stem(r.cycle) : labels.noCycle, r);
  }
  return [...out.values()].filter((g) => g.rows.length > 0);
}

export interface Column {
  id: string;
  label: string;
  category: string;
  rows: Row[];
  /** Backlog column starts collapsed. */
  collapsed: boolean;
  /** "Outros": rows with an id the registry does not know. */
  other?: boolean;
}

/** Board columns: one per registry status but the canceled ones, plus
 *  "Outros" when unknown ids exist. */
export function boardColumns(rows: readonly Row[], reg: IssueRegistry, otherLabel: string): Column[] {
  const cols: Column[] = reg.statuses
    .filter((s) => s.category !== 'canceled')
    .map((s) => ({ id: s.id, label: s.name, category: s.category, rows: [], collapsed: s.category === 'backlog' }));
  const by = new Map(cols.map((c) => [c.id, c]));
  const other: Column = { id: '~other', label: otherLabel, category: 'todo', rows: [], collapsed: false, other: true };
  for (const r of rows) {
    const s = reg.status(r.status);
    if (s?.category === 'canceled') continue;
    (s ? by.get(s.id)! : other).rows.push(r);
  }
  if (other.rows.length) cols.push(other);
  return cols;
}

/** Whether a board column shows its cards: a collapsed one opens when the
 *  user expanded it or while a filter is active (so matches are reachable). */
export const columnOpen = (c: Column, expanded: ReadonlySet<string>, filtering: boolean): boolean => !c.collapsed || expanded.has(c.id) || (filtering && c.rows.length > 0);

/** h / l on the Quadro: the neighbouring non-empty open column at the card it
 *  had when we left it, else the same index clamped. `memory` is col id -> path. */
export function hopColumn(open: readonly Column[], from: Column, cur: string, d: number, memory: Map<string, string>): string | null {
  const to = open[open.indexOf(from) + d];
  if (!to) return null;
  memory.set(from.id, cur);
  const back = memory.get(to.id);
  if (back && to.rows.some((r) => r.path === back)) return back;
  const i = Math.min(from.rows.findIndex((r) => r.path === cur), to.rows.length - 1);
  return to.rows[Math.max(0, i)].path;
}

export interface Rollup {
  leaves: number;
  done: number;
  est: number;
  doneEst: number;
  percent: number;
}

export interface TreeLine {
  row: Row;
  depth: number;
  ghost: boolean;
  /** Has children in the tree (before folding). */
  parent: boolean;
  folded: boolean;
  rollup?: Rollup;
}

const leafEst = (r: Row): number => (r.est != null ? r.est : 1);
const r2 = (n: number): number => Math.round(n * 100) / 100;

/** The parent edge of a row (valid edges only: not `broken_parent`). */
function edge(r: Row, byPath: ReadonlyMap<string, Row>): Row | null {
  if (!r.parent || r.broken_parent) return null;
  const p = byPath.get(r.parent);
  return p && p !== r ? p : null;
}

/** The hierarchy of `all` (Árvore): every hit and its ancestors (ghosts when
 *  they are not hits), depth-first in rank order, folded parents hiding their
 *  subtree; a parent's progress is over its descendant leaves. */
export function treeLines(all: readonly Row[], hit: ReadonlySet<string>, folded: ReadonlySet<string>): TreeLine[] {
  const ordered = sortRows(all);
  const byPath = new Map(ordered.map((r) => [r.path, r]));
  const kids = new Map<string, Row[]>();
  for (const r of ordered) {
    const p = edge(r, byPath);
    if (p) (kids.get(p.path) ?? kids.set(p.path, []).get(p.path)!).push(r);
  }
  const show = new Set<string>();
  for (const path of hit) {
    let cur = byPath.get(path) ?? null;
    let guard = 0;
    while (cur && !show.has(cur.path) && guard++ < 16) {
      show.add(cur.path);
      cur = edge(cur, byPath);
    }
  }
  const rollup = (r: Row): Rollup | undefined => {
    if (!kids.get(r.path)?.length) return undefined;
    const o: Rollup = { leaves: 0, done: 0, est: 0, doneEst: 0, percent: 0 };
    const seen = new Set<string>();
    const walk = (x: Row): void => {
      if (seen.has(x.path)) return;
      seen.add(x.path);
      const ks = kids.get(x.path);
      if (!ks?.length) {
        if (x.category === 'canceled') return;
        o.leaves++;
        o.est += leafEst(x);
        if (x.category === 'done') {
          o.done++;
          o.doneEst += leafEst(x);
        }
        return;
      }
      for (const k of ks) walk(k);
    };
    walk(r);
    o.est = r2(o.est);
    o.doneEst = r2(o.doneEst);
    o.percent = o.est > 0 ? Math.floor((o.doneEst * 100) / o.est) : 0;
    return o;
  };
  const lines: TreeLine[] = [];
  const walk = (r: Row, d: number, trail: Set<string>): void => {
    if (trail.has(r.path)) return;
    const ks = (kids.get(r.path) ?? []).filter((k) => show.has(k.path));
    const isFolded = folded.has(r.path) && ks.length > 0;
    lines.push({ row: r, depth: d, ghost: !hit.has(r.path), parent: ks.length > 0, folded: isFolded, rollup: rollup(r) });
    if (isFolded) return;
    const t = new Set(trail).add(r.path);
    for (const k of ks) walk(k, d + 1, t);
  };
  for (const r of ordered) if (show.has(r.path) && !edge(r, byPath)) walk(r, 0, new Set());
  return lines;
}

/** The rank an issue gets when placed before / after an anchor, from the
 *  ranks the view holds (optimistic: the executor's answer replaces it). */
export function placeRank(rows: readonly Row[], moving: Row, anchor: { before?: string; after?: string }): string | null {
  const ord = sortRows(rows.filter((r) => r.path !== moving.path));
  const rk = (r: Row | undefined): string => (r && validRank(r.rank) ? r.rank : '');
  let lo = '';
  let hi = '';
  if (anchor.before) {
    const i = ord.findIndex((r) => r.path === anchor.before);
    if (i < 0) return null;
    hi = rk(ord[i]);
    lo = rk(ord[i - 1]);
  } else if (anchor.after) {
    const i = ord.findIndex((r) => r.path === anchor.after);
    if (i < 0) return null;
    lo = rk(ord[i]);
    hi = rk(ord[i + 1]);
  } else return null;
  return rankBetween(lo, hi, moving.key + '|' + moving.path);
}

/** Open / total counts of a set of rows. */
export function counts(rows: readonly Row[]): { open: number; done: number; total: number } {
  let open = 0;
  let done = 0;
  for (const r of rows) {
    if (categoryOpen(r.category)) open++;
    else if (r.category === 'done') done++;
  }
  return { open, done, total: rows.length };
}

export { categoryClosed };

/** Folded-name lookups the pickers use. */
export function foldedIncludes(hay: string, needle: string): boolean {
  return foldStatus(hay).includes(foldStatus(needle));
}
