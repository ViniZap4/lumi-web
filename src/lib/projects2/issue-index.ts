// The book's issue index on the web (SPEC-PROJECTS-V2 §3.5): the rows of
// every issue, kept in memory per book and persisted in IndexedDB
// (`lumi-index`, index-store.ts), synced with `issue.list {since: head}`
// (rows changed after the cursor + ids to forget). The persisted rows paint
// first (a cold offline open works); the sync then only brings the delta.
//
// Fallbacks, by design: a server that answers `invalid_args` /
// `unknown_arg` to `since` (or hands rows this client cannot use) gets the
// full list (`project: all`, status:all, keyset pages) every time; a
// `resync_required` (cursor under the tombstone floor, schema change)
// drops the local copy and rebuilds. Filtering is local (filter.ts).
//
// Lazy chunk only.

import { offline } from '../offline.svelte.ts';
import { foldStatus } from '@lumi/lfm/status';
import type { IssueRegistry } from '../ops/projects2-parse.ts';
import { issueIndex, rowKey } from './index-store.ts';
import { P2Error, readAllRows, readSince } from './p2api.ts';
import type { ProjectNote, Row } from './types.ts';

interface Mem {
  head: number | string | null;
  schema: number | string | null;
  rows: Map<string, Row>;
}

/** A delta row as the executor sends it (OPS.md `issue.list {since}`): `meta` is the raw frontmatter. */
export interface IndexRowWire {
  id: string;
  path: string;
  kind?: string;
  change_seq?: number;
  meta?: Record<string, unknown>;
}

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : v == null || typeof v === 'object' ? undefined : String(v));

/** Builds the screen row of a raw index row: derives the category and resolves references. */
export function rowFromWire(w: IndexRowWire, reg: IssueRegistry, names: ReadonlyMap<string, string>): Row {
  const m = w.meta ?? {};
  const res = (v: string): string => (v.endsWith('.md') && !v.includes('[[') ? v : (names.get(foldStatus(refStem(v))) ?? v));
  const status = str(m.status) ?? reg.defaultStatus().id;
  const r: Row = {
    id: w.id,
    path: w.path,
    key: str(m.key) ?? '',
    title: str(m.title) ?? stem(w.path),
    type: str(m.type) ?? reg.defaultType().id,
    status,
    category: reg.category(status).cat,
    rank: str(m.rank) ?? '',
    projects: strs(m.projects).map(res),
  };
  for (const k of ['priority', 'assignee', 'start', 'due', 'closed_at'] as const) {
    const v = str(m[k]);
    if (v) r[k] = v;
  }
  for (const k of ['parent', 'cycle', 'release'] as const) {
    const v = str(m[k]);
    if (v) r[k] = res(v);
  }
  const carried = strs(m.carried).map(res).filter((v, i, a) => v !== '' && a.indexOf(v) === i);
  if (carried.length) r.carried = carried;
  const created = str(m.created_at)?.slice(0, 10);
  if (created && /^\d{4}-\d{2}-\d{2}$/.test(created)) r.created = created;
  if (m.est != null && Number.isFinite(Number(m.est))) r.est = Number(m.est);
  const labels = strs(m.labels);
  if (labels.length) r.labels = labels;
  if (!r.key) r.incomplete = true;
  if (['projects', 'parent', 'cycle', 'release', 'carried', 'epic', 'milestone'].some((k) => strs(m[k]).some((v) => v.includes('[[')))) r.legacyRefs = true;
  return r;
}

const mem = new Map<string, Mem>();
/** Books whose server cannot sync deltas (this session): full lists only. */
const noSince = new Set<string>();

const FALLBACK = new Set(['invalid_args', 'unknown_arg', 'unsupported', 'unknown_op']);
const RESYNC = new Set(['resync_required', 'gone']);

const stem = (p: string): string => (p.split('/').pop() ?? p).replace(/\.md$/, '');

/** A wikilink / path / name as a lookup stem (`[[a/b|c]]` → `b`). */
function refStem(raw: string): string {
  let v = raw.trim().replace(/^\[\[/, '').replace(/\]\]$/, '');
  v = v.split('|')[0].split('#')[0];
  return stem(v);
}

function nameMap(rows: Iterable<Row>, notes: readonly { path: string; title?: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  const add = (path: string, title?: string): void => {
    m.set(foldStatus(stem(path)), path);
    if (title) m.set(foldStatus(title), path);
  };
  for (const r of rows) add(r.path, r.title);
  for (const x of notes) add(x.path, x.title);
  return m;
}

/** The book's rows right now from the persisted copy, without a request (offline open). */
export async function cachedRows(vaultID: string): Promise<Row[] | null> {
  const m = mem.get(vaultID);
  if (m) return [...m.rows.values()];
  const scope = offline.scopeForVault(vaultID);
  if (!scope) return null;
  const snap = await issueIndex.load(scope, vaultID);
  if (!snap) return null;
  const fresh: Mem = { head: snap.head, schema: snap.schema, rows: new Map(snap.rows.map((r) => [rowKey(r), r])) };
  mem.set(vaultID, fresh);
  return [...fresh.rows.values()];
}

/**
 * Brings the index up to date and returns every issue row of the book.
 * `notes` are the project / cycle / release notes (name → path for raw
 * references). Throws P2Error (offline included) when no server read works.
 */
export async function syncIssueIndex(vaultID: string, reg: IssueRegistry, notes: readonly ProjectNote[], signal?: AbortSignal): Promise<Row[]> {
  const scope = offline.scopeForVault(vaultID);
  await cachedRows(vaultID);
  let m = mem.get(vaultID) ?? { head: null, schema: null, rows: new Map<string, Row>() };
  mem.set(vaultID, m);

  const full = async (): Promise<Row[]> => {
    const rows = await readAllRows(vaultID, signal);
    // The full list carries no note ids: its rows are keyed by path and never synced by delta.
    m = { head: null, schema: null, rows: new Map(rows.map((r) => [rowKey(r), r])) };
    mem.set(vaultID, m);
    if (scope) void issueIndex.apply(scope, vaultID, { rows, head: null, replace: true });
    return rows;
  };

  const rebuild = async (): Promise<Row[]> => {
    mem.delete(vaultID);
    if (scope) await issueIndex.wipeVault(scope, vaultID).catch(() => {});
    mem.set(vaultID, { head: null, schema: null, rows: new Map() });
    return syncIssueIndex(vaultID, reg, notes, signal);
  };

  if (noSince.has(vaultID)) return full();

  try {
    let since: number | string = m.head ?? 0;
    const touched: Row[] = [];
    const gone: string[] = [];
    let head: number | string = since;
    let schema = m.schema;
    const base = m.head == null ? new Map<string, Row>() : new Map(m.rows);
    for (let i = 0; i < 200; i++) {
      const pg = await readSince(vaultID, since, signal);
      // A changed index schema means the stored rows are not ours to trust.
      if (pg.index_schema != null && schema != null && pg.index_schema !== schema && since !== 0) return rebuild();
      if (pg.index_schema != null) schema = pg.index_schema;
      const names = nameMap(base.values(), [...notes, ...pg.rows.map((w) => ({ path: w.path, title: String(w.meta?.title ?? '') }))]);
      for (const w of pg.rows) {
        if (w.kind && w.kind !== 'issue') {
          // A project / cycle / release is no issue (or no longer is): forget the id.
          if (base.delete(w.id)) gone.push(w.id);
          continue;
        }
        const nr = rowFromWire(w, reg, names);
        base.set(w.id, nr);
        touched.push(nr);
      }
      for (const id of pg.removed ?? []) {
        base.delete(id);
        gone.push(id);
      }
      head = pg.head;
      if (!pg.more) break;
      since = pg.head;
    }
    m = { head, schema, rows: base };
    mem.set(vaultID, m);
    if (scope) void issueIndex.apply(scope, vaultID, { rows: touched, removed: gone, head, schema, replace: false });
    return [...base.values()];
  } catch (e) {
    const code = (e as P2Error).code;
    if (RESYNC.has(code)) return rebuild();
    if (FALLBACK.has(code)) {
      noSince.add(vaultID);
      return full();
    }
    throw e;
  }
}

/** Tests: forget the in-memory copies. */
export function resetIssueIndex(): void {
  mem.clear();
  noSince.clear();
}
