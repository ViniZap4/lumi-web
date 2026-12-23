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
import { scopeKey, withheldKey, type OfflineStore, type ReplicaKey } from './offline-store.ts';
import { deleteIf } from './lacks.ts';
import { payRules, releaseUnsure, rulesOwed, settleRules } from './note-loss-store.ts';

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
 * - `withhold`: refused, and nothing newer than what this device saw says
 *   why: the replica stays, and nobody reads it until the server lists the
 *   note again or explains (CRDT-CLIENT-PROTOCOL §12.6.1).
 * - `keep`: the server lists the note, did not say itself that it is gone, or was restored from a backup made
 *   before it: touch nothing.
 */
export type LossVerdict =
  | { kind: 'copy' }
  | { kind: 'drop' }
  | { kind: 'move'; newID: string }
  /** `unsure`: only because the server's history could not be read. */
  | { kind: 'withhold'; unsure?: { behind?: boolean; asked?: boolean } }
  | { kind: 'keep' };

export const COPY: LossVerdict = { kind: 'copy' };
export const DROP: LossVerdict = { kind: 'drop' };
export { checkLacks, markUnsure, offerLacks } from './note-loss-store.ts';

export const KEEP: LossVerdict = { kind: 'keep' };
export const WITHHOLD: LossVerdict = { kind: 'withhold' };

/** `/changes` lists the note itself: it is not gone. Ours, never sent. */
const LISTED = ' listed';

/** Does this entry say why a note is gone? Only when it is newer than the
 *  last change up to which the note was seen alive here: an older `deleted`
 *  may be of a note made again since, and hidden now (T24). */
const explains = (t: Tombstone, seen: number | undefined): boolean => !!seen && t.seq > seen;

/** The verdict for one tombstone. No tombstone at all means the server
 *  does not show this user the note's old path: hidden, once the server also
 *  says it does not show the note (`lossVerdicts` asks). An
 *  unknown reason is treated as hidden too (the safe side). */
export function verdictOf(t: Tombstone | null | undefined): LossVerdict {
  if (!t) return DROP;
  if (t.reason === LISTED) return KEEP;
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
 *   from deleted);
 * - `'behind'`: the server's head is lower than what this device saw of one
 *   of the notes (`seen`): it was restored from a backup;
 * - `'error'` on anything else (network, 5xx, …).
 * `info.partial`: there was more to read than `maxPages`.
 */
export async function findTombstones(
  fetch: ChangesFetcher,
  vaultID: string,
  ids: Iterable<string>,
  after = 0,
  maxPages = MAX_LOOKUP_PAGES,
  seen: Readonly<Record<string, number>> = {},
  info: { head?: number; partial?: boolean } = {},
): Promise<Map<string, Tombstone> | 'resync' | 'behind' | 'error'> {
  const want = new Set(ids);
  const found = new Map<string, Tombstone>();
  const behind = (head: unknown): boolean => {
    if (typeof head === 'number') info.head = head;
    return typeof head === 'number' && [...want].some((id) => (seen[id] ?? 0) > head);
  };
  let cursor = Math.max(0, after);
  try {
    for (let page = 0; page < maxPages; page++) {
      const r = await fetch(vaultID, cursor);
      // Not a /changes answer (a proxy's page): no tombstone was read.
      if (typeof r?.head !== 'number') return 'error';
      if (behind(r.head)) return 'behind';
      for (const d of (r.deleted ?? []) as Tombstone[]) {
        if (want.has(d.id) && d.seq > (seen[d.id] ?? 0)) found.set(d.id, d); // ascending seq: the last one wins
      }
      // A note listed after its tombstone was made again: not gone.
      for (const n of r.notes ?? []) {
        const seq = n.change_seq ?? r.head;
        if (want.has(n.id) && seq >= (found.get(n.id)?.seq ?? 0)) found.set(n.id, { id: n.id, seq, reason: LISTED });
      }
      let next = cursor;
      for (const d of r.deleted ?? []) next = Math.max(next, d.seq ?? 0);
      for (const n of r.notes ?? []) next = Math.max(next, n.change_seq ?? 0);
      for (const f of r.files ?? []) next = Math.max(next, f.seq ?? 0);
      if (!r.more || next <= cursor) break;
      cursor = next;
      if (page === maxPages - 1) info.partial = true;
    }
  } catch (e) {
    const err = e as { status?: unknown; body?: { head?: unknown } } | null;
    if (err?.status !== 410) return 'error';
    return behind(err.body?.head) ? 'behind' : 'resync';
  }
  return found;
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
  /** Latest tombstone per `${scope}|${vaultID}|${noteID}` (from catch-ups):
   *  what one account may see says nothing about another. `after`: the
   *  change it was read from, when the note was still listed. */
  readonly tombstones: Map<string, Tombstone & { after?: number }>;
  /** Up to which change this device read the book; 0 when not known. */
  cursorOf(vaultID: string): number;
  /** Notes a restored server lacks and this device has: the person decides. */
  lacking(scope: string, vaultID: string, notes: LackingNote[]): Promise<void>;
  /** The server refuses these notes and nothing says why; of `unsure`, the
   *  history could not be read. */
  withhold(scope: string, vaultID: string, noteIDs: string[], unsure?: UnsureNote[]): Promise<void>;
  /** Those still waiting for that decision. */
  lackingIDs(scope: string, vaultID: string): Promise<string[]>;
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

/** A note of this device that a server restored from a backup does not have. */
export interface LackingNote {
  noteID: string;
  title: string;
  canvas?: boolean;
  /** Where it was in the book, when known: a new note goes back there. */
  path?: string;
  /** A send whose answer never came: asked again, it is the same request. */
  sending?: { key: string; path: string };
}

/** A note withheld because the server's history could not be read, with what
 *  is needed to ask about it once it is. `behind`: the server was restored to
 *  before what this device saw of it. `asked`: the person was being asked. */
export interface UnsureNote extends LackingNote {
  behind?: boolean;
  asked?: boolean;
}

function remember(h: LossHost, scope: string, vaultID: string, t: Tombstone & { after?: number }): void {
  if (h.tombstones.size > 2000) h.tombstones.clear();
  h.tombstones.set(`${scope}|${vaultID}|${t.id}`, t);
}

interface Judged {
  v: LossVerdict;
  /** What the server holds is older than what this device saw of the note. */
  behind?: boolean;
  /** And nothing says it is hidden: the person is asked about it. */
  offer?: boolean;
  /** The history was not read: what this device saw still counts. */
  unread?: boolean;
  /** `/changes` has an entry, of an age this device cannot tell: enough for
   *  a clean replica to go, not for unsent text. */
  old?: boolean;
}

/**
 * Why notes the server refuses are gone. Text goes, or becomes a copy, only
 * on an entry newer than what this device saw of the note, or when the
 * account may read no note of the book; in doubt it stays, withheld. `rules`:
 * the folder rules just changed, so nothing is offered. `waiting`: notes the
 * person is being asked about already.
 */
async function judge(h: LossHost, own: LossAccount, vaultID: string, ids: string[], rules = false, waiting: ReadonlySet<string> = new Set()): Promise<Map<string, Judged>> {
  const { scope } = own;
  rules ||= await rulesOwed(h.store, scope, vaultID).then((d) => !!d, () => true);
  // A row this device cannot read counts as the one that withholds.
  const seenRow = await h.store.seen(scope, vaultID).catch(() => null);
  const heldRow = await h.store.withheld(scope, vaultID).catch(() => null);
  const unsure = rules ? new Map<string, UnsureNote>() : await h.store.unsure(scope, vaultID).catch(() => new Map<string, UnsureNote>());
  const unread = !seenRow || !heldRow;
  const seen = seenRow ?? {};
  const isHeld = (noteID: string): boolean => !heldRow || heldRow.has(withheldKey({ vaultID, noteID }));
  const asked = (id: string): boolean => waiting.has(id) || !!unsure.get(id)?.asked;
  /** Its history was not read: withheld, and asked again at the next list. */
  const notRead = (id: string, behind: boolean): Judged => ({
    v: rules ? WITHHOLD : { kind: 'withhold', unsure: { ...(behind && { behind }), ...(asked(id) && { asked: true }) } },
    behind,
    unread: true,
  });
  const out = new Map<string, Judged>();
  const known: string[] = [];
  const unknown: string[] = [];
  const again: string[] = [];
  for (const id of ids) {
    const t = h.tombstones.get(`${scope}|${vaultID}|${id}`);
    if (unread) out.set(id, notRead(id, false));
    else if (t && explains(t, Math.max(seen[id] ?? 0, t.after ?? 0))) out.set(id, { v: verdictOf(t) });
    else (unsure.has(id) ? again : seen[id] ? known : unknown).push(id);
  }
  for (const group of [known, unknown, again]) {
    if (!group.length) continue;
    const info: { head?: number; partial?: boolean } = {};
    const whole: { head?: number; partial?: boolean } = {};
    let res: Awaited<ReturnType<typeof findTombstones>> = 'behind';
    if (group !== again) res = await findTombstones(own.changes, vaultID, group, Math.min(...group.map((id) => seen[id] ?? 0)), MAX_LOOKUP_PAGES, seen, info);
    const back = res === 'behind';
    if (back) {
      // Its numbers count again from a lower one, or an earlier lookup failed:
      // the whole history is read, where a `hidden` entry wins, whatever its
      // number.
      res = await findTombstones(own.changes, vaultID, group, 0, MAX_LOOKUP_PAGES, {}, whole);
      if (whole.partial) res = 'error';
    }
    const head = info.head ?? whole.head ?? Infinity;
    for (const id of group) {
      const u = unsure.get(id);
      const behind = back && (!!u?.behind || (seen[id] ?? 0) > head);
      if (typeof res === 'string') {
        out.set(id, notRead(id, behind));
        continue;
      }
      const t = res.get(id);
      if (t && t.reason !== LISTED && ((explains(t, seen[id]) && !behind) || t.reason === 'rekeyed')) {
        remember(h, scope, vaultID, { ...t, after: seen[id] });
        out.set(id, { v: verdictOf(t) });
      } else if (t?.reason === LISTED) out.set(id, { v: KEEP });
      else if (t && verdictOf(t).kind === 'drop') out.set(id, { v: WITHHOLD, behind, old: true });
      else if (t && !behind && !asked(id)) out.set(id, { v: WITHHOLD, old: true });
      else {
        // Missing from the list and from /changes proves nothing yet (a page
        // skipped, a list read halfway): the server must refuse the note
        // too. Even that is not "hidden": a server restored long ago answers
        // the same.
        const r = await own.canRead(vaultID, id).catch(() => 'unknown' as const);
        // Only what this server cannot know is offered, never after a rule,
        // nor what was withheld for a reason before.
        const offer = r === 'gone' && (behind || asked(id)) && !rules && (!isHeld(id) || !!u);
        if (offer && info.partial) out.set(id, notRead(id, behind));
        // Still withheld until the list that asks about it releases it.
        else if (offer) out.set(id, { v: u ? notRead(id, behind).v : KEEP, behind, offer });
        else out.set(id, { v: r === 'no' && !behind && !asked(id) ? DROP : r === 'no' || r === 'gone' ? WITHHOLD : KEEP, behind });
      }
    }
  }
  for (const [id, j] of out) {
    const marked = isHeld(id);
    if (j.offer || (j.v.kind !== 'withhold' && !(marked && j.v.kind === 'keep'))) continue;
    // Withheld only on lumi's own word, not on a proxy's 404 page; and given
    // back only when the server serves the note again.
    const r = await own.canRead(vaultID, id).catch(() => 'unknown' as const);
    const stays = j.v.kind === 'withhold' ? j.v : unsure.has(id) ? notRead(id, !!unsure.get(id)?.behind).v : WITHHOLD;
    out.set(id, { ...j, v: r === 'yes' || (r === 'unknown' && !marked && !rules) ? KEEP : stays });
  }
  return out;
}

export async function lossVerdicts(h: LossHost, own: LossAccount, vaultID: string, ids: string[]): Promise<Map<string, LossVerdict>> {
  const waiting = new Set(await h.lackingIDs(own.scope, vaultID));
  const out = new Map([...(await judge(h, own, vaultID, ids, false, waiting))].map(([id, j]) => [id, j.v]));
  for (const [id, v] of out) await explained(h, own.scope, vaultID, id, v);
  return out;
}

/** Deleted, or under a new id: the text may be read again, as a copy or there. */
async function explained(h: LossHost, scope: string, vaultID: string, noteID: string, v: LossVerdict): Promise<void> {
  if (v.kind === 'copy' || v.kind === 'move') await h.store.markWithheld(scope, vaultID, [], [noteID]);
}

/** `k`: the replica of the account the verdict is about, whatever the book is
 *  bound to by now. */
async function applyLoss(h: LossHost, k: ReplicaKey, v: LossVerdict, refused = false): Promise<void> {
  if (v.kind === 'keep' || v.kind === 'withhold') return;
  const { vaultID, noteID } = k;
  await explained(h, scopeKey(k.origin, k.userID), vaultID, noteID, v);
  if (h.store.isAttached(k)) {
    // The open editor handles its own 4404 / 4410. After a folder rule it is
    // told, in case that close never comes.
    if (refused) {
      // The rule is why, also for the question the session asks next.
      if (v.kind === 'drop') {
        const scope = scopeKey(k.origin, k.userID);
        const seen = (await h.store.seen(scope, vaultID))[noteID] ?? 0;
        remember(h, scope, vaultID, { id: noteID, seq: Math.max(seen, h.cursorOf(vaultID), 1) + 1, reason: 'hidden', after: 1 });
      }
      h.store.refused(k);
    }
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

/** GET /changes `deleted` entries, read from `after` on (0: the whole
 *  history, where an entry may be older than what this device saw). */
export async function onNotesDeleted(h: LossHost, own: ReplicaKey, entries: readonly Tombstone[], after: number): Promise<void> {
  const { vaultID } = own;
  const scope = scopeKey(own.origin, own.userID);
  const byID = new Map<string, Tombstone>();
  for (const t of entries) {
    byID.set(t.id, t);
    remember(h, scope, vaultID, { ...t, after });
  }
  const seen = await h.store.seen(scope, vaultID);
  for (const r of await h.store.listReplicas(scope, vaultID)) {
    const t = byID.get(r.noteID);
    if (t && (explains(t, Math.max(seen[r.noteID] ?? 0, after)) || t.reason === 'rekeyed')) await applyLoss(h, { ...own, noteID: r.noteID }, verdictOf(t));
  }
}

/** The account read the book up to `seq` and got `ids`: their replicas are of
 *  notes alive then. One seen at a higher change asks for the server's head: a
 *  lower one means a restore, and it counts from `seq` too (`clamp`: known
 *  already). `served`: those the server gave just now; only they stop being
 *  withheld, and one still withheld was not seen. `asOf`: when the server was
 *  asked (`markWithheld`). */
export async function onSeen(h: LossHost, own: LossAccount, vaultID: string, ids: Iterable<string>, seq: number, clamp = false, served: Iterable<string> = ids, asOf?: number): Promise<void> {
  const { scope } = own;
  const have = new Set(await h.store.replicaNotes(scope, vaultID));
  await h.store.markWithheld(scope, vaultID, [], [...served], asOf);
  if (!(seq > 0) || !have.size) return;
  const held = await h.store.withheld(scope, vaultID);
  const notes = [...ids].filter((noteID) => have.has(noteID) && !held.has(withheldKey({ vaultID, noteID })));
  if (!notes.length) return;
  if (!clamp) {
    const seen = await h.store.seen(scope, vaultID);
    const most = Math.max(...notes.map((id) => seen[id] ?? 0));
    if (most > seq && h.scopeForVault(vaultID) === scope) {
      const r = await own.changes(vaultID, seq).catch(() => null);
      if (h.scopeForVault(vaultID) !== scope) return;
      clamp = typeof r?.head === 'number' && r.head < most;
    }
  }
  await h.store.markSeen(scope, vaultID, notes, seq, clamp);
}

export interface FullListOpts {
  /** Asks the server for one note (shared with the caller's own round). */
  ask?: Ask;
  /** The list was read because the folder rules changed. */
  rules?: boolean;
  /** Up to which change the book was read when the list was asked for. */
  at?: number;
  /** When the list was asked for. */
  since?: number;
  /** It is judged under a folder rule, also one the caller does not know of
   *  (owed from before a reload). */
  ruled?: () => void;
  /** The row a note had before it left the list. */
  was?: (noteID: string) => NoteSummary | undefined;
}

/** A name for a note only its text is left of. */
function nameOf(text: string, noteID: string): string {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return ((lines.find((l) => /^#\s/.test(l)) ?? lines[0] ?? '').replace(/^#+\s*/, '') || noteID).slice(0, 80);
}

/** A FULL list arrived. Replicas of notes missing from it were deleted,
 *  hidden or re-keyed, or the pages skipped the note, or the server was
 *  restored from a backup made before them: each is asked for, those with
 *  unsent edits first. Served, or no answer: they stay, except that after a
 *  folder rule (§8.8) a clean one leaves without an answer too: at most
 *  ASK_MS later, and it holds nothing unsent. Refused: `judge` reads why
 *  (one lookup for all). A replica goes only for a reason, never for being
 *  absent. Behind: all stay, and the person decides (`LossHost.lacking`),
 *  also once the server has counted past what was seen here; what waits for
 *  that is judged again at every list. Refused with no reason: it stays too,
 *  withheld (§12.6.1), but a clean one goes with a rule. Every row is read again
 *  after the answer (another tab may have typed or sent meanwhile). A round
 *  that was cut decides nothing. `account` and `own`: whose list it is,
 *  whatever the book is bound to by now. Returns the notes the server served. */
export async function onFullList(h: LossHost, account: LossAccount, own: ReplicaKey, list: NoteSummary[], o: FullListOpts = {}): Promise<NoteSummary[]> {
  const { vaultID } = own;
  const { scope } = account;
  // Owed by a change no list has answered: this tab's (`o.rules`), or one
  // from before a reload.
  const debt = await rulesOwed(h.store, scope, vaultID);
  const rules = o.rules || !!debt;
  if (rules) o.ruled?.();
  const taken = rules ? await settleRules(h.store, scope, vaultID, false) : [];
  const asOf = o.since ?? (debt ? debt.at + 1 : Date.now());
  let whole = true;
  /** Every absent note was judged under the rule. */
  const paid = async (): Promise<void> => {
    if (debt && whole && o.since !== undefined) await payRules(h.store, scope, vaultID, o.since);
  };
  const present = new Set(list.map((n) => n.id));
  const cursor = o.at ?? h.cursorOf(vaultID);
  const waiting = new Set([...(await h.lackingIDs(scope, vaultID)), ...(debt?.asked ?? []), ...taken]);
  const absent: Array<{ noteID: string; dirty: boolean; text: string }> = (await h.store.listReplicas(scope, vaultID)).filter((r) => !present.has(r.noteID));
  // Copies of text its note could not merge: read by whoever reads the note.
  const stored = new Set(absent.map((r) => r.noteID));
  const copied = new Set((await h.store.listConflicts(scope, vaultID)).filter((c) => c.reason === 'lineage' && !present.has(c.noteID)).map((c) => c.noteID));
  for (const noteID of copied) if (!stored.has(noteID)) absent.push({ noteID, dirty: true, text: '' });
  if (!absent.length) {
    await onSeen(h, account, vaultID, present, cursor, false, present, asOf);
    await paid();
    return [];
  }
  const ask = o.ask ?? askOnce(async (id) => ({ access: await account.canRead(vaultID, id) }));
  const live: NoteSummary[] = [];
  const refused: string[] = [];
  const silent: string[] = [];
  // The book may be bound to another account by the time an answer comes.
  const same = () => h.scopeForVault(vaultID) === scope;
  const settle = async (r: (typeof absent)[number]) => {
    const a = await ask(r.noteID);
    if (a.note) live.push(a.note);
    if (a.cut || !same()) return void (whole = false);
    if (a.access === 'no' || a.access === 'gone') refused.push(r.noteID);
    else if (rules && a.access === 'unknown') silent.push(r.noteID);
  };
  await Promise.all([...absent.filter((r) => r.dirty), ...absent.filter((r) => !r.dirty)].map(settle)); // emptied counts as unsent
  /** Drops the row unless it holds unsent edits, or an editor has it open,
   *  or the note has copies too: those are decided about with it. */
  const clean = async (noteID: string): Promise<boolean> => {
    const k = { ...own, noteID };
    if (h.store.isAttached(k) || copied.has(noteID)) return false;
    await h.store.closed(k);
    return deleteIf(h.store, k, (r) => !r.dirty);
  };
  let behind = false;
  const hidden: string[] = [];
  const unsure: UnsureNote[] = [];
  if (refused.length) {
    const asked = { ...account, canRead: async (_v: string, id: string) => (await ask(id)).access };
    const why = await judge(h, asked, vaultID, refused, rules, waiting);
    behind = [...why.values()].some((j) => j.behind);
    const lacks: LackingNote[] = [];
    const named = (id: string): LackingNote => {
      const was = o.was?.(id);
      return {
        noteID: id,
        title: was?.title || nameOf(absent.find((r) => r.noteID === id)?.text ?? '', id),
        ...(was?.kind === 'canvas' ? { canvas: true } : {}),
        ...(was?.path ? { path: was.path } : {}),
      };
    };
    for (const id of refused) {
      const j = why.get(id);
      if (!j || !same()) continue;
      if (j.offer) {
        let l: LackingNote | null = null;
        if (j.v.kind === 'withhold') {
          // Read at last; unless a rule came while it was.
          const u = await releaseUnsure(h.store, scope, vaultID, id);
          if (!u) continue;
          const { behind: _, asked: __, ...rest } = u;
          l = { ...named(id), ...rest, title: rest.title || named(id).title };
        }
        if (waiting.has(id) || !stored.has(id)) continue; // asked with the name it had then
        lacks.push(l ?? named(id));
      } else if (j.v.kind === 'withhold' && j.v.unsure) unsure.push({ ...named(id), ...j.v.unsure });
      else if (j.v.kind === 'withhold') {
        // What a restored server lost may be nowhere else: only withheld.
        if (j.behind || waiting.has(id) || !((j.old || rules) && (await clean(id)))) hidden.push(id);
      } else if (j.v.kind === 'keep') continue;
      else if (j.v.kind === 'move' || !(await clean(id))) await applyLoss(h, { ...own, noteID: id }, j.v, rules);
    }
    if (lacks.length) await h.lacking(scope, vaultID, lacks);
    // What is asked about counts from here too: a later entry explains it. Not
    // before the history was read: what was seen is the proof of the restore.
    if (cursor > 0) await h.store.markSeen(scope, vaultID, refused.filter((id) => why.get(id)?.behind && !why.get(id)?.unread), cursor, true);
  }
  for (const id of silent) if (same() && (behind || waiting.has(id) || !(await clean(id)))) hidden.push(id);
  if (hidden.length || unsure.length) {
    await h.withhold(scope, vaultID, hidden, unsure);
    // An open editor asks for itself, and takes the text off the screen.
    for (const id of [...hidden, ...unsure.map((n) => n.noteID)]) {
      const k = { ...own, noteID: id };
      if (refused.includes(id) && h.store.isAttached(k)) h.store.refused(k);
    }
  }
  // A round that was cut gives nothing back: the next one does.
  const back = live.map((n) => n.id);
  if (whole && live.length) await onSeen(h, account, vaultID, back, 0, false, back, asOf);
  if (whole && same()) {
    await onSeen(h, account, vaultID, present, cursor, behind, present, asOf);
    await paid();
  }
  return live;
}

/** Folder rules changed (`vault.updated{fields:["folders"]}`): forget the
 *  book's cached tombstones and its list cache. What the person was being
 *  asked about is withheld at once, not when the list comes; and the next
 *  list is under the rule even if this page is gone by then. */
export async function onFoldersChanged(h: LossHost, vaultID: string): Promise<void> {
  const scope = h.scopeForVault(vaultID);
  for (const k of [...h.tombstones.keys()]) if (k.startsWith(`${scope}|${vaultID}|`)) h.tombstones.delete(k);
  if (!scope) return;
  const taken = await settleRules(h.store, scope, vaultID);
  await h.store.putCache(scope, `notes:${vaultID}`, []);
  if (taken.length) await h.withhold(scope, vaultID, taken);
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
