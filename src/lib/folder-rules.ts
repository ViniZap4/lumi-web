// Restricted folders the server shows this user (SPEC-ENTERPRISE §8.9):
// `GET /api/vaults/:vault/folders` lists the rules the caller can see; the
// explorer and the book home draw a lock on those folders (kind icon
// `folder.lock`, tone `warning`, never hex). Notes the user cannot see are
// simply absent from the lists (the server filters), so nothing here hides
// anything: the lock is information, the server is the authority.
//
// The E5 payload is read defensively (the route ships with E5): a bare
// array or `{folders | rules: [...]}`; each entry's `prefix` (or `path`),
// skipped when `restricted === false` or its level (`folder_level` /
// `level`) is `none`. A server without the route (404 / 405 / 501) has no
// restricted folders. Lazy chunk: the shell imports it on demand.

import type { ApiClient } from './api.ts';
import { ApiError } from './types.ts';
import { kinds } from './kind-index.svelte.ts';
import { noteAccess } from './note-access.svelte.ts';
import { findTombstones, verdictOf } from './note-loss.ts';

/** Rule prefixes as folder paths: NFC, no leading or trailing slash. */
export function parseFolderRules(body: unknown): string[] {
  const list = Array.isArray(body)
    ? body
    : body && typeof body === 'object'
      ? ((body as Record<string, unknown>).folders ?? (body as Record<string, unknown>).rules)
      : null;
  if (!Array.isArray(list)) return [];
  const out = new Set<string>();
  for (const r of list) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (o.restricted === false) continue;
    const level = o.folder_level ?? o.level;
    if (level === 'none') continue;
    const raw = typeof o.prefix === 'string' ? o.prefix : typeof o.path === 'string' ? o.path : '';
    const p = raw.normalize('NFC').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (p && !p.split('/').some((s) => s === '' || s === '.' || s === '..')) out.add(p);
  }
  return [...out].sort();
}

const inflight = new Map<string, Promise<void>>();
/** vault → whether its server has the folders routes (`GET …/folders`
 *  answered); absent = not known yet. */
const routes = new Map<string, boolean>();
export const hasFolderRoutes = (vaultID: string): boolean | undefined => routes.get(vaultID);

/** Read the book's rules and hand them to the kind index (every folder row
 *  re-renders). Failures leave the last known set. */
export function loadFolderRules(client: ApiClient, vaultID: string): Promise<void> {
  const cur = inflight.get(vaultID);
  if (cur) return cur;
  const p = client
    .request<unknown>(`/api/vaults/${encodeURIComponent(vaultID)}/folders`)
    .then(
      (body) => {
        routes.set(vaultID, true);
        kinds.setRestricted(vaultID, parseFolderRules(body));
      },
      (e) => {
        if (e instanceof ApiError && (e.status === 404 || e.status === 405 || e.status === 501)) {
          routes.set(vaultID, false);
          kinds.setRestricted(vaultID, []);
        }
      },
    )
    .finally(() => inflight.delete(vaultID));
  inflight.set(vaultID, p);
  return p;
}

/** Does a move of folder `from` touch a restricted folder: one on or under
 *  it, or one it sits inside (case-folded, as `prefix_fold`)? */
export function touchesRestricted(prefixes: readonly string[], from: string): boolean {
  const f = from.normalize('NFC').replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!f) return false;
  return prefixes.some((p) => {
    const x = p.toLowerCase();
    return x === f || x.startsWith(f + '/') || f.startsWith(x + '/');
  });
}

export type FolderRenameResult = { kind: 'done'; notes: number } | { kind: 'unsupported' };

/** `POST /api/vaults/:vault/folders/rename {from, to}` (E5): the server
 *  moves the folder's notes and its rules in one transaction. Only a
 *  server without the folders routes (its `GET …/folders` answered
 *  404 / 405, or this route 405) is `unsupported`: the caller then moves
 *  note by note. On a server that has them, a 404 means nothing moved
 *  (`folder_nothing`); every error is thrown with its server code. */
export async function renameFolder(client: ApiClient, vaultID: string, from: string, to: string): Promise<FolderRenameResult> {
  if (routes.get(vaultID) === false) return { kind: 'unsupported' };
  try {
    const r = await client.request<{ notes?: unknown } | null>(`/api/vaults/${encodeURIComponent(vaultID)}/folders/rename`, {
      method: 'POST',
      body: { from: from.replace(/\/+$/, '') + '/', to: to.replace(/\/+$/, '') + '/' },
    });
    const n = Number(r?.notes);
    return { kind: 'done', notes: Number.isFinite(n) && n >= 0 ? n : 0 };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === 405 || (e.status === 404 && routes.get(vaultID) !== true)) return { kind: 'unsupported' };
    if (e.status === 404) throw new ApiError(404, { error: 'folder_nothing' });
    // A generic 409 here is a name taken at the destination (scoped copy).
    if (e.code === 'conflict') throw new ApiError(409, { error: 'folder_conflict' });
    throw e;
  }
}

/** §8.8: Início's recents of `vaultID` keep only the listed notes. */
export async function forgetRecentsOf(account: string, vaultID: string, keep: readonly string[]): Promise<void> {
  try {
    (await import('./home/recents.ts')).forgetRecents(account, vaultID, keep);
  } catch {
    /* storage blocked: the next resync tries again */
  }
}

/** Ids that left the list during a folder resync because they were really
 *  deleted (a `/changes` tombstone with reason `deleted`): those read as
 *  deleted, not "sem acesso". Unknown (410, network): none. */
export async function deletedDuring(client: ApiClient, vaultID: string, left: readonly string[], after: number): Promise<Set<string>> {
  if (!left.length) return new Set();
  try {
    const res = await findTombstones((v, a) => client.getChanges(v, a), vaultID, left, after);
    return typeof res === 'string' ? new Set() : new Set(left.filter((id) => res.has(id) && verdictOf(res.get(id)).kind === 'copy'));
  } catch {
    return new Set();
  }
}

/** The open book was resynced after a rule change: mark what was hidden
 *  ("sem acesso"), not what was really deleted, and drop Início's recents
 *  of notes no longer listed. */
export async function afterResync(client: ApiClient, account: string, vaultID: string, before: readonly string[], now: readonly string[], cursor: number): Promise<void> {
  const keep = new Set(now);
  noteAccess.settle(vaultID, before, now, await deletedDuring(client, vaultID, before.filter((id) => !keep.has(id)), cursor));
  await forgetRecentsOf(account, vaultID, now);
}

/** A folder move that touches a restricted folder goes through the atomic
 *  route; then the list and the rules are read again. The notes moved, or
 *  -1 when the move is not one (or the server is older): move per note. */
export async function renameRestricted(client: ApiClient, vaultID: string, from: string, to: string): Promise<number> {
  if (!touchesRestricted(kinds.book(vaultID).restricted ?? [], from)) return -1;
  const r = await renameFolder(client, vaultID, from, to);
  if (r.kind !== 'done') return -1;
  const { notes } = await import('./notes.svelte.ts');
  await notes.refresh();
  void loadFolderRules(client, vaultID);
  return r.notes;
}
