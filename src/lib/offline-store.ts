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
import { serverAllowed } from './fixed-server.ts';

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

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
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
  private dbp: Promise<IDBDatabase> | null;
  readonly attached = new Map<string, Set<AttachedReplica>>();
  readonly maxBytes: number;
  readonly maxReplicas: number;
  private now: () => number;
  /** Scopes wiped in this page: writes for them are refused (a late
   *  debounced save must not resurrect a wiped replica). Cleared when
   *  the account signs in again (`allowScope`). */
  private wiped = new Set<string>();
  private listeners = new Set<(scope: string, vaultID: string | null) => void>();

  constructor(factory: IDBFactory | null, opts: OfflineStoreOptions = {}, name = OFFLINE_DB) {
    this.maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    this.maxReplicas = opts.maxReplicas ?? DEFAULT_MAX_REPLICAS;
    this.now = opts.now ?? Date.now;
    this.dbp = factory ? open(factory, name) : null;
    // A failed open (private mode, disabled storage) degrades to "no
    // offline persistence", never to an error in the UI.
    this.dbp?.catch(() => {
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
   *  note never drop each other's edits. Returns the written row. */
  async saveReplica(k: ReplicaKey, w: ReplicaWrite): Promise<ReplicaRecord | null> {
    const scope = scopeKey(k.origin, k.userID);
    if (this.wiped.has(scope)) return null;
    const db = await this.db();
    if (!db) return null;
    const id = replicaID(k);
    const tx = db.transaction('replicas', 'readwrite');
    const os = tx.objectStore('replicas');
    let written: ReplicaRecord | null = null;
    const get = os.get(id);
    get.onsuccess = () => {
      const stored = (get.result as ReplicaRecord | undefined) ?? null;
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
      os.put(written);
    };
    await done(tx);
    this.emit(scope, k.vaultID);
    return written;
  }

  async deleteReplica(k: ReplicaKey): Promise<void> {
    const db = await this.db();
    if (!db) return;
    const tx = db.transaction('replicas', 'readwrite');
    tx.objectStore('replicas').delete(replicaID(k));
    await done(tx);
    this.emit(scopeKey(k.origin, k.userID), k.vaultID);
  }

  /** Deletes the row unless it holds unsent edits, in one transaction (an
   *  edit stored a moment ago is seen). True: nothing is stored any more. */
  deleteClean(k: ReplicaKey): Promise<boolean> {
    return this.deleteIf(k, (r) => !r.dirty);
  }

  /** The same for a row `may` lets go. */
  async deleteIf(k: ReplicaKey, may: (r: ReplicaRecord) => boolean): Promise<boolean> {
    const db = await this.db();
    if (!db) return true;
    const tx = db.transaction('replicas', 'readwrite');
    const os = tx.objectStore('replicas');
    const rec = (await req(os.get(replicaID(k)))) as ReplicaRecord | undefined;
    const goes = !rec || may(rec);
    if (rec && goes) os.delete(replicaID(k));
    await done(tx);
    if (rec && goes) this.emit(scopeKey(k.origin, k.userID), k.vaultID);
    return goes;
  }

  async listReplicas(scope?: string, vaultID?: string): Promise<ReplicaRecord[]> {
    const db = await this.db();
    if (!db) return [];
    const all = (await req(db.transaction('replicas').objectStore('replicas').getAll())) as ReplicaRecord[];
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
    if (this.wiped.has(scope) || !(seq > 0)) return;
    const db = await this.db();
    if (!db) return;
    const id = cacheID(scope, `seen:${vaultID}`);
    const tx = db.transaction('cache', 'readwrite');
    const os = tx.objectStore('cache');
    const get = os.get(id);
    get.onsuccess = () => {
      const was = ((get.result as { value?: Record<string, number> } | undefined)?.value ?? {}) as Record<string, number>;
      const value = { ...was };
      let changed = false;
      for (const n of notes) {
        const next = clamp ? seq : Math.max(value[n] ?? 0, seq);
        if (next !== value[n]) changed = !!(value[n] = next);
      }
      if (changed) os.put({ id, scope, at: this.now(), value });
    };
    await done(tx);
  }

  async seen(scope: string, vaultID: string): Promise<Record<string, number>> {
    const v = (await this.getCache<Record<string, number>>(scope, `seen:${vaultID}`))?.value;
    return v && typeof v === 'object' ? v : {};
  }

  /** Notes the server refuses and nothing explains (CRDT-CLIENT-PROTOCOL
   *  §12.6.1): their stored text is not shown, copied, exported or sent. Kept
   *  apart from the replica, which other tabs write. Listed again: `back`.
   *  Either way the server answered: none of them is `unsure` any more. */
  async markWithheld(scope: string, vaultID: string, add: Iterable<string>, back: Iterable<string> = []): Promise<boolean> {
    if (this.wiped.has(scope)) return false;
    const db = await this.db();
    if (!db) return false;
    const id = cacheID(scope, `${WITHHELD}${vaultID}`);
    const tx = db.transaction('cache', 'readwrite');
    const os = tx.objectStore('cache');
    let changed = false;
    const get = os.get(id);
    get.onsuccess = () => {
      const was = withheldIn(get.result);
      const now = new Set(was);
      for (const n of back) now.delete(n);
      for (const n of add) now.add(n);
      changed = now.size !== was.length || was.some((n) => !now.has(n));
      if (!changed) return;
      if (now.size) os.put({ id, scope, at: this.now(), value: [...now] });
      else os.delete(id);
    };
    const known = new Set([...add, ...back]);
    this.editUnsure(os, scope, vaultID, (was) => was.filter((n) => !known.has(n.noteID)));
    await done(tx);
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

  /** One withheld for a reason stays so. */
  async markUnsure(scope: string, vaultID: string, notes: readonly UnsureNote[]): Promise<void> {
    if (!notes.length || this.wiped.has(scope)) return;
    const db = await this.db();
    if (!db) return;
    const id = cacheID(scope, `${WITHHELD}${vaultID}`);
    const tx = db.transaction('cache', 'readwrite');
    const os = tx.objectStore('cache');
    const get = os.get(id);
    const debt = os.get(cacheID(scope, `rules:${vaultID}`));
    debt.onsuccess = () => {
      const held = new Set(withheldIn(get.result));
      this.editUnsure(os, scope, vaultID, (was) => {
        const now = new Map(was.map((n) => [n.noteID, n]));
        for (const n of notes) {
          const old = now.get(n.noteID);
          // A list from before a rule change that ends after it.
          if (debtIn(debt.result) || (held.has(n.noteID) && !old)) continue;
          now.set(n.noteID, { ...n, ...old, ...((n.behind || old?.behind) && { behind: true }), ...((n.asked || old?.asked) && { asked: true }) });
        }
        return [...now.values()];
      });
      os.put({ id, scope, at: this.now(), value: [...new Set([...held, ...notes.map((n) => n.noteID)])] });
    };
    await done(tx);
    this.emit(scope, vaultID);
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

  /**
   * LRU eviction: drop CLEAN replicas, least recently opened first,
   * until both caps hold. Never drops a dirty replica or one that is
   * open right now (`attached`). Returns the evicted ids.
   */
  async evict(): Promise<string[]> {
    const db = await this.db();
    if (!db) return [];
    // Copies held for other servers (fixed-server build) are never dropped.
    const all = (await this.listReplicas()).filter((r) => serverAllowed(decodeURIComponent(r.scope.split('|')[0])));
    let bytes = all.reduce((s, r) => s + r.bytes, 0);
    let count = all.length;
    if (bytes <= this.maxBytes && count <= this.maxReplicas) return [];
    const victims = all
      .filter((r) => !r.dirty && !this.attached.has(r.id))
      .sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);
    const out: string[] = [];
    for (const v of victims) {
      if (bytes <= this.maxBytes && count <= this.maxReplicas) break;
      out.push(v.id);
      bytes -= v.bytes;
      count--;
    }
    if (!out.length) return out;
    const tx = db.transaction('replicas', 'readwrite');
    const os = tx.objectStore('replicas');
    // Re-check inside the transaction: a concurrent write may have made
    // a victim dirty since we listed it.
    for (const id of out) {
      const g = os.get(id);
      g.onsuccess = () => {
        const r = g.result as ReplicaRecord | undefined;
        if (r && !r.dirty) os.delete(id);
      };
    }
    await done(tx);
    return out;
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

  /** Unsent text of the live writers of a scope: what was typed a moment
   *  ago, or never stored (no IndexedDB), is not in `replicas`. */
  attachedUnsent(scope: string): RescuedText[] {
    const out: RescuedText[] = [];
    for (const [id, set] of this.attached) {
      if (!id.startsWith(scope + '|')) continue;
      for (const a of set) {
        const r = a.peek?.();
        if (r) out.push(r);
      }
    }
    return out;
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
   *  read still erases. `kept`: how many notes it may not offer. */
  private async offered(scope: string, vaultID: string | undefined, live: RescuedText[], kept?: (notes: number) => void): Promise<RescuedText[]> {
    try {
      const withheld = await this.withheld(scope, vaultID);
      const items = [...live];
      for (const r of await this.dirtyReplicas(scope, vaultID)) {
        if (!live.some((x) => x.vaultID === r.vaultID && x.noteID === r.noteID)) items.push({ vaultID: r.vaultID, noteID: r.noteID, text: r.text });
      }
      for (const c of await this.listConflicts(scope, vaultID)) items.push({ vaultID: c.vaultID, noteID: c.noteID, title: c.title, text: c.text });
      kept?.(new Set(items.map(withheldKey).filter((k) => withheld.has(k))).size);
      return items.filter((i) => !withheld.has(withheldKey(i)));
    } catch (e) {
      console.warn('offline: unsent text not offered, its rows could not be read', e);
      return [];
    }
  }

  /**
   * Remove everything of one account (sign-out, session.ended). Returns
   * the text of every replica that still had unsent edits — the caller
   * offers it for export; it is NOT written anywhere.
   */
  async wipeScope(scope: string, kept?: (notes: number) => void): Promise<RescuedText[]> {
    this.wiped.add(scope);
    const rescued = this.killAttached((id) => id.startsWith(scope + '|'));
    const db = await this.db();
    if (!db) return rescued;
    const out = await this.offered(scope, undefined, rescued, kept);
    await this.deleteWhere(db, (row: { scope?: string; id: string }) => row.scope === scope || row.id.startsWith(scope + '|'));
    this.emit(scope, null);
    return out;
  }

  /** Remove one book of one account (vault.revoked). */
  async wipeVault(scope: string, vaultID: string): Promise<RescuedText[]> {
    const prefix = `${scope}|${encodeURIComponent(vaultID)}|`;
    const rescued = this.killAttached((id) => id.startsWith(prefix));
    const db = await this.db();
    if (!db) return rescued;
    const out = await this.offered(scope, vaultID, rescued);
    const caches = ['notes', 'seen', 'lacking', 'withheld', 'unsure', 'rules'].map((c) => cacheID(scope, `${c}:${vaultID}`));
    await this.deleteWhere(
      db,
      (row: { scope?: string; vaultID?: string; id: string }) =>
        (row.scope === scope && row.vaultID === vaultID) || caches.includes(row.id),
    );
    this.emit(scope, vaultID);
    return out;
  }

  /**
   * Boot sweep: drop rows of accounts no longer on this device. Clean
   * replicas and caches go at once; dirty replicas and conflict copies
   * wait for the account until its time is `over`: ORPHAN_DIRTY_RETENTION_MS
   * from the first start without it (conv-local.ts `sweepConvLocal`), never
   * from the last edit, which another tab may still be waiting to send.
   */
  async sweepOrphans(knownScopes: ReadonlySet<string>, over: ReadonlySet<string> = new Set()): Promise<number> {
    const db = await this.db();
    if (!db) return 0;
    return this.deleteWhere(db, (row: any) => {
      const scope: string = row.scope ?? String(row.id).split('|').slice(0, 2).join('|');
      if (knownScopes.has(scope)) return false;
      // Which of the waiting notes may not be read waits with them.
      const waits = row.dirty === true || row.reason || String(row.id).startsWith(cacheID(scope, WITHHELD));
      return waits ? over.has(scope) : true; // `reason`: a conflict copy
    });
  }

  /** The accounts with unsent notes or conflict copies here. */
  async unsentScopes(): Promise<Set<string>> {
    const db = await this.db();
    const out = new Set<string>();
    if (db) await this.deleteWhere(db, (r) => ((r.dirty === true || r.reason) && out.add(r.scope), false));
    return out;
  }

  /** Drop everything (tests, "erase this device"). */
  async wipeAll(): Promise<void> {
    this.killAttached(() => true);
    const db = await this.db();
    if (!db) return;
    await this.deleteWhere(db, () => true);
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
    if (this.wiped.has(scope)) return;
    const db = await this.db();
    if (!db) return;
    const tx = db.transaction('cache', 'readwrite');
    tx.objectStore('cache').put({ id: cacheID(scope, name), scope, at: this.now(), value });
    await done(tx);
  }

  /** Several cache rows of an account, read and written in one transaction.
   *  False: there is no storage, or the account left. */
  async editCache(scope: string, run: (os: IDBObjectStore) => void): Promise<boolean> {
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
    const db = this.wiped.has(scope) ? null : await this.db();
    if (!db) return null;
    const id = cacheID(scope, name);
    const tx = db.transaction('cache', 'readwrite');
    const os = tx.objectStore('cache');
    let now: T | null = null;
    const get = os.get(id);
    get.onsuccess = () => {
      const was = (get.result as { value: T } | undefined)?.value ?? null;
      now = next(was);
      if (now === null) os.delete(id);
      else if (now !== was) os.put({ id, scope, at: this.now(), value: now });
    };
    await done(tx);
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

  async addConflict(c: Omit<ConflictCopy, 'id' | 'at'> & { at?: number }): Promise<ConflictCopy | null> {
    const db = await this.db();
    if (!db) return null;
    const at = c.at ?? this.now();
    const row: ConflictCopy = {
      ...c,
      at,
      id: `${c.scope}|${encodeURIComponent(c.vaultID)}|${encodeURIComponent(c.noteID)}|${at}|${Math.random().toString(36).slice(2, 8)}`,
    };
    const tx = db.transaction('conflicts', 'readwrite');
    tx.objectStore('conflicts').put(row);
    await done(tx);
    return row;
  }

  async listConflicts(scope: string, vaultID?: string, noteID?: string): Promise<ConflictCopy[]> {
    const db = await this.db();
    if (!db) return [];
    const all = (await req(db.transaction('conflicts').objectStore('conflicts').getAll())) as ConflictCopy[];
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
    return null;
  }
}

/** The app-wide store. Tests construct their own with fake-indexeddb. */
export const offlineStore = new OfflineStore(defaultFactory());
