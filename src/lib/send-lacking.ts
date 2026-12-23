// A note only this device has, after its server was restored from a backup:
// sent again as a new note, when the person asks (offline.svelte.ts
// `sendAsNew`). It goes back to the folder it was in, since a folder may be
// for a few people only and the book's root is for everybody. The restore may
// have taken the folder's rule with it: every folder is named and asked about
// first. A folder the server refuses and does not show may still have one: the
// note is then withheld, never offered to the root. The same request is
// repeated after an answer that never came, and by another tab, so a second
// click does not make a second note. Lazy.

import type { AccountRegistry } from './accounts.svelte.ts';
import type { ApiClient } from './api.ts';
import type { BooksStore } from './books.svelte.ts';
import { deleteIf } from './lacks.ts';
import { listAll, type LackingNote } from './note-loss.ts';
import { scopeKey, type OfflineStore, type ReplicaKey } from './offline-store.ts';
import type { OfflineCoordinator } from './offline.svelte.ts';
import type { OpsResponse } from './ops-wire.ts';
import { ulid } from './ops-wire.ts';
import { MAX_OPS_BYTES, stemOf } from './templates/templates.ts';
import { ApiError, type NoteSummary } from './types.ts';

/** `ask`: nothing was sent; it may go to this folder ('' is the root), if the
 *  person agrees; `missing`: the server does not show it. `newer`: sent, and
 *  the text here is not what was sent. Nothing was sent either with `hidden`
 *  (the folder is refused and not shown: the note is withheld now), `large`
 *  (for a folder) and `noFolders` (this server cannot be told a folder). */
export type SentAs =
  | { kind: 'sent' }
  | { kind: 'newer' }
  | { kind: 'ask'; folder: string; missing?: boolean }
  | { kind: 'hidden'; folder: string }
  | { kind: 'large' }
  | { kind: 'noFolders' };

export interface SendHost {
  readonly store: OfflineStore;
  loadNotesCache(vaultID: string): Promise<{ list: NoteSummary[] } | null>;
  setLacks(scope: string, vaultID: string, next: (was: LackingNote[]) => LackingNote[]): Promise<void>;
  withhold(scope: string, vaultID: string, noteIDs: string[]): Promise<void>;
}

const folderOf = (path: string): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const within = (path: string, folder: string): boolean => path.startsWith(folder + '/');

/** For the account the book is bound to now, if it is still the note's. */
export async function sendFor(off: OfflineCoordinator, accounts: AccountRegistry, books: BooksStore, l: LackingNote & { scope: string; vaultID: string }, to?: string): Promise<SentAs> {
  const b = books.bookForVault(l.vaultID);
  const k = off.keyFor(l.vaultID, l.noteID);
  if (!b || !k || scopeKey(k.origin, k.userID) !== l.scope) throw new Error('no_account');
  return sendAsNew(off, accounts.client(books.accountKeyOf(b)), k, l, to);
}

export async function sendAsNew(h: SendHost, client: ApiClient, k: ReplicaKey, l: LackingNote, to?: string): Promise<SentAs> {
  const { vaultID, noteID } = k;
  const scope = scopeKey(k.origin, k.userID);
  const mark = (next: (w: LackingNote) => LackingNote | null) =>
    h.setLacks(scope, vaultID, (was) => was.flatMap((w) => (w.noteID === noteID ? (next(w) ?? []) : w)));
  await h.store.closed(k);
  if (await h.store.isWithheld(k)) throw new ApiError(404, { error: 'not_found' });
  const r = await h.store.loadReplica(k, false);
  if (!r) {
    await mark(() => null);
    return { kind: 'sent' };
  }
  let folder = to;
  if (folder === undefined) {
    if (!l.path) return { kind: 'ask', folder: '' };
    folder = folderOf(l.path);
    if (folder) {
      const known = ((await h.loadNotesCache(vaultID))?.list ?? []).some((n) => within(n.path, folder!));
      return { kind: 'ask', folder, ...(!known && { missing: true }) };
    }
  }
  /** Writes the request down, unless another tab has one on its way there:
   *  then both make the same. null: that tab is done. */
  const claim = async (sending: Sending | null, after?: string): Promise<Sending | null> => {
    let now: LackingNote | null = null;
    await mark(({ sending: was, ...w }) => {
      const theirs = sending && was && was.key !== after && folderOf(was.path) === folder ? was : sending;
      return (now = theirs ? { ...w, sending: theirs } : w);
    });
    return (now as LackingNote | null)?.sending ?? null;
  };
  const done = await create(client, vaultID, l, folder, r.text, claim);
  if (done === 'elsewhere') {
    if (await h.store.loadReplica(k, false)) throw new ApiError(404, { error: 'not_found' });
    return { kind: 'sent' };
  }
  if (done === 'large') return { kind: 'large' };
  if (done === 'denied' || done === 'noFolders') {
    if (folder === '') throw new ApiError(403, { error: 'folder_denied' });
    // Asked now: a list from before may show what a rule hides since.
    const all = await listAll((offset) => client.listNotes(vaultID, { limit: 200, offset }));
    if (all.some((n) => within(n.path, folder!))) return { kind: 'ask', folder: '' };
    if (done === 'noFolders') return { kind: 'noFolders' };
    await h.withhold(scope, vaultID, [noteID]);
    return { kind: 'hidden', folder };
  }
  // Another tab, or an editor, may have written since: that stays.
  await h.store.closed(k);
  if (h.store.isAttached(k) || !(await deleteIf(h.store, k, (now) => now.text === r.text))) {
    await mark(({ sending: _, ...w }) => w);
    return { kind: 'newer' };
  }
  await mark(() => null);
  return { kind: 'sent' };
}

type Sending = { key: string; path: string };

/** Creates the note at a free name in `folder`. */
async function create(client: ApiClient, vaultID: string, l: LackingNote, folder: string, body: string, claim: (s: Sending | null, after?: string) => Promise<Sending | null>): Promise<'ok' | 'denied' | 'large' | 'noFolders' | 'elsewhere'> {
  const ext = l.canvas ? '.canvas' : '.md';
  const name = l.path?.slice(l.path.lastIndexOf('/') + 1);
  const stem = name?.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length) : stemOf(l.title);
  const args = (path: string) => (l.canvas ? { path, kind: 'canvas', rules: false } : { path, text: body, meta: { title: l.title }, rules: false });
  // Too large for the executor: the plain route, which knows only the root.
  const large = new TextEncoder().encode(JSON.stringify(args(folder + stem))).length > MAX_OPS_BYTES - 1024;
  if (large && folder) return 'large';
  let plain = large;
  let after: string | undefined;
  for (let i = 1; !plain; ) {
    // The one whose answer never came goes first, as it was.
    const sending = await claim({ key: ulid(), path: `${folder && folder + '/'}${stem}${i > 1 ? `-${i}` : ''}${ext}` }, after);
    if (!sending) return 'elsewhere';
    let id: string | undefined;
    try {
      const res = await client.ops(vaultID, { idempotency_key: sending.key, ops: [{ op: 'note.create', args: args(sending.path) }] });
      const one = res.results[0];
      if (!one?.ok) throw new ApiError(422, { error: one?.error?.code ?? 'unknown', results: res.results as OpsResponse['results'] });
      id = (one.steps?.find((s) => s.create) ?? one.steps?.[0])?.id;
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      const answered = !!e.body.results?.length;
      if (!answered && [404, 405, 501].includes(e.status)) {
        plain = true;
        break;
      }
      // The text changed since: what was sent then may be there, under that name.
      const other = e.code === 'idempotency_mismatch' || (answered && e.code === 'conflict');
      if (other && ++i <= 20) {
        after = sending.key;
        continue;
      }
      if (answered) await claim(null);
      if (answered && (e.code === 'folder_denied' || e.code === 'folder_declassify')) return 'denied';
      throw e;
    }
    // `note.create` takes no text for a canvas: it follows.
    if (l.canvas && body) {
      if (!id) throw new ApiError(0, { error: 'network_error' });
      await client.updateNote(vaultID, id, { body });
    }
    return 'ok';
  }
  await claim(null);
  if (folder) return 'noFolders';
  await client.createNote(vaultID, { title: l.title, body, ...(l.canvas ? { kind: 'canvas' as const } : {}) });
  return 'ok';
}
