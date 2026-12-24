// Offline persistence for server-bound books (web).
//
// One IndexedDB database, `lumi-offline`, separate from the `lumi`
// database that holds accounts/tokens (storage.ts) so it can be wiped
// wholesale without touching credentials, and so its schema can move
// independently. Object stores:
//
//   - `replicas`  — one row per (server origin, user id, vault, note):
//                   the note's Y.Doc as a full lib0-v1 update, plus the
//                   bookkeeping needed for pending/lineage/eviction.
//   - `cache`     — last-known lists for offline navigation: the
//                   account's vault DTOs (`vaults`) and each book's
//                   note summaries (`notes:<vault>`). Always shown as
//                   stale.
//   - `conflicts` — recoverable copies of local text that could not be
//                   merged (lineage mismatch, note deleted on the
//                   server). Kept until the user discards them or the
//                   account is signed out.
//
// Why not y-indexeddb: it opens one IndexedDB *database per document*
// with no room for our metadata (lineage stamp, unsent tracking,
// account scope, LRU timestamps), so per-account wipes would need
// `indexedDB.databases()` (not universally available) and eviction
// would be blind. It also starts persisting the moment it is attached,
// while the protocol wants persistence only after the first SyncStep2.
// A single database with a merge-on-write row is ~200 lines and keeps
// every invariant in one transaction.
//
// Scoping (accounts never mix): every row carries `scope` =
// `<normalised server origin>|<user id>`. The user id, not the
// username, so a username re-registered by someone else after an
// erasure never sees the previous owner's replicas.
//
// SECURITY / LGPD: IndexedDB is per-origin PLAINTEXT on disk. Any
// script running in this origin (XSS) and anyone with the browser
// profile can read note text stored here. Defences: strict CSP
// (`script-src 'self'`), no runtime-loaded code, and wiping: sign-out,
// `session.ended` and `vault.revoked` delete the affected rows; scopes
// whose account is no longer on this device are swept at boot. Tokens
// are NOT stored here (they stay sealed in storage.ts as before).
//
// This module deliberately has no Yjs dependency (it is imported by
// the eagerly-loaded notes/books stores). CRDT merging happens inside
// the write transaction through a caller-supplied `merge` callback,
// supplied by lib/replica.ts from the lazily-loaded editor chunk.

import type { LackingNote, UnsureNote } from './note-loss.ts';

export const OFFLINE_DB = 'lumi-offline';
const OFFLINE_DB_VERSION = 1;

/** Total bytes of replica state kept before LRU eviction kicks in. */
export const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
/** Maximum number of replicas kept. */
export const DEFAULT_MAX_REPLICAS = 400;
/** Dirty replicas of an account that left the device are kept this
 *  long (so signing in again can still push them), then swept. */
export const ORPHAN_DIRTY_RETENTION_MS = 14 * 24 * 3600 * 1000;

export interface ReplicaKey {
  /** Normalised server URL of the book's account. */
  origin: string;
  /** Server-side user id of the account (not the username). */
  userID: string;
  vaultID: string;
  noteID: string;
}

/**
 * What identifies the CRDT lineage a replica belongs to. Every field is
 * optional: lib/lineage.ts decides with whatever the server exposes.
 */
export interface LineageStamp {
  /** Server CRDT epoch/generation, when the server exposes one. */
  epoch?: string | null;
  /** Note `created_at` from the REST metadata (fallback heuristic). */
  createdAt?: string | null;
}

export interface ReplicaRecord {
  id: string;
  scope: string;
  vaultID: string;
  noteID: string;
  /** Full Y.Doc state (Y.encodeStateAsUpdate, lib0 v1). */
  state: Uint8Array;
  /** Plain text of `content` at the last write (preview/export without
   *  loading Yjs). */
  text: string;
  /** Yjs clientIDs that authored edits in this replica on this device. */
  localClients: number[];
  /** Highest server state vector confirmed for this note (clientID →
   *  clock). Local edits are unsent while a local client's clock in
   *  `state` exceeds the clock here. */
  ackSV: Record<string, number>;
  /** Cached `unsent` verdict (derived from state/localClients/ackSV). */
  dirty: boolean;
  lineage: LineageStamp;
  bytes: number;
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
}

export interface ConflictCopy {
  id: string;
  scope: string;
  vaultID: string;
  noteID: string;
  title?: string | null;
  text: string;
  reason: 'lineage' | 'deleted' | 'revoked';
  at: number;
}

export interface RescuedText {
  vaultID: string;
  noteID: string;
  title?: string | null;
  text: string;
}

/** Result of the write-time merge (computed by lib/replica.ts). */
export interface MergeResult {
  state: Uint8Array;
  text: string;
  dirty: boolean;
}

export interface ReplicaWrite {
  /** Merge the stored row (null = none) with the caller's state. Runs
   *  synchronously inside the IndexedDB transaction. */
  merge: (stored: ReplicaRecord | null, localClients: number[], ackSV: Record<string, number>) => MergeResult;
  localClients: number[];
  /** Names the writer's one copy beside the row of another history. */
  session?: string;
  ackSV?: Record<string, number>;
  lineage?: LineageStamp;
}

/** A live writer (open editor) that must stop persisting when its
 *  scope is wiped. */
export interface AttachedReplica {
  /** Stop persisting; return the current text if it holds unsent edits. */
  kill(): RescuedText | null;
  /** The same text, without stopping anything. */
  peek?(): RescuedText | null;
  /** The server refused the note itself (as a 4404 close would say). */
  refused?(): void;
}

// ---- keys --------------------------------------------------------------------

export function scopeKey(origin: string, userID: string): string {
  return `${encodeURIComponent(origin)}|${encodeURIComponent(userID)}`;
}

export function replicaID(k: ReplicaKey): string {
  return `${scopeKey(k.origin, k.userID)}|${encodeURIComponent(k.vaultID)}|${encodeURIComponent(k.noteID)}`;
}

/** The one copy of a session. The last two parts are free in every copy's id. */
const copyOf = (k: ReplicaKey, session = Math.random().toString(36).slice(2)): string => `${replicaID(k)}|0|${session}`;

export function cacheID(scope: string, name: string): string {
  return `${scope}|${name}`;
}

export const WITHHELD = 'withheld:';
export const withheldKey = (n: { vaultID: string; noteID: string }): string => `${n.vaultID}|${n.noteID}`;
export function withheldIn(row: unknown): string[] {
  const v = (row as { value?: unknown } | undefined)?.value;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
export function unsureIn(row: unknown): UnsureNote[] {
  const v = (row as { value?: unknown } | undefined)?.value;
  return Array.isArray(v) ? v.filter((x): x is UnsureNote => typeof x?.noteID === 'string') : [];
}

/** A folder rule changed and no list was read since: when, and the notes the
 *  person was being asked about then. */
export interface RulesDebt {
  at: number;
  asked: string[];
}
export const debtIn = (row: unknown): RulesDebt | undefined => (row as { value?: RulesDebt } | undefined)?.value;

/** Max-merge two state vectors (plain records). */
export function maxSV(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = { ...a };
  for (const [k, v] of Object.entries(b)) if ((out[k] ?? 0) < v) out[k] = v;
  return out;
}

// ---- IndexedDB plumbing --------------------------------------------------------

type StoreName = 'replicas' | 'cache' | 'conflicts';

export function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

/** Every key that starts with `prefix`. The parts of a key are URI-encoded, so
 *  no account's `scope|` starts another's. */
export const under = (prefix: string): IDBKeyRange => IDBKeyRange.bound(prefix, `${prefix}\uffff`);

/** Deletes by key, in one transaction, without reading a value. */
export async function eraseKeys(db: IDBDatabase, rows: Partial<Record<string, (string | IDBKeyRange)[]>>): Promise<void> {
  const tx = db.transaction(Object.keys(rows), 'readwrite');
  for (const [store, keys] of Object.entries(rows)) for (const k of keys!) tx.objectStore(store).delete(k);
  await done(tx);
}

/** What a wipe is told, and what it tells. */
export interface Wipe {
  /** False: signed in again since, so nothing more is erased. */
  still?: () => boolean;
  /** Gets the notes (`withheldKey`) whose text went and may not be offered. */
  withheld?: Set<string>;
  /** The stored text could not be read, so none was offered. */
  unread?: boolean;
  /** Nothing is left; null: called off (`still`), so nothing was erased. */
  erased?: boolean | null;
}

export interface CacheEntry<T> {
  at: number;
  value: T;
}

export interface OfflineStoreOptions {
  maxBytes?: number;
  maxReplicas?: number;
  now?: () => number;
}

export class OfflineStore {
  private dbp: Promise<IDBDatabase> | null = null;
  /** The database is there and did not open: what it holds is not known. */
  broken = false;
  readonly attached = new Map<string, Set<AttachedReplica>>();
  readonly maxBytes: number;
  readonly maxReplicas: number;
  private now: () => number;
  /** Scopes wiped in this page: writes for them are refused (a late
   *  debounced save must not resurrect a wiped replica). Cleared when
   *  the account signs in again (`allowScope`). */
  private wiped = new Set<string>();
  /** How often text was erased here, by account and by book. */
  private readonly wipeCount = new Map<string, number>();

  /** Another number than before: what was read before is not written again, not
   *  even after the account signed in anew. A session that ended hears of no wipe. */
  wipes(scope: string, vaultID: string): number {
    return (this.wipeCount.get(scope) ?? 0) + (this.wipeCount.get(`${scope}|${vaultID}`) ?? 0);
  }
  private countWipe(k: string): void {
    this.wipeCount.set(k, (this.wipeCount.get(k) ?? 0) + 1);
  }
  private listeners = new Set<(scope: string, vaultID: string | null) => void>();

  constructor(private factory: IDBFactory | null, opts: OfflineStoreOptions = {}, private name = OFFLINE_DB) {
    this.maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    this.maxReplicas = opts.maxReplicas ?? DEFAULT_MAX_REPLICAS;
    this.now = opts.now ?? Date.now;
    this.connect();
  }

  private connect(): void {
    this.broken = false;
    this.dbp = this.factory ? open(this.factory, this.name) : null;
    // A failed open (private mode, disabled storage) degrades to "no
    // offline persistence", never to an error in the UI.
    this.dbp?.catch(() => {
      this.broken = true;
      this.dbp = null;
    });
  }

  /** False when IndexedDB is unavailable: nothing is persisted. */
  get available(): boolean {
    return this.dbp != null;
  }

  async db(): Promise<IDBDatabase | null> {
    if (!this.dbp) return null;
    try {
      return await this.dbp;
    } catch {
      return null;
    }
  }

  allowScope(scope: string): void {
    this.wiped.delete(scope);
  }

  /** Notified after replica rows of (scope, vault) change (vault null =
   *  the whole scope). */
  subscribe(fn: (scope: string, vaultID: string | null) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(scope: string, vaultID: string | null): void {
    for (const fn of this.listeners) {
      try {
        fn(scope, vaultID);
      } catch {
        // listener errors never break a write
      }
    }
  }

  isAttached(k: ReplicaKey): boolean {
    return this.attached.has(replicaID(k));
  }

  /** Last writes of sessions that ended (`attach`'s detach gives them). */
  private readonly closing = new Map<string, Promise<unknown>>();

  /** Resolves once a session of the note that just ended has written. */
  async closed(k: ReplicaKey): Promise<void> {
    await this.closing.get(replicaID(k));
  }

  /** The server refused the note: its open sessions decide about their text. */
  refused(k: ReplicaKey): void {
    for (const a of [...(this.attached.get(replicaID(k)) ?? [])]) a.refused?.();
  }

  // ---- replicas ----------------------------------------------------------------

  async loadReplica(k: ReplicaKey, touch = true): Promise<ReplicaRecord | null> {
    const db = await this.db();
    if (!db) return null;
    const id = replicaID(k);
    const tx = db.transaction('replicas', 'readwrite');
    const os = tx.objectStore('replicas');
    const rec = (await req(os.get(id))) as ReplicaRecord | undefined;
    if (rec && touch) os.put({ ...rec, lastOpenedAt: this.now() });
    await done(tx);
    return rec ?? null;
  }

  /** Merge-on-write: the stored row and the caller's state are merged
   *  by `w.merge` in the same transaction, so two tabs writing the same
   *  note never drop each other's edits. Returns the written row, or what is
   *  kept beside the row of another history. */
  async saveReplica(k: ReplicaKey, w: ReplicaWrite): Promise<ReplicaRecord | null> {
    const scope = scopeKey(k.origin, k.userID);
    if (this.wiped.has(scope)) return null;
    const db = await this.db();
    if (!db) return null;
    const id = replicaID(k);
    const tx = db.transaction(['replicas', 'conflicts'], 'readwrite');
    const os = tx.objectStore('replicas');
    let written: ReplicaRecord | null = null;
    const get = os.get(id);
    get.onsuccess = () => {
      const row = (get.result as ReplicaRecord | undefined) ?? null;
      // Another note has the id now: two histories are never one text.
      const other = otherEpoch(row?.lineage, w.lineage);
      const stored = other ? null : row;
      const localClients = Array.from(new Set([...(stored?.localClients ?? []), ...w.localClients]));
      const ackSV = maxSV(stored?.ackSV ?? {}, w.ackSV ?? {});
      const m = w.merge(stored, localClients, ackSV);
      const t = this.now();
      written = {
        id,
        scope,
        vaultID: k.vaultID,
        noteID: k.noteID,
        state: m.state,
        text: m.text,
        localClients,
        ackSV,
        dirty: m.dirty,
        lineage: { ...(stored?.lineage ?? {}), ...stripNull(w.lineage ?? {}) },
        bytes: m.state.byteLength + m.text.length * 2,
        createdAt: stored?.createdAt ?? t,
        updatedAt: t,
        lastOpenedAt: t,
      };
      if (!other) return void os.put(written);
      // The row stays. What is unsent here is kept as this session's one copy,
      // until the server has it.
      const copy: ConflictCopy = { id: copyOf(k, w.session), scope, vaultID: k.vaultID, noteID: k.noteID, text: m.text, reason: 'lineage', at: t };
      if (written.dirty && m.text) tx.objectStore('conflicts').put(copy);
      else tx.objectStore('conflicts').delete(copy.id);
    };
    await done(tx);
    this.emit(scope, k.vaultID);
    return written;
  }

  /** `of`: not when the row is of another history by now. */
  async deleteReplica(k: ReplicaKey, of?: LineageStamp): Promise<void> {
    const db = await this.db();
    if (!db) return;
    const tx = db.transaction('replicas', 'readwrite');
    const os = tx.objectStore('replicas');
    const get = os.get(replicaID(k));
    get.onsuccess = () => {
      if (!otherEpoch((get.result as ReplicaRecord | undefined)?.lineage, of)) os.delete(replicaID(k));
    };
    await done(tx);
    this.emit(scopeKey(k.origin, k.userID), k.vaultID);
  }

  async listReplicas(scope?: string, vaultID?: string): Promise<ReplicaRecord[]> {
    const db = await this.db();
    if (!db) return [];
    const all = (await req(db.transaction('replicas').objectStore('replicas').getAll(scope == null ? null : under(`${scope}|`)))) as ReplicaRecord[];
    return all.filter((r) => (scope == null || r.scope === scope) && (vaultID == null || r.vaultID === vaultID));
  }

  /** The notes with a stored row, without reading the rows. */
  async replicaNotes(scope: string, vaultID: string): Promise<string[]> {
    const db = await this.db();
    if (!db) return [];
    const p = `${scope}|${encodeURIComponent(vaultID)}|`;
    const keys = (await req(db.transaction('replicas').objectStore('replicas').getAllKeys())) as string[];
    return keys.filter((k) => k.startsWith(p)).map((k) => decodeURIComponent(k.slice(p.length)));
  }

  /** Up to which change of the book this device saw each note of `notes`
   *  alive (SPEC-ENTERPRISE §8.8): what `/changes` says of an older one
   *  explains nothing. `clamp`: a server restored from a backup counts again
   *  from there. */
  async markSeen(scope: string, vaultID: string, notes: Iterable<string>, seq: number, clamp = false): Promise<void> {
    if (!(seq > 0)) return;
    await this.updateCache<Record<string, number>>(scope, `seen:${vaultID}`, (was) => {
      const value = { ...was };
      let changed = false;
      for (const n of notes) {
        const next = clamp ? seq : Math.max(value[n] ?? 0, seq);
        if (next !== value[n]) changed = !!(value[n] = next);
      }
      return changed ? value : was;
    });
  }

  async seen(scope: string, vaultID: string): Promise<Record<string, number>> {
    const v = (await this.getCache<Record<string, number>>(scope, `seen:${vaultID}`))?.value;
    return v && typeof v === 'object' ? v : {};
  }

  /** Notes the server refuses and nothing explains (CRDT-CLIENT-PROTOCOL
   *  §12.6.1): their stored text is not shown, copied, exported or sent. Kept
   *  apart from the replica, which other tabs write. Listed again: `back`.
   *  Either way the server answered: none of them is `unsure` any more.
   *  `asOf`: when it was asked; a folder rule changed since gives none back. */
  async markWithheld(scope: string, vaultID: string, add: Iterable<string>, back: Iterable<string> = [], asOf = Infinity): Promise<boolean> {
    const id = cacheID(scope, `${WITHHELD}${vaultID}`);
    let changed = false;
    let given = new Set(back);
    const held = new Set(add);
    await this.editCache(scope, (os) => {
      const debt = os.get(cacheID(scope, `rules:${vaultID}`));
      debt.onsuccess = () => {
        if ((debtIn(debt.result)?.at ?? -1) >= asOf) given = new Set();
      };
      const get = os.get(id);
      get.onsuccess = () => {
        const was = withheldIn(get.result);
        const now = new Set(was);
        for (const n of given) now.delete(n);
        for (const n of held) now.add(n);
        changed = now.size !== was.length || was.some((n) => !now.has(n));
        if (!changed) return;
        if (now.size) os.put({ id, scope, at: this.now(), value: [...now] });
        else os.delete(id);
      };
      this.editUnsure(os, scope, vaultID, (was) => was.filter((n) => !held.has(n.noteID) && !given.has(n.noteID)));
    });
    if (changed) this.emit(scope, vaultID);
    return changed;
  }

  // Withheld only because the server's history could not be read: `unsure`
  // names them, and what is needed to ask the person about them later. The
  // withheld row holds them too, so that no reader has to know. What only a
  // full list or a folder rule changes is in note-loss-store.ts (lazy).

  editUnsure(os: IDBObjectStore, scope: string, vaultID: string, next: (was: UnsureNote[]) => UnsureNote[]): void {
    const id = cacheID(scope, `unsure:${vaultID}`);
    const get = os.get(id);
    get.onsuccess = () => {
      const was = unsureIn(get.result);
      const now = next(was);
      if (now.length) os.put({ id, scope, at: this.now(), value: now });
      else if (was.length) os.delete(id);
    };
  }

  /** The folder rules changed: the next list is owed to the rule. Here and not
   *  with the rest (note-loss-store.ts), which may not load. */
  async oweRules(scope: string, vaultID: string): Promise<void> {
    await this.updateCache<RulesDebt>(scope, `rules:${vaultID}`, (was) => ({ at: Date.now(), asked: was?.asked ?? [] }));
  }

  async unsure(scope: string, vaultID: string): Promise<Map<string, UnsureNote>> {
    const db = await this.db();
    if (!db) return new Map();
    const row = await req(db.transaction('cache').objectStore('cache').get(cacheID(scope, `unsure:${vaultID}`)));
    return new Map(unsureIn(row).map((n) => [n.noteID, n]));
  }

  /** The withheld notes of an account, or of one of its books, as
   *  `withheldKey`s. */
  async withheld(scope: string, vaultID?: string): Promise<Set<string>> {
    const out = new Set<string>();
    const db = await this.db();
    if (!db) return out;
    const os = db.transaction('cache').objectStore('cache');
    const prefix = cacheID(scope, WITHHELD);
    const ids = vaultID != null ? [prefix + vaultID] : ((await req(os.getAllKeys())) as string[]).filter((k) => k.startsWith(prefix));
    const rows = await Promise.all(ids.map((id) => req(os.get(id))));
    rows.forEach((r, i) => {
      for (const n of withheldIn(r)) out.add(withheldKey({ vaultID: ids[i].slice(prefix.length), noteID: n }));
    });
    return out;
  }

  async isWithheld(k: ReplicaKey): Promise<boolean> {
    return (await this.withheld(scopeKey(k.origin, k.userID), k.vaultID)).has(withheldKey(k));
  }

  async dirtyReplicas(scope: string, vaultID?: string): Promise<ReplicaRecord[]> {
    return (await this.listReplicas(scope, vaultID)).filter((r) => r.dirty);
  }

  /** Keeps the replicas under their caps. */
  async evict(): Promise<string[]> {
    return (await import('./offline-evict.ts')).evict(this);
  }

  // ---- live writers --------------------------------------------------------------

  attach(k: ReplicaKey, a: AttachedReplica): (last?: Promise<unknown>) => void {
    const id = replicaID(k);
    let set = this.attached.get(id);
    if (!set) this.attached.set(id, (set = new Set()));
    set.add(a);
    return (last) => {
      if (last) {
        const p: Promise<unknown> = Promise.all([this.closing.get(id), last]).catch(() => {}).finally(() => {
          if (this.closing.get(id) === p) this.closing.delete(id);
        });
        this.closing.set(id, p);
      }
      const s = this.attached.get(id);
      s?.delete(a);
      if (s && s.size === 0) this.attached.delete(id);
    };
  }

  private killAttached(match: (id: string) => boolean): RescuedText[] {
    const out: RescuedText[] = [];
    for (const [id, set] of [...this.attached]) {
      if (!match(id)) continue;
      for (const a of set) {
        const r = a.kill();
        if (r) out.push(r);
      }
      this.attached.delete(id);
    }
    return out;
  }

  // ---- wipes -----------------------------------------------------------------------

  /** What a wipe may offer for export: never what the server withholds, and
   *  nothing when that cannot be read. It never throws: a wipe that cannot
   *  read still erases. */
  private async offered(scope: string, vaultID: string | undefined, live: RescuedText[], w: Wipe): Promise<RescuedText[]> {
    try {
      const withheld = await this.withheld(scope, vaultID);
      const items = [...live];
      for (const r of await this.dirtyReplicas(scope, vaultID)) {
        if (!live.some((x) => x.vaultID === r.vaultID && x.noteID === r.noteID)) items.push({ vaultID: r.vaultID, noteID: r.noteID, text: r.text });
      }
      for (const c of await this.listConflicts(scope, vaultID)) items.push({ vaultID: c.vaultID, noteID: c.noteID, title: c.title, text: c.text });
      return items.filter((i) => {
        const k = withheldKey(i);
        if (withheld.has(k)) w.withheld?.add(k);
        return !withheld.has(k);
      });
    } catch (e) {
      console.warn('offline: unsent text not offered, its rows could not be read', e);
      w.unread = true;
      return [];
    }
  }

  /** Every row of an account, or of one of its books, by key: a row that
   *  cannot be read, its own or another account's, stops nothing. True: gone;
   *  null: called off, nothing was erased. Without `still`, for an account that
   *  signed in again before its wipe ended: one write, issued before any of its
   *  own; if it fails the rows stay, and are its again. */
  async erase(scope: string, vaultID?: string, still?: () => boolean): Promise<boolean | null> {
    const own = vaultID == null ? `${scope}|` : `${scope}|${encodeURIComponent(vaultID)}|`;
    const held = cacheID(scope, WITHHELD + (vaultID ?? ''));
    // All the cache rows but which notes are withheld.
    const lists = vaultID == null ? [IDBKeyRange.bound(own, held, false, true), IDBKeyRange.bound(`${held}\uffff`, `${own}\uffff`)] : ['notes', 'seen', 'lacking', 'unsure', 'rules'].map((c) => cacheID(scope, `${c}:${vaultID}`));
    const rows = { replicas: [under(own)], conflicts: [under(own)], cache: [...lists, vaultID == null ? under(held) : held] };
    const run = async (r: Partial<typeof rows>): Promise<boolean | null> => {
      try {
        const db = await this.db();
        if (!db) return !this.broken;
        // In the step that starts the write: signed in again meanwhile, what
        // is stored is not this wipe's any more.
        if (still && !still()) return null;
        await eraseKeys(db, r);
        return true;
      } catch (e) {
        console.warn('offline: not erased', e);
        return false;
      }
    };
    const all = await run(rows);
    if (all !== false || !still) return all;
    // What can go goes. A text that stays keeps its mark.
    for (const r of [{ replicas: rows.replicas }, { conflicts: rows.conflicts }, { cache: lists }]) await run(r);
    return false;
  }

  /**
   * Remove everything of one account (sign-out, session.ended). Returns
   * the text of every replica that still had unsent edits — the caller
   * offers it for export; it is NOT written anywhere.
   */
  async wipeScope(scope: string, w: Wipe = {}): Promise<RescuedText[]> {
    this.wiped.add(scope);
    this.countWipe(scope);
    return this.wipe(scope, undefined, w);
  }

  /** Remove one book of one account (vault.revoked). */
  async wipeVault(scope: string, vaultID: string, w: Wipe = {}): Promise<RescuedText[]> {
    this.countWipe(`${scope}|${vaultID}`);
    return this.wipe(scope, vaultID, w);
  }

  private async wipe(scope: string, vaultID: string | undefined, w: Wipe): Promise<RescuedText[]> {
    const own = vaultID == null ? `${scope}|` : `${scope}|${encodeURIComponent(vaultID)}|`;
    const live = this.killAttached((id) => id.startsWith(own));
    if (this.broken) this.connect(); // it may open now
    const db = await this.db();
    if (!db) {
      w.unread = this.broken;
      w.erased = !this.broken;
      return live;
    }
    const out = await this.offered(scope, vaultID, live, w);
    w.erased = await this.erase(scope, vaultID, w.still ?? (() => true));
    this.emit(scope, vaultID ?? null);
    return out;
  }

  async deleteWhere(db: IDBDatabase, pred: (row: any) => boolean): Promise<number> {
    const stores: StoreName[] = ['replicas', 'cache', 'conflicts'];
    const tx = db.transaction(stores, 'readwrite');
    let n = 0;
    for (const s of stores) {
      const os = tx.objectStore(s);
      const cur = os.openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        if (pred(c.value)) {
          c.delete();
          n++;
        }
        c.continue();
      };
    }
    await done(tx);
    return n;
  }

  // ---- caches ------------------------------------------------------------------------

  async putCache<T>(scope: string, name: string, value: T): Promise<void> {
    await this.editCache(scope, (os) => os.put({ id: cacheID(scope, name), scope, at: this.now(), value }));
  }

  /** Several cache rows of an account, read and written in one transaction.
   *  False: there is no storage, or the account left. */
  async editCache(scope: string, run: (os: IDBObjectStore) => unknown): Promise<boolean> {
    const db = this.wiped.has(scope) ? null : await this.db();
    if (!db) return false;
    const tx = db.transaction('cache', 'readwrite');
    run(tx.objectStore('cache'));
    await done(tx);
    return true;
  }

  /** Reads and writes one cache value in one transaction (other tabs write
   *  it too). null: nothing is kept. Returns what is there now. */
  async updateCache<T>(scope: string, name: string, next: (was: T | null) => T | null): Promise<T | null> {
    const id = cacheID(scope, name);
    let now: T | null = null;
    await this.editCache(scope, (os) => {
      const get = os.get(id);
      get.onsuccess = () => {
        const was = (get.result as { value: T } | undefined)?.value ?? null;
        now = next(was);
        if (now === null) os.delete(id);
        else if (now !== was) os.put({ id, scope, at: this.now(), value: now });
      };
    });
    return now;
  }

  async getCache<T>(scope: string, name: string): Promise<CacheEntry<T> | null> {
    const db = await this.db();
    if (!db) return null;
    const row = (await req(db.transaction('cache').objectStore('cache').get(cacheID(scope, name)))) as
      | { at: number; value: T }
      | undefined;
    return row ? { at: row.at, value: row.value } : null;
  }

  // ---- conflicts ------------------------------------------------------------------------

  /** null: no storage, or the account's data was erased here (`wipeScope`),
   *  also while the database opened. `session`: in the place of the copy that this writer has already
   *  (`saveReplica`), if any. */
  async addConflict({ session, ...c }: Omit<ConflictCopy, 'id' | 'at'> & { at?: number; session?: string }): Promise<ConflictCopy | null> {
    if (this.wiped.has(c.scope)) return null;
    const db = await this.db();
    if (!db || this.wiped.has(c.scope)) return null;
    const at = c.at ?? this.now();
    const row: ConflictCopy = {
      ...c,
      at,
      id: `${c.scope}|${encodeURIComponent(c.vaultID)}|${encodeURIComponent(c.noteID)}|${session ? `0|${session}` : `${at}|${Math.random().toString(36).slice(2, 8)}`}`,
    };
    const tx = db.transaction('conflicts', 'readwrite');
    tx.objectStore('conflicts').put(row);
    await done(tx);
    return row;
  }

  async listConflicts(scope: string, vaultID?: string, noteID?: string): Promise<ConflictCopy[]> {
    const db = await this.db();
    if (!db) return [];
    const all = (await req(db.transaction('conflicts').objectStore('conflicts').getAll(under(`${scope}|`)))) as ConflictCopy[];
    return all
      .filter((c) => c.scope === scope && (vaultID == null || c.vaultID === vaultID) && (noteID == null || c.noteID === noteID))
      .sort((a, b) => b.at - a.at);
  }

  async deleteConflict(id: string): Promise<void> {
    const db = await this.db();
    if (!db) return;
    const tx = db.transaction('conflicts', 'readwrite');
    tx.objectStore('conflicts').delete(id);
    await done(tx);
  }
}

/** Both known, and not the same. */
function otherEpoch(a: LineageStamp | undefined, b: LineageStamp | undefined): boolean {
  return !!a?.epoch && !!b?.epoch && a.epoch !== b.epoch;
}

function stripNull(s: LineageStamp): LineageStamp {
  const out: LineageStamp = {};
  if (s.epoch) out.epoch = s.epoch;
  if (s.createdAt) out.createdAt = s.createdAt;
  return out;
}

function open(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = factory.open(name, OFFLINE_DB_VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of ['replicas', 'cache', 'conflicts'] as StoreName[]) {
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      }
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('indexeddb blocked'));
  });
}

function defaultFactory(): IDBFactory | null {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
  } catch {
    // Blocked, not missing: it may hold text from before.
    return { open: () => { throw new Error('indexeddb blocked'); } } as unknown as IDBFactory;
  }
}

/** The app-wide store. Tests construct their own with fake-indexeddb. */
export const offlineStore = new OfflineStore(defaultFactory());
