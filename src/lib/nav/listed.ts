// A history is a reading log (SPEC-NAVEGACAO §1.3, LGPD): when a book is
// signed out, revoked or taken off the list, its entries leave every
// history at once, the ones a reload keeps included.

import { books } from '../books.svelte.ts';
import { NavHistory } from './history.ts';

/** sessionStorage: the primary pane's history, one key per open book. */
export const NAV_KEY = 'lumi.nav.v1:';
/** sessionStorage: the history of the screens without a pane. */
export const APP_NAV_KEY = 'lumi.nav.app.v1';

export interface GoneBooks {
  vaults: Set<string>;
  books: Set<string>;
}

/** Follows the list. A book that comes back through another account counts
 *  as gone too: that account may not read the same notes. */
export class ListedBooks {
  /** Vault id → its book, account and whether it was revoked
   *  (or its session ended by the server). */
  private seen = new Map<string, { id: string; account: string; revoked: boolean }>();
  private lost = new Set<string>();

  /** What left since the last call, or null. A revoked book is gone when it
   *  is revoked and again when it leaves the list: until then it can still
   *  be opened from there. Reactive: call in an effect. */
  update(): GoneBooks | null {
    const now = new Map(books.list.map((b) => [b.vault_id, { id: b.id, account: books.accountKeyOf(b), revoked: books.isGone(b.vault_id) }]));
    const gone: GoneBooks = { vaults: new Set(), books: new Set() };
    for (const [vault, was] of this.seen) {
      const is = now.get(vault);
      if (is?.id === was.id && is.account === was.account && (was.revoked || !is.revoked)) continue;
      gone.vaults.add(vault);
      gone.books.add(was.id);
      this.lost.add(vault);
    }
    for (const [vault, b] of now) b.revoked ? this.lost.add(vault) : this.lost.delete(vault);
    this.seen = now;
    return gone.vaults.size ? gone : null;
  }

  /** Revoked, or listed once and no longer: nothing of it is recorded. */
  isGone(vault: string): boolean {
    return this.lost.has(vault);
  }
}

/** The kept histories, of whichever book, without the entries of gone ones. */
export function pruneStored(gone: (vault: string) => boolean): void {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i)!).filter((k) => k.startsWith(NAV_KEY));
    for (const k of keys) {
      const h = gone(k.slice(NAV_KEY.length)) ? null : NavHistory.from<{ vault: string }>(JSON.parse(sessionStorage.getItem(k) ?? 'null'));
      h?.prune((e) => !gone(e.data!.vault));
      if (h?.length) sessionStorage.setItem(k, JSON.stringify(h));
      else sessionStorage.removeItem(k);
    }
  } catch {
    /* storage unavailable */
  }
}

/** The kept app history without the books of these ids. */
export function pruneStoredApp(gone: (book: string) => boolean): void {
  try {
    const h = NavHistory.from<{ kind: string; ref?: string }>(JSON.parse(sessionStorage.getItem(APP_NAV_KEY) ?? 'null'));
    h?.prune((e) => !(e.data?.kind === 'book' && gone(e.data.ref!)));
    if (h?.length) sessionStorage.setItem(APP_NAV_KEY, JSON.stringify(h));
    else sessionStorage.removeItem(APP_NAV_KEY);
  } catch {
    /* storage unavailable */
  }
}
