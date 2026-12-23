// What the offline copies need at each start and never after: wipes an earlier
// page did not end (wipe-debt.ts), and rows of accounts that left the device.
// Lazy: when it does not load, the next start does it.

import type { AccountRegistry } from './accounts.svelte.ts';
import { cacheID, WITHHELD, type OfflineStore } from './offline-store.ts';
import type { OfflineCoordinator, Rescue } from './offline.svelte.ts';
import { adoptWipe, endWipe, wipeOn, wipesLeft, type WipeLeft } from './wipe-debt.ts';

/** One that began this long ago in another tab ended with it. */
const STUCK_MS = 60_000;

/** The ones to do again. One another tab is doing right now is its own. */
export const toFinish = (now = Date.now()): WipeLeft[] => wipesLeft().filter((d) => d.failed || Math.abs(now - d.at) > STUCK_MS);

async function finishWipes(off: OfflineCoordinator, accounts: AccountRegistry): Promise<void> {
  for (const left of toFinish()) {
    const { key, scope, vaultID, say } = left;
    adoptWipe(left);
    if (!wipeOn(key)) endWipe(key); // settled meanwhile
    else {
      const a = vaultID == null && accounts.list.find((x) => x.user_id && x.status === 'ok' && off.scopeOfAccount(x) === scope);
      // Signed in, and signing in would have taken the marker away: the
      // sign-out stopped before the account's row was gone.
      if (a && say === 'signed_out') await accounts.forget(a.key);
      // Any other works: it has its data back, and nothing of it goes.
      else if (a) {
        endWipe(key);
        continue;
      }
      await off.wipe(scope, vaultID, say as Rescue['reason'] | null, key, left).catch((e) => console.warn('offline: wipe not finished', e));
    }
  }
}

/** The accounts with unsent notes or conflict copies here. */
export async function unsentScopes(store: OfflineStore): Promise<Set<string>> {
  const db = await store.db();
  const out = new Set<string>();
  if (db) await store.deleteWhere(db, (r) => ((r.dirty === true || r.reason) && out.add(r.scope), false));
  return out;
}

/**
 * Drops the rows of accounts no longer on this device. Clean replicas and
 * caches go at once; dirty replicas and conflict copies wait for the account
 * until its time is `over`: ORPHAN_DIRTY_RETENTION_MS from the first start
 * without it (conv-local.ts `sweepConvLocal`), never from the last edit,
 * which another tab may still be waiting to send.
 */
export async function sweepOrphans(store: OfflineStore, knownScopes: ReadonlySet<string>, over: ReadonlySet<string> = new Set()): Promise<number> {
  const db = await store.db();
  if (!db) return 0;
  return store.deleteWhere(db, (row: any) => {
    const scope: string = row.scope ?? String(row.id).split('|').slice(0, 2).join('|');
    if (knownScopes.has(scope)) return false;
    // Which of the waiting notes may not be read waits with them.
    const waits = row.dirty === true || row.reason || String(row.id).startsWith(cacheID(scope, WITHHELD));
    return waits ? over.has(scope) : true; // `reason`: a conflict copy
  });
}

export async function sweep(off: OfflineCoordinator, accounts: AccountRegistry): Promise<void> {
  await finishWipes(off, accounts);
  const known = new Set(accounts.known.filter((a) => a.user_id).map((a) => off.scopeOfAccount(a)));
  const over = (await import('./conv-local.ts')).sweepConvLocal(known, undefined, await unsentScopes(off.store));
  await sweepOrphans(off.store, known, over);
  await (await import('./reading/positions.ts')).positions.sweepOrphans(known);
  await (await import('./projects2/index-store.ts')).issueIndex.sweepOrphans(known);
}
