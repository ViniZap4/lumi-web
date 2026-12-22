// What to do with a note's offline replica once the server says the note
// is gone (docs/SPEC-ENTERPRISE.md §8.8, threat T24; CRDT-CLIENT-PROTOCOL §5).
//
// A 404 / 4404 no longer means "deleted": with restricted folders a note
// can also be hidden from this user (`reason: "hidden"`) or re-keyed to an
// opaque id (`reason: "rekeyed"`, `new_id`). Only a real deletion may turn
// unsent text into a "conflito offline" copy: a copy of a hidden note
// would keep, and offer for export, content the user may no longer read.
//
// Pure and tiny (part of the eager offline coordinator): no Yjs, no DOM.

import { ApiError, type ChangesResponse, type NoteSummary } from './types.ts';
import { mergeByID } from './note-merge.ts';
import { scopeKey, type OfflineStore, type ReplicaKey } from './offline-store.ts';

export type LossReason = 'deleted' | 'hidden' | 'rekeyed';

/** One `/changes` `deleted` entry. `reason` is absent on servers without
 *  restricted folders (they only ever delete). */
export interface Tombstone {
  id: string;
  seq: number;
  reason?: string;
  new_id?: string;
}

/**
 * - `copy`: deleted; unsent text becomes a conflict copy, replica dropped.
 * - `drop`: hidden (or no tombstone visible to us): replica dropped, never
 *   copied, never offered for export.
 * - `move`: re-keyed; the replica moves to `newID` (same CRDT history).
 * - `keep`: the server could not be asked; touch nothing, decide later.
 */
export type LossVerdict =
  | { kind: 'copy' }
  | { kind: 'drop' }
  | { kind: 'move'; newID: string }
  | { kind: 'keep' };

export const COPY: LossVerdict = { kind: 'copy' };
export const DROP: LossVerdict = { kind: 'drop' };
export const KEEP: LossVerdict = { kind: 'keep' };

/** The verdict for one tombstone. No tombstone at all means the server
 *  does not show this user the note's old path: hidden, once the server also
 *  says it does not show the note (`lossVerdicts` asks). An
 *  unknown reason is treated as hidden too (the safe side). */
export function verdictOf(t: Tombstone | null | undefined): LossVerdict {
  if (!t) return DROP;
  if (t.reason == null || t.reason === '' || t.reason === 'deleted') return COPY;
  if (t.reason === 'rekeyed') {
    return typeof t.new_id === 'string' && t.new_id !== '' && t.new_id !== t.id ? { kind: 'move', newID: t.new_id } : DROP;
  }
  return DROP;
}

/** May the account still read a note? */
export type ReadAccess = 'yes' | 'no' | 'gone' | 'unknown';

/**
 * What GET note proves. Stored unsent text is erased only when lumi ITSELF
 * refused the read, never because of a status alone: a proxy answers 403 and
 * 404 too, and so does lumi for other reasons (`mfa_enrolment_required`).
 * - `no`: `capability_missing` for `note.read` (also what a non-member gets,
 *   server `capguard.Require`);
 * - `gone`: lumi's own `not_found` (deleted, or hidden by a folder rule);
 * - `unknown`: everything else, bodies that are not lumi's included.
 */
export async function readAccess(getNote: () => Promise<unknown>): Promise<ReadAccess> {
  return (await readNote(getNote)).access;
}

export interface NoteAnswer {
  access: ReadAccess;
  /** The note, when the server served it. */
  note?: NoteSummary;
  /** The failure is not about this note: asking for others is no use. */
  stop?: boolean;
  /** The round was cut (replaced, or the book left): not even "no answer". */
  cut?: boolean;
}

/** `readAccess` with the note it read. */
export async function readNote(getNote: () => Promise<unknown>): Promise<NoteAnswer> {
  try {
    const n = (await getNote()) as NoteSummary | null | undefined;
    return typeof n?.id === 'string' ? { access: 'yes', note: n } : { access: 'unknown' };
  } catch (e) {
    if (!(e instanceof ApiError)) return { access: 'unknown', stop: true };
    if (e.status === 403 && e.code === 'capability_missing' && e.capability === 'note.read') return { access: 'no' };
    if (e.status === 404 && e.code === 'not_found') return { access: 'gone' };
    return { access: 'unknown', stop: [0, 401, 429, 502, 503, 504].includes(e.status) };
  }
}

// ---- notes missing from a full list ---------------------------------------------
//
// The list is read in offset pages, so a delete between two pages can leave
// out a live note: missing from it proves nothing until the server refuses
// the note itself.

export type Ask = (noteID: string) => Promise<NoteAnswer>;

/** One round asks for at most this many notes, ASK_WIDTH at a time, and
 *  ends ASK_MS after its first request. What is left is `unknown`. */
export const ASK_MAX = 200;
export const ASK_MS = 5_000;
const ASK_WIDTH = 6;

/** Asks the server for single notes: one request per id, bounded as above,
 *  stopped by the first failure that is not about the note, or by `stop`. */
export function askOnce(read: (noteID: string, signal: AbortSignal) => Promise<NoteAnswer>, stop?: AbortSignal): Ask {
  const asked = new Map<string, Promise<NoteAnswer>>();
  const waiting: Array<() => void> = [];
  let active = 0;
  let deadline = 0;
  let over = false;
  const none = (): NoteAnswer => (stop?.aborted ? { access: 'unknown', cut: true } : { access: 'unknown' });

  async function one(noteID: string): Promise<NoteAnswer> {
    if (active >= ASK_WIDTH) await new Promise<void>((go) => waiting.push(go));
    else active++;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cut = () => ctrl.abort();
    try {
      deadline ||= Date.now() + ASK_MS;
      const left = deadline - Date.now();
      if (over || left <= 0 || stop?.aborted) return none();
      const ended = new Promise<NoteAnswer>((done) => ctrl.signal.addEventListener('abort', () => done({ ...none(), stop: true })));
      timer = setTimeout(cut, left);
      stop?.addEventListener('abort', cut);
      const a = await Promise.race([read(noteID, ctrl.signal).catch(none), ended]);
      if (a.stop) over = true;
      return a;
    } finally {
      clearTimeout(timer);
      stop?.removeEventListener('abort', cut);
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  return (noteID) => {
    let a = asked.get(noteID);
    if (!a) {
      if (over || asked.size >= ASK_MAX) return Promise.resolve(none());
      asked.set(noteID, (a = one(noteID)));
    }
    return a;
  };
}

export type ChangesFetcher = (vaultID: string, after: number) => Promise<Pick<ChangesResponse, 'deleted' | 'notes' | 'files' | 'more' | 'head'>>;

/** Pages read at most per lookup (500 entries each). */
export const MAX_LOOKUP_PAGES = 40;

/**
 * Find the latest tombstone of each id by reading `/changes` from
 * `after`. Returns:
 * - a Map id → tombstone (ids without one are absent from the map);
 * - `'resync'` on `410 resync_required` (the client cannot tell hidden
 *   from deleted, residual R9);
 * - `'error'` on anything else (network, 5xx, …).
 */
export async function findTombstones(
  fetch: ChangesFetcher,
  vaultID: string,
  ids: Iterable<string>,
  after = 0,
  maxPages = MAX_LOOKUP_PAGES,
): Promise<Map<string, Tombstone> | 'resync' | 'error'> {
  const want = new Set(ids);
  const found = new Map<string, Tombstone>();
  let cursor = Math.max(0, after);
  try {
    for (let page = 0; page < maxPages; page++) {
      const r = await fetch(vaultID, cursor);
      // Not a /changes answer (a proxy's page): no tombstone was read.
      if (typeof r?.head !== 'number') return 'error';
      for (const d of (r.deleted ?? []) as Tombstone[]) {
        if (want.has(d.id)) found.set(d.id, d); // ascending seq: the last one wins
      }
      // A note listed again after its tombstone was recreated: not gone.
      for (const n of r.notes ?? []) {
        const t = found.get(n.id);
        if (t && (n.change_seq ?? 0) > t.seq) found.delete(n.id);
      }
      let next = cursor;
      for (const d of r.deleted ?? []) next = Math.max(next, d.seq ?? 0);
      for (const n of r.notes ?? []) next = Math.max(next, n.change_seq ?? 0);
      for (const f of r.files ?? []) next = Math.max(next, f.seq ?? 0);
      if (!r.more || next <= cursor) break;
      cursor = next;
    }
  } catch (e) {
    const status = (e as { status?: unknown } | null)?.status;
    return status === 410 ? 'resync' : 'error';
  }
  return found;
}

/** Verdicts for `ids` from a lookup result. */
export function verdictsFrom(res: Map<string, Tombstone> | 'resync' | 'error', ids: Iterable<string>): Map<string, LossVerdict> {
  const out = new Map<string, LossVerdict>();
  for (const id of ids) {
    if (res === 'error') out.set(id, KEEP);
    // R9: after a 410 the client cannot tell; it MAY copy (SPEC-ENTERPRISE §8.8).
    else if (res === 'resync') out.set(id, COPY);
    else out.set(id, verdictOf(res.get(id)));
  }
  return out;
}

// ---- replica moves (the offline coordinator and the editor) ---------------------

/** A note was re-keyed to an opaque id (SPEC-ENTERPRISE §8.7): its replica
 *  moves to `newNoteID` (same CRDT history and epoch). A row already
 *  under the new id wins (it is newer); unsent text it does not have stays
 *  as a conflict copy. */
export async function moveReplica(store: OfflineStore, k: ReplicaKey, newNoteID: string): Promise<boolean> {
  const rec = await store.loadReplica(k, false);
  if (!rec) return false;
  let moved = false;
  let other = '';
  await store.saveReplica(
    { ...k, noteID: newNoteID },
    {
      localClients: rec.localClients,
      ackSV: rec.ackSV,
      lineage: rec.lineage,
      merge: (stored) => {
        if (stored) other = stored.text;
        if (stored) return { state: stored.state, text: stored.text, dirty: stored.dirty };
        moved = true;
        return { state: rec.state, text: rec.text, dirty: rec.dirty };
      },
    },
  );
  if (!moved && rec.dirty && rec.text !== '' && rec.text !== other) {
    await store.addConflict({ scope: rec.scope, vaultID: k.vaultID, noteID: newNoteID, text: rec.text, reason: 'lineage' });
  }
  await store.deleteReplica(k);
  return moved;
}

/** Conflict copies of one note (dropped when it becomes hidden: never
 *  offered for export, §8.8). */
export async function deleteConflictsOf(store: OfflineStore, scope: string, vaultID: string, noteID: string): Promise<void> {
  for (const c of await store.listConflicts(scope, vaultID, noteID)) await store.deleteConflict(c.id);
}

// ---- the offline coordinator's side (lib/offline.svelte.ts delegates here) ------

/** What the coordinator lends this lazy module. */
export interface LossHost {
  readonly store: OfflineStore;
  readonly changes: ChangesFetcher;
  /** May the book's account still read the note? */
  readonly canRead: (vaultID: string, noteID: string) => Promise<ReadAccess>;
  /** Latest tombstone per `${scope}|${vaultID}|${noteID}` (from catch-ups):
   *  what one account may see says nothing about another. */
  readonly tombstones: Map<string, Tombstone>;
  scopeForVault(vaultID: string): string | null;
  keyFor(vaultID: string, noteID: string): ReplicaKey | null;
  dropRescues(scope: string, vaultID: string, noteID?: string): void;
  reloadConflicts(): Promise<void>;
}

/** The account a session belongs to, whatever the book is bound to now. */
export interface LossAccount {
  scope: string;
  changes: ChangesFetcher;
  canRead: (vaultID: string, noteID: string) => Promise<ReadAccess>;
}

function remember(h: LossHost, scope: string, vaultID: string, t: Tombstone): void {
  if (h.tombstones.size > 2000) h.tombstones.clear();
  h.tombstones.set(`${scope}|${vaultID}|${t.id}`, t);
}

export async function lossVerdicts(h: LossHost, vaultID: string, ids: string[], own?: LossAccount): Promise<Map<string, LossVerdict>> {
  const scope = own?.scope ?? h.scopeForVault(vaultID) ?? '';
  const out = new Map<string, LossVerdict>();
  const ask: string[] = [];
  for (const id of ids) {
    const t = h.tombstones.get(`${scope}|${vaultID}|${id}`);
    if (t) out.set(id, verdictOf(t));
    else ask.push(id);
  }
  if (ask.length) {
    const res = await findTombstones(own?.changes ?? h.changes, vaultID, ask);
    if (res instanceof Map) for (const t of res.values()) remember(h, scope, vaultID, t);
    for (const [id, v] of verdictsFrom(res, ask)) {
      // Missing from the list and from /changes proves nothing yet (a page
      // skipped, a list read halfway): the server must refuse the note too.
      const guess = res instanceof Map && !res.has(id);
      const r = guess ? await (own?.canRead ?? h.canRead)(vaultID, id).catch(() => 'unknown' as const) : 'no';
      out.set(id, r === 'no' || r === 'gone' ? v : KEEP);
    }
  }
  return out;
}

async function applyLoss(h: LossHost, vaultID: string, noteID: string, v: LossVerdict, refused = false): Promise<void> {
  const k = h.keyFor(vaultID, noteID);
  if (!k || v.kind === 'keep') return;
  if (h.store.isAttached(k)) {
    // The open editor handles its own 4404 / 4410. After a folder rule it is
    // told, in case that close never comes.
    if (refused) h.store.refused(k);
    return;
  }
  await h.store.closed(k); // a session that just ended is still writing
  if (v.kind === 'move') {
    await moveReplica(h.store, k, v.newID);
    return;
  }
  if (v.kind === 'drop') {
    await h.store.deleteReplica(k);
    await deleteConflictsOf(h.store, scopeKey(k.origin, k.userID), vaultID, noteID);
    return;
  }
  const r = await h.store.loadReplica(k, false);
  if (!r) return;
  if (r.dirty && r.text !== '') await h.store.addConflict({ scope: r.scope, vaultID, noteID, text: r.text, reason: 'deleted' });
  await h.store.deleteReplica(k);
}

/** GET /changes `deleted` entries. Plain ids (no reason) are deletions. */
export async function onNotesDeleted(h: LossHost, vaultID: string, entries: Array<Tombstone | string>): Promise<void> {
  const scope = h.scopeForVault(vaultID);
  if (!scope || !entries.length) return;
  const byID = new Map<string, Tombstone>();
  for (const e of entries) {
    const t: Tombstone = typeof e === 'string' ? { id: e, seq: 0 } : e;
    byID.set(t.id, t);
    remember(h, scope, vaultID, t);
  }
  for (const r of await h.store.listReplicas(scope, vaultID)) {
    if (byID.has(r.noteID)) await applyLoss(h, r.vaultID, r.noteID, verdictOf(byID.get(r.noteID)));
  }
}

export interface FullListOpts {
  /** Asks the server for one note (shared with the caller's own round). */
  ask?: Ask;
  /** The list was read because the folder rules changed. */
  rules?: boolean;
}

/** A FULL list arrived. Replicas of notes missing from it were deleted,
 *  hidden or re-keyed, or the pages skipped the note: each is asked for,
 *  those with unsent edits first, and read again after the answer (another
 *  tab may have typed or sent meanwhile). Refused: the dirty ones ask /changes (one
 *  lookup for all), clean ones just go. Served, or no answer: they stay,
 *  except that after a folder rule (§8.8) a clean one leaves without an
 *  answer too: at most ASK_MS later, and it holds nothing unsent. A round
 *  that was cut decides nothing.
 *  Returns the notes the server served. */
export async function onFullList(h: LossHost, vaultID: string, list: NoteSummary[], o: FullListOpts = {}): Promise<NoteSummary[]> {
  const scope = h.scopeForVault(vaultID);
  if (!scope) return [];
  const present = new Set(list.map((n) => n.id));
  const absent = (await h.store.listReplicas(scope, vaultID)).filter((r) => !present.has(r.noteID));
  if (!absent.length) return [];
  const unsent = (r: (typeof absent)[number]) => r.dirty; // emptied counts too
  const ask = o.ask ?? askOnce(async (id) => ({ access: await h.canRead(vaultID, id) }));
  const live: NoteSummary[] = [];
  const refused: string[] = [];
  // The book may be bound to another account by the time an answer comes.
  const same = () => h.scopeForVault(vaultID) === scope;
  const settle = async (r: (typeof absent)[number]) => {
    const a = await ask(r.noteID);
    if (a.note) live.push(a.note);
    const no = a.access === 'no' || a.access === 'gone';
    if (a.cut || !same() || !(no || (o.rules && a.access === 'unknown'))) return;
    const k = h.keyFor(vaultID, r.noteID);
    if (!k) return;
    if (!h.store.isAttached(k)) {
      await h.store.closed(k);
      if (await h.store.deleteClean(k)) return;
    }
    if (no) refused.push(r.noteID);
  };
  await Promise.all([...absent.filter(unsent), ...absent.filter((r) => !unsent(r))].map(settle));
  if (refused.length) {
    const own = { scope, changes: h.changes, canRead: async (_v: string, id: string) => (await ask(id)).access };
    const verdicts = await lossVerdicts(h, vaultID, refused, own);
    for (const id of refused) if (same()) await applyLoss(h, vaultID, id, verdicts.get(id) ?? KEEP, o.rules);
  }
  return live;
}

/** Folder rules changed (`vault.updated{fields:["folders"]}`): forget the
 *  book's cached tombstones and its list cache. */
export async function onFoldersChanged(h: LossHost, vaultID: string): Promise<void> {
  const scope = h.scopeForVault(vaultID);
  for (const k of [...h.tombstones.keys()]) if (k.startsWith(`${scope}|${vaultID}|`)) h.tombstones.delete(k);
  if (scope) await h.store.putCache(scope, `notes:${vaultID}`, []);
}

/** Close 4410: drop the replica and every conflict copy of the note. */
export async function onAccessLost(h: LossHost, vaultID: string, noteID: string, own?: ReplicaKey): Promise<void> {
  const k = own ?? h.keyFor(vaultID, noteID);
  if (!k) return;
  h.dropRescues(scopeKey(k.origin, k.userID), vaultID, noteID);
  await h.store.deleteReplica(k);
  await deleteConflictsOf(h.store, scopeKey(k.origin, k.userID), vaultID, noteID);
  void h.reloadConflicts();
}

/** Every note of a book that is not open (folder change, §8.8). */
export async function listAll(list: (offset: number) => Promise<{ notes: NoteSummary[] }>, page = 200): Promise<NoteSummary[]> {
  const all: NoteSummary[] = [];
  for (let i = 0; i < 500; i++) {
    const r = await list(i * page);
    all.push(...r.notes);
    if (r.notes.length < page) break;
  }
  return mergeByID(all);
}
