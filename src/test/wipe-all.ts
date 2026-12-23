import type { OfflineStore } from '../lib/offline-store.ts';

/** An offline store as on a new browser. */
export async function wipeAll(store: OfflineStore): Promise<void> {
  // Editors still attached are stopped, as a wipe does.
  (store as unknown as { killAttached(m: () => boolean): void }).killAttached(() => true);
  const db = await store.db();
  if (db) await store.deleteWhere(db, () => true);
}
