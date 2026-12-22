// The sites a person followed a link to, on this device, and the icon each
// one's server answered with then (favicons.ts). A link with a host of its
// own would tell whoever wrote it when the note was first opened, so an icon
// is asked for only by the click, and drawn only from here.
//
// Exact host names, newest first, at most FOLLOWED_CAP; icons as `data:` URLs
// of at most ICONS_CAP characters in all, the oldest going first. Per
// account, in one entry: what erases the list erases the icons. A "don't
// remember me" account keeps them in the tab. Gone at sign-out, when the
// server ends the session and when site icons are turned off
// (account-traces.ts).

import { FOLLOWED_KEY, readers } from './account-traces.ts';
import { faviconHost } from './favicons.ts';

export const FOLLOWED_CAP = 256;
export const ICONS_CAP = 400_000;
/** Raster only: an SVG is a document. */
export const ICON_TYPES = ['image/png', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/gif', 'image/webp', 'image/jpeg'];

const ICON = /^data:([a-z./-]+);base64,[A-Za-z0-9+/]+={0,2}$/;

/** host → its icon, or null (the globe). Newest first. */
type Sites = Map<string, string | null>;

/** The account a book is read with here; null once the book is gone. */
export const accountOf = (vaultID: string): string | null => readers.accountOf(vaultID);

const storageOf = (account: string): Storage => (readers.remembers(account) ? localStorage : sessionStorage);

/** The last entry read: a note with links draws many times. */
let last: { raw: string; sites: Sites } | null = null;

/** Nothing read stays in memory. */
export function forgetRead(): void {
  last = null;
}

/** The sites followed in this account. Read only. */
export function followedSites(account: string): ReadonlyMap<string, string | null> {
  try {
    const raw = storageOf(account).getItem(FOLLOWED_KEY + account) ?? '[]';
    if (last?.raw === raw) return last.sites;
    const list: unknown = JSON.parse(raw);
    const sites: Sites = new Map();
    for (const e of Array.isArray(list) ? list : []) {
      const [host, icon] = (Array.isArray(e) ? e : [e]) as unknown[];
      if (typeof host !== 'string' || faviconHost('https://' + host) !== host || sites.size >= FOLLOWED_CAP) continue;
      const type = typeof icon === 'string' ? ICON.exec(icon)?.[1] : undefined;
      sites.set(host, type && ICON_TYPES.includes(type) ? (icon as string) : null);
    }
    last = { raw, sites };
    return sites;
  } catch {
    return new Map();
  }
}

function write(account: string, sites: Sites): boolean {
  let room = ICONS_CAP;
  const list = [...sites].slice(0, FOLLOWED_CAP).map(([host, icon]) => {
    if (!icon || icon.length > room) return host;
    room -= icon.length;
    return [host, icon];
  });
  const s = storageOf(account);
  const key = FOLLOWED_KEY + account;
  for (const v of [list, [...sites.keys()].slice(0, FOLLOWED_CAP)]) {
    try {
      s.setItem(key, JSON.stringify(v));
      return true;
    } catch {
      /* quota: once more without the icons */
    }
  }
  return false; // blocked storage: the globe stays
}

/** A link to `host` was followed. False: nothing was kept. */
export function rememberFollowed(account: string, host: string): boolean {
  const was = followedSites(account);
  return write(account, new Map([[host, was.get(host) ?? null], ...[...was].filter(([h]) => h !== host)]));
}

/** The icon of a followed site came back. False: the site is not in the
 *  list any more. */
export function keepIcon(account: string, host: string, icon: string): boolean {
  const sites = new Map(followedSites(account));
  return ICON.test(icon) && sites.has(host) && write(account, sites.set(host, icon));
}
