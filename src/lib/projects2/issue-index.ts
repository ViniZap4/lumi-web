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
import { foldStatus } from '../ops/status.ts';
import type { IssueRegistry } from '../ops/projects2-parse.ts';
import { issueIndex, rowKey } from './index-store.ts';
import { P2Error, readAllRows, readSince } from './p2api.ts';
import type { ProjectNote, Row } from './types.ts';

interface Mem {
  head: number | string | null;
  rows: Map<string, Row>;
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

/**
 * A delta row may carry the stored values as written (`status`, wikilink
 * references); the screens read the derived shape of `issue.list` rows.
 * Fills `category` from the book's registry and resolves wikilink
 * references to paths through `names` (stem or title, folded).
 */
export function normalizeRow(r: Row, reg: IssueRegistry, names: ReadonlyMap<string, string>): Row {
  const n: Row = { ...r };
  if (!n.category) n.category = reg.category(n.status).cat;
  if (!Array.isArray(n.projects)) n.projects = [];
  const res = (v: string): string => (v.endsWith('.md') && !v.includes('[[') ? v : (names.get(foldStatus(refStem(v))) ?? v));
  n.projects = n.projects.map(res);
  if (n.parent) n.parent = res(n.parent);
  if (n.cycle) n.cycle = res(n.cycle);
  if (n.release) n.release = res(n.release);
  return n;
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

const isIssue = (r: Row): boolean => !(r as { kind?: string }).kind || (r as { kind?: string }).kind === 'issue';

/** The book's rows right now from the persisted copy, without a request (offline open). */
export async function cachedRows(vaultID: string): Promise<Row[] | null> {
  const m = mem.get(vaultID);
  if (m) return [...m.rows.values()];
  const scope = offline.scopeForVault(vaultID);
  if (!scope) return null;
  const snap = await issueIndex.load(scope, vaultID);
  if (!snap) return null;
  const fresh: Mem = { head: snap.head, rows: new Map(snap.rows.map((r) => [rowKey(r), r])) };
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
  let m = mem.get(vaultID) ?? { head: null, rows: new Map<string, Row>() };
  mem.set(vaultID, m);

  const full = async (): Promise<Row[]> => {
    const rows = await readAllRows(vaultID, signal);
    m = { head: null, rows: new Map(rows.map((r) => [rowKey(r), r])) };
    mem.set(vaultID, m);
    if (scope) void issueIndex.apply(scope, vaultID, { rows, head: null, replace: true });
    return rows;
  };

  if (noSince.has(vaultID)) return full();

  try {
    let since: number | string = m.head ?? 0;
    const touched: Row[] = [];
    const gone: string[] = [];
    let head: number | string = since;
    const base = m.head == null ? new Map<string, Row>() : new Map(m.rows);
    for (let i = 0; i < 200; i++) {
      const pg = await readSince(vaultID, since, signal);
      const names = nameMap([...base.values(), ...pg.rows], notes);
      for (const r of pg.rows) {
        if (!isIssue(r)) {
          // No longer (or never) an issue: forget it.
          if (base.delete(rowKey(r))) gone.push(rowKey(r));
          continue;
        }
        const nr = normalizeRow(r, reg, names);
        base.set(rowKey(nr), nr);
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
    // Rows the client cannot use (no stable id, no usable status) mean the
    // delta shape is not for us: the full list is the fallback.
    if (touched.some((r) => !r.status || !r.key && !r.title)) throw new P2Error('invalid_args', 'unusable rows');
    m = { head, rows: base };
    mem.set(vaultID, m);
    if (scope) void issueIndex.apply(scope, vaultID, { rows: touched, removed: gone, head, replace: false });
    return [...base.values()];
  } catch (e) {
    const code = (e as P2Error).code;
    if (RESYNC.has(code)) {
      mem.delete(vaultID);
      if (scope) await issueIndex.wipeVault(scope, vaultID);
      m = { head: null, rows: new Map() };
      mem.set(vaultID, m);
      return syncIssueIndex(vaultID, reg, notes, signal);
    }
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
