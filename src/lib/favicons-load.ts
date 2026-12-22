// Site icons (lazy chunk, see favicons.ts). Asked for once, when the person
// follows a link: `GET /api/favicons/:host?followed=1` on the open book's
// server with the session. What comes back is kept on this device with the
// list of followed sites (favicons-followed.ts), and drawing only reads it
// there: a request while drawing would tell the server, and whoever wrote
// the note, when it was opened.

import { vaultClient } from './api.ts';
import { vaultForElement } from './attachments/host.ts';
import { accountOf, followedSites, forgetRead, ICON_TYPES, keepIcon, rememberFollowed } from './favicons-followed.ts';
import { FAV_PENDING, linkFaviconsEnabled } from './favicons.ts';

/** Larger than any icon a server sends (64 KiB). */
const MAX_BYTES = 64 << 10;

/** account + host → its kept icon and the blob: URL of it. */
const drawn = new Map<string, { icon: string; url: string }>();
const asking = new Set<string>();

const keyOf = (account: string, host: string): string => account + '\u0000' + host;

function urlOf(key: string, icon: string): string | null {
  const was = drawn.get(key);
  if (was?.icon === icon) return was.url;
  try {
    const [head, body] = icon.split(',');
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: head.slice(5, head.indexOf(';')) }));
    if (was) URL.revokeObjectURL(was.url);
    drawn.set(key, { icon, url });
    return url;
  } catch {
    return null; // not base64: the globe stays
  }
}

/** Draws the kept icons under `root` (and on `root`); the other links stay
 *  pending, with the globe. Asks for nothing. */
export function fillFavicons(root: ParentNode, vaultID: string): void {
  const els = Array.from(root.querySelectorAll<HTMLElement>(FAV_PENDING));
  if (root instanceof HTMLElement && root.matches(FAV_PENDING)) els.unshift(root);
  const account = els.length && linkFaviconsEnabled() ? accountOf(vaultID) : null;
  if (!account) return;
  const sites = followedSites(account);
  for (const el of els) {
    const host = el.dataset.fav ?? '';
    const icon = sites.get(host);
    const url = icon ? urlOf(keyOf(account, host), icon) : null;
    if (!url) continue;
    el.style.setProperty('--fav', `url("${url}")`);
    el.dataset.favState = 'ok';
  }
}

/** The answer as a `data:` URL; null for no icon, or what is not one. */
async function iconOf(res: Response): Promise<string | null> {
  if (!res.ok) return null;
  const type = (res.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  if (!ICON_TYPES.includes(type)) return null;
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return null;
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return `data:${type};base64,${btoa(s)}`;
}

/** A link to `host` was followed in this book: the links on screen that go
 *  there, in any book of the account, get its icon. */
export async function siteFollowed(vaultID: string, host: string): Promise<void> {
  const account = accountOf(vaultID);
  if (!account || !linkFaviconsEnabled() || !rememberFollowed(account, host)) return;
  const key = keyOf(account, host);
  if (!followedSites(account).get(host)) {
    if (asking.has(key)) return;
    asking.add(key);
    try {
      const icon = await iconOf(await (await vaultClient(vaultID)).raw(`/api/favicons/${encodeURIComponent(host)}?followed=1`));
      // Signed out or turned off meanwhile: the list is gone, nothing is kept.
      if (!icon || !keepIcon(account, host, icon)) return;
    } catch {
      return; // no answer: the next click asks again
    } finally {
      asking.delete(key);
    }
  }
  for (const el of document.querySelectorAll<HTMLElement>('[data-fav]')) {
    const vault = el.dataset.fav === host && el.dataset.favState !== 'ok' ? vaultForElement(el) : null;
    if (vault) fillFavicons(el, vault);
  }
}

/** Site icons were turned off: what is drawn goes too, so turning them on
 *  again starts from the globe. */
export function forgetIcons(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-fav-state]')) {
    delete el.dataset.favState;
    el.style.removeProperty('--fav');
  }
  clearFaviconCache();
}

/** Revoke every blob: URL (sign-out, book closed), and forget the list read. */
export function clearFaviconCache(): void {
  for (const d of drawn.values()) URL.revokeObjectURL(d.url);
  drawn.clear();
  forgetRead();
}
