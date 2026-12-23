// What signing out of an account here would erase (the account switcher and
// the books selector ask with it): the text that never reached the server.

import type { Account } from './accounts.svelte.ts';
import { offline, type AccountLike, type OfflineCoordinator } from './offline.svelte.ts';
import { withheldKey, type OfflineStore, type RescuedText } from './offline-store.ts';

export interface Unsent {
  items: RescuedText[];
  /** This device's storage could not be read. */
  unchecked: boolean;
  /** Notes whose text may not be offered: only how many. */
  withheld: number;
}

/** Unsent text of the live writers of a scope: what was typed a moment ago, or
 *  never stored (no IndexedDB), is not in `replicas`. */
function attachedUnsent(store: OfflineStore, scope: string): RescuedText[] {
  return [...store.attached].filter(([id]) => id.startsWith(scope + '|')).flatMap(([, set]) => [...set].flatMap((a) => a.peek?.() ?? []));
}

/** What the live sessions hold is there whether or not the storage could be
 *  read. */
export async function readUnsent(off: OfflineCoordinator, a: AccountLike): Promise<Unsent> {
  const scope = off.scopeOfAccount(a);
  // Live sessions first: their text is newer than the stored row, and
  // without storage it is the only copy.
  const items: RescuedText[] = attachedUnsent(off.store, scope);
  const live = new Set(items.map((i) => `${i.vaultID}|${i.noteID}`));
  // Waiting in the download banner: a sign-out takes it away too. Another
  // version of the note may be stored: both count.
  items.push(...off.rescues.filter((r) => r.scope === scope).flatMap((r) => r.items));
  let unchecked = false;
  const read = async (fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      unchecked = true;
      console.warn('offline: unsent text could not be read', e);
    }
  };
  // Which of them may be offered is read first: not known, nothing stored is.
  let hidden: ReadonlySet<string> | null = null;
  await read(async () => {
    const h = await off.store.withheld(scope);
    if (off.store.broken) throw new Error('indexeddb did not open');
    hidden = h;
  });
  if (hidden) await read(async () => {
    for (const r of await off.store.dirtyReplicas(scope)) {
      if (!live.has(`${r.vaultID}|${r.noteID}`)) items.push({ vaultID: r.vaultID, noteID: r.noteID, text: r.text });
    }
  });
  if (hidden) await read(async () => {
    for (const c of await off.store.listConflicts(scope)) items.push({ vaultID: c.vaultID, noteID: c.noteID, title: c.title, text: c.text });
  });
  // What is only in memory goes by what this tab knew.
  const now: ReadonlySet<string> = hidden ?? new Set(Object.entries(off.unreadable).flatMap(([k, v]) => (k.startsWith(scope + '|') ? v : [])));
  const kept = new Set(items.map(withheldKey).filter((n) => now.has(n)));
  await read(async () => void items.push(...(await import('./conv-local.ts')).convDrafts(scope)));
  return { items: items.filter((i) => !kept.has(withheldKey(i))), unchecked, withheld: kept.size };
}

export async function unsentOf(a: Account): Promise<Unsent> {
  if (!a.user_id) return { items: [], unchecked: false, withheld: 0 };
  return offline.unsentOf(a).catch(() => ({ items: [], unchecked: true, withheld: 0 }));
}

/** At the click: what there is now, not when the question came up. Storage
 *  that stopped answering leaves what the question listed, less what this tab
 *  knows to be withheld since. `again`: more goes with no copy than the
 *  question said, so it is asked again. */
export async function unsentNow(asked: Unsent & { account: Account }): Promise<Unsent & { again: boolean }> {
  const now = await unsentOf(asked.account);
  const scope = offline.scopeOfAccount(asked.account);
  const old = now.unchecked ? asked.items.filter((x) => offline.may(scope, x) && !now.items.some((i) => i.vaultID === x.vaultID && i.noteID === x.noteID && i.text === x.text)) : [];
  return { ...now, items: [...now.items, ...old], again: now.withheld > asked.withheld };
}
