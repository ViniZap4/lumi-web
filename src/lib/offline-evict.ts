// Keeps the offline copies under their caps, after an editor stored one. Lazy:
// when it does not load, the next time does it.

import { serverAllowed } from './fixed-server.ts';
import { done, type OfflineStore, type ReplicaRecord } from './offline-store.ts';

/**
 * LRU eviction: drop CLEAN replicas, least recently opened first,
 * until both caps hold. Never drops a dirty replica or one that is
 * open right now (`attached`). Returns the evicted ids.
 */
export async function evict(store: OfflineStore): Promise<string[]> {
  const db = await store.db();
  if (!db) return [];
  // Copies held for other servers (fixed-server build) are never dropped.
  const all = (await store.listReplicas()).filter((r) => serverAllowed(decodeURIComponent(r.scope.split('|')[0])));
  let bytes = all.reduce((s, r) => s + r.bytes, 0);
  let count = all.length;
  if (bytes <= store.maxBytes && count <= store.maxReplicas) return [];
  const victims = all
    .filter((r) => !r.dirty && !store.attached.has(r.id))
    .sort((a, b) => a.lastOpenedAt - b.lastOpenedAt);
  const out: string[] = [];
  for (const v of victims) {
    if (bytes <= store.maxBytes && count <= store.maxReplicas) break;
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
