// The sites a person followed a link to, on this device (favicons.ts).
// Asking for a site's icon makes the server contact that host when it has
// no icon of it, so a link with a host of its own would tell whoever wrote
// it when the note was first opened. Only a host in this list is asked for:
// following the link already contacted it.
//
// Exact host names, newest first, at most FOLLOWED_CAP. Per account, never
// sent anywhere. A "don't remember me" account keeps them in the tab. Gone
// at sign-out and when the server ends the session (forget-book.ts).

import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import { faviconHost } from './favicons.ts';

/** Storage key prefix; the account key (`<server_url>#<username>`) follows. */
export const FOLLOWED_KEY = 'lumi.followed.v1:';
export const FOLLOWED_CAP = 256;

/** The account a book is read with here; null once the book is gone. */
function accountOf(vaultID: string): string | null {
  const b = books.bookForVault(vaultID);
  return b && !books.isGone(vaultID) ? books.accountKeyOf(b) : null;
}

function read(account: string): string[] {
  try {
    const s = accounts.get(account)?.remember ? localStorage : sessionStorage;
    const raw: unknown = JSON.parse(s.getItem(FOLLOWED_KEY + account) ?? '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((h): h is string => typeof h === 'string' && faviconHost('https://' + h) === h).slice(0, FOLLOWED_CAP);
  } catch {
    return [];
  }
}

/** The hosts whose icon may be asked for from this book's server. */
export function followedHosts(vaultID: string): ReadonlySet<string> {
  const account = accountOf(vaultID);
  return new Set(account ? read(account) : []);
}

/** A link to `host` was followed in this book. False: nothing was kept. */
export function rememberFollowed(vaultID: string, host: string): boolean {
  const account = accountOf(vaultID);
  if (!account) return false;
  try {
    const s = accounts.get(account)?.remember ? localStorage : sessionStorage;
    s.setItem(FOLLOWED_KEY + account, JSON.stringify([host, ...read(account).filter((h) => h !== host)].slice(0, FOLLOWED_CAP)));
    return true;
  } catch {
    return false; // quota, blocked storage: the globe stays
  }
}
