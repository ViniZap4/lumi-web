// The persistent issue index (SPEC-PROJECTS-V2 §3.5, web): IndexedDB
// `lumi-index`, one record per indexed note keyed like the replicas
// (server origin, user, vault) plus one `head` record per book. It holds
// the frontmatter rows the executor sent, never a body. LGPD: sign-out,
// `session.ended`, `vault.revoked` and the boot sweep wipe it with the
// replicas (offline.svelte.ts calls the wipes below); rows named in
// `removed` are deleted, never tombstoned. Small and dependency-free so the
// entry chunk can import the wipes lazily. Without IndexedDB (private
// windows, tests) the index just does not persist.

import { eraseKeys, scopeKey, under } from '../offline-store.ts';
import type { Row } from './types.ts';

export const INDEX_DB = 'lumi-index';
const STORE = 'rows';
const META = '\u0000head';

interface Rec {
  rid: string;
  scope: string;
  vaultID: string;
  /** `scope|vault`: the book's records, read with one index lookup. */
  sv: string;
  /** The row (absent on the head record). */
  row?: Row;
  head?: number | string | null;
  schema?: number | string | null;
}

export interface IndexSnapshot {
  head: number | string | null;
  /** The executor's `index_schema` the rows were built under. */
  schema: number | string | null;
  rows: Row[];
}

function defaultFactory(): IDBFactory | null {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB ? indexedDB : null;
  } catch {
    return null;
  }
}

/** The stable id of a row inside its book (the executor's note id, else the path). */
export const rowKey = (r: Row): string => r.id ?? r.path;

export class IssueIndexStore {
  private db: Promise<IDBDatabase | null> | null = null;
  constructor(private factory: IDBFactory | null = defaultFactory()) {}

  private open(): Promise<IDBDatabase | null> {
    const f = this.factory;
    if (!f) return Promise.resolve(null);
    return (this.db ??= new Promise((resolve) => {
      try {
        const req = f.open(INDEX_DB, 1);
        req.onupgradeneeded = () => {
          const os = req.result.createObjectStore(STORE, { keyPath: 'rid' });
          os.createIndex('scope', 'scope');
          os.createIndex('sv', 'sv');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }));
  }

  /** Ids need no escaping here: a book's is a UUID the server makes, and the
   *  row's comes last. */
  private rid(scope: string, vaultID: string, id: string): string {
    return `${scope}|${vaultID}|${id}`;
  }

  /** The persisted rows and head of a book, or null. */
  async load(scope: string, vaultID: string): Promise<IndexSnapshot | null> {
    const db = await this.open();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const prefix = `${scope}|${vaultID}|`;
        const req = tx.objectStore(STORE).index('sv').getAll(`${scope}|${vaultID}`);
        tx.oncomplete = () => {
          const recs = (req.result ?? []) as Rec[];
          const meta = recs.find((r) => r.rid === prefix + META);
          if (!meta) return resolve(null);
          resolve({ head: meta.head ?? null, schema: meta.schema ?? null, rows: recs.filter((r) => r.row).map((r) => r.row as Row) });
        };
        tx.onerror = tx.onabort = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  /** Upserts `rows`, deletes `removed` ids and stores the new head, in one transaction. */
  async apply(scope: string, vaultID: string, d: { rows: readonly Row[]; removed?: readonly string[]; head: number | string | null; schema?: number | string | null; replace?: boolean }): Promise<void> {
    const db = await this.open();
    if (!db) return;
    if (d.replace) await this.wipeVault(scope, vaultID).catch(() => {});
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const os = tx.objectStore(STORE);
        for (const id of d.removed ?? []) os.delete(this.rid(scope, vaultID, id));
        for (const row of d.rows) os.put({ rid: this.rid(scope, vaultID, rowKey(row)), scope, vaultID, sv: `${scope}|${vaultID}`, row } satisfies Rec);
        os.put({ rid: this.rid(scope, vaultID, META), scope, vaultID, sv: `${scope}|${vaultID}`, head: d.head, schema: d.schema ?? null } satisfies Rec);
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  /** Every record of an account (sign-out, session.ended, account removal). */
  async wipeScope(scope: string): Promise<void> {
    await this.erase(`${scope}|`);
  }

  /** Every record of one book (vault.revoked). */
  async wipeVault(scope: string, vaultID: string): Promise<void> {
    await this.erase(`${scope}|${vaultID}|`);
  }

  /** The account may not read these notes (now). */
  async dropNotes(scope: string, vaultID: string, noteIDs: readonly string[]): Promise<void> {
    await this.deleteWhere((r) => r.scope === scope && r.vaultID === vaultID && !!r.row?.id && noteIDs.includes(r.row.id));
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

  /** Boot sweep: records of accounts that left the device. */
  async sweepOrphans(known: ReadonlySet<string>): Promise<void> {
    const local = scopeKey('local', 'local');
    await this.deleteWhere((r) => r.scope !== local && !known.has(r.scope));
  }

  async deleteWhere(match: (r: Rec) => boolean): Promise<void> {
    const db = await this.open();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        const req = tx.objectStore(STORE).openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          if (match(c.value as Rec)) c.delete();
          c.continue();
        };
        tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async close(): Promise<void> {
    const db = await this.db;
    db?.close();
    this.db = null;
  }
}

/** The app-wide store; tests construct their own with fake-indexeddb. */
export const issueIndex = new IssueIndexStore();
