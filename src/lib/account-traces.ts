// Two lists an account keeps in this browser under its own key, and how
// they leave it at once. forget-book.ts cleans the rest, but it is a lazy
// chunk: a tab closed before it loads would keep these, and the next
// sign-in of the same account would find them. Eager, so small.

/** The last notes opened (home/recents.ts). */
export const RECENTS_KEY = 'lumi.recents.v1:';
/** The sites followed, with their icons (favicons-followed.ts). */
export const FOLLOWED_KEY = 'lumi.followed.v1:';

/** The account a book is read with here (null: none, or the book is gone),
 *  and whether it is remembered. books.svelte.ts tells: the icons' lazy
 *  chunk is also the public reader's, and importing the books there would
 *  cut them, and what they use, out of the app's own chunk. */
export interface Readers {
  accountOf(vaultID: string): string | null;
  remembers(account: string): boolean;
}
export let readers: Readers = { accountOf: () => null, remembers: () => false };
export function setReaders(r: Readers): void {
  readers = r;
}

function drop(name: 'localStorage' | 'sessionStorage', which: (key: string) => boolean): void {
  try {
    const s = globalThis[name];
    for (const k of Array.from({ length: s.length }, (_, i) => s.key(i) ?? '')) if (which(k)) s.removeItem(k);
  } catch {
    /* blocked storage */
  }
}

/** An account left this browser, or the server ended its session. */
export function dropTraces(account: string): void {
  const own = (k: string) => k === RECENTS_KEY + account || k === FOLLOWED_KEY + account;
  drop('localStorage', own);
  drop('sessionStorage', own);
}

/** An account signed in: what it kept while it was (not) remembered goes
 *  from the storage it does not use now. */
export function dropOtherTraces(account: string, remember: boolean): void {
  drop(remember ? 'sessionStorage' : 'localStorage', (k) => k === RECENTS_KEY + account || k === FOLLOWED_KEY + account);
}

/** Site icons were turned off: no account keeps its list. */
export function dropFollowed(): void {
  drop('localStorage', (k) => k.startsWith(FOLLOWED_KEY));
  drop('sessionStorage', (k) => k.startsWith(FOLLOWED_KEY));
}
