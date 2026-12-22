// What signing out of an account here would erase (the account switcher and
// the books selector ask with it): the text that never reached the server.

import type { Account } from './accounts.svelte.ts';
import { offline } from './offline.svelte.ts';
import type { RescuedText } from './offline-store.ts';

export interface Unsent {
  items: RescuedText[];
  /** This device's storage could not be read. */
  unchecked: boolean;
  /** Notes whose text may not be offered: only how many. */
  withheld: number;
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
