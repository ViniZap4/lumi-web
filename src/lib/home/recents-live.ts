// Recentes from every account on this device, as one newest-first list
// (Início, and the books level's focused-book column). Reads local
// storage only; books no longer on this device are left out.

import { books } from '../books.svelte.ts';
import { accounts } from '../accounts.svelte.ts';
import { mergeRecents, readRecents, recentsStore, RECENTS_CAP, type RecentRow } from './recents.ts';

/** Every remembered recent (up to RECENTS_CAP per account), newest first. */
export function loadRecentRows(n = RECENTS_CAP * Math.max(1, accounts.list.length)): RecentRow[] {
  const alive = new Set(books.list.map((b) => books.accountKeyOf(b) + '\u0000' + b.vault_id));
  return mergeRecents(
    accounts.list.map((a) => ({ account: a.key, entries: readRecents(a.key, recentsStore(a.remember)) })),
    n,
    (vault, account) => alive.has(account + '\u0000' + vault),
  );
}
