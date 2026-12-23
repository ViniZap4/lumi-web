// Reading positions (docs/SPEC-LEITURA.md §5): where a person stopped in a
// note, per note and per device.
//
// - Never in the note: no frontmatter write, no sidecar, nothing synced.
// - IndexedDB `lumi-reading`, one row per (server origin, user id, vault,
//   note), the same key as the offline replicas (`replicaID`).
// - A row holds ids and offsets (the resume anchor of §3.7), never note text.
// - Sign-out, `session.ended` and `vault.revoked` wipe rows with the
//   replicas (LGPD): offline.svelte.ts calls the wipes below.
//
// No Yjs, no model code: small enough for the entry chunk, which the
// offline coordinator imports. Without IndexedDB (private windows, tests)
// positions simply do not persist.

import { eraseKeys, replicaID, scopeKey, under, type ReplicaKey } from '../offline-store.ts';
import type { Anchor } from './model.ts';

export const READING_DB = 'lumi-reading';
const STORE = 'positions';

export interface Position {
  anchor: Anchor;
  mode: string;
  wpm: number;
  /** Epoch ms of the last save. */
  at: number;
}

interface Row extends Position {
  id: string;
  scope: string;
  vaultID: string;
}

export { localKey } from './entry.svelte.ts';

function defaultFactory(): IDBFactory | null {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
  } catch {
    return null;
  }
}

export class PositionStore {
  private db: Promise<IDBDatabase | null> | null = null;
  constructor(private factory: IDBFactory | null = defaultFactory()) {}

  private open(): Promise<IDBDatabase | null> {
    const f = this.factory;
    if (!f) return Promise.resolve(null);
    return (this.db ??= new Promise((resolve) => {
      try {
        const req = f.open(READING_DB, 1);
        req.onupgradeneeded = () => {
          const os = req.result.createObjectStore(STORE, { keyPath: 'id' });
          os.createIndex('scope', 'scope');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));
  }

  private async run<T>(mode: IDBTransactionMode, fn: (os: IDBObjectStore) => IDBRequest | void, read?: (r: IDBRequest) => T): Promise<T | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(read && req ? read(req) : null);
        tx.onerror = tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async load(k: ReplicaKey): Promise<Position | null> {
    const row = await this.run<Row | undefined>('readonly', (os) => os.get(replicaID(k)), (r) => r.result as Row | undefined);
    if (!row?.anchor) return null;
    return { anchor: row.anchor, mode: row.mode, wpm: row.wpm, at: row.at };
  }

  async save(k: ReplicaKey, p: Position): Promise<void> {
    const row: Row = { ...p, id: replicaID(k), scope: scopeKey(k.origin, k.userID), vaultID: k.vaultID };
    await this.run('readwrite', (os) => os.put(row));
  }

  async remove(k: ReplicaKey): Promise<void> {
    await this.run('readwrite', (os) => os.delete(replicaID(k)));
  }

  /** Every row of an account (sign-out, session.ended). */
  async wipeScope(scope: string): Promise<void> {
    await this.erase(`${scope}|`);
  }

  /** Every row of one book (vault.revoked). */
  async wipeVault(scope: string, vaultID: string): Promise<void> {
    await this.erase(`${scope}|${encodeURIComponent(vaultID)}|`);
  }

  /** By key, reading no row. Throws when it did not happen. */
  private async erase(prefix: string): Promise<void> {
    const db = await this.open();
    if (db) await eraseKeys(db, { [STORE]: [under(prefix)] });
    else if (this.factory) {
      this.db = null; // tried again next time
      throw new Error('indexeddb did not open');
    }
  }

  /** Boot sweep: rows of accounts that left the device (the local scope stays). */
  async sweepOrphans(known: ReadonlySet<string>): Promise<void> {
    const local = scopeKey('local', 'local');
    await this.deleteWhere((r) => r.scope !== local && !known.has(r.scope));
  }

  /** Settings → Privacidade → "Apagar histórico de leitura". */
  async clearAll(): Promise<void> {
    await this.run('readwrite', (os) => os.clear());
  }

  async deleteWhere(match: (r: Row) => boolean): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const req = tx.objectStore(STORE).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          if (match(c.value as Row)) c.delete();
          c.continue();
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  /** Close the connection (tests). */
  async close(): Promise<void> {
    const db = await this.db;
    db?.close();
    this.db = null;
  }
}

/** The app-wide store; tests construct their own with fake-indexeddb. */
export const positions = new PositionStore();
