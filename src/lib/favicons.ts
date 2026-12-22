// Site icons before external links (SPEC-LFM §3.13 rendering note):
// the small, eager half. The renderer marks every external http(s)
// link with `data-fav="<host>"`; CSS draws a 14 px globe before it
// (app.css `[data-fav]`). Drawing a note asks for nothing: only once the
// person followed a link to that host on this device (`linkFollowed`,
// favicons-followed.ts) does the lazy pass (favicons-load.ts) ask the
// account's own server for the site's icon — `GET /api/favicons/:host`
// with the session — and swap it in as a blob: URL. The client never
// contacts the third-party site itself (privacy, CSP img-src 'self'
// data: blob:). With no open book (the anonymous public reader), or
// with "Mostrar ícones de sites nos links" off, the globe stays.

import { dropFollowed } from './account-traces.ts';
import { vaultForElement } from './attachments/host.ts';

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The host a favicon is asked for: lowercase ASCII (URL already
 *  punycodes IDNs), no port, no IP literal, at least one dot. Null for
 *  anything else (mailto:, relative, `localhost`, `10.0.0.1`, `[::1]`). */
export function faviconHost(href: string | null | undefined): string | null {
  const s = (href ?? '').trim();
  if (!/^https?:\/\//i.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  let h = u.hostname.toLowerCase();
  if (h.endsWith('.')) h = h.slice(0, -1);
  if (!h || h.length > 253 || h.startsWith('[') || /^[\d.]+$/.test(h)) return null;
  const labels = h.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  // An all-numeric TLD is an IPv4 spelling (`1.2.3.0x10` parses oddly).
  if (/^\d+$/.test(labels[labels.length - 1])) return null;
  return h;
}

let enabled = true;
let loadMod: Promise<typeof import('./favicons-load.ts')> | null = null;

/** "Mostrar ícones de sites nos links" (default on). Off: every link
 *  shows the globe (loaded icons hide via `:root[data-no-favicons]`), and
 *  the lists of followed sites are erased. */
export function setLinkFavicons(on: boolean): void {
  enabled = on;
  if (!on) {
    dropFollowed();
    if (loadMod) void loadMod.then((m) => m.forgetIcons()).catch(() => undefined);
  }
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-no-favicons', !on);
}

export function linkFaviconsEnabled(): boolean {
  return enabled;
}

/** Elements waiting for an icon. */
export const FAV_PENDING = '[data-fav]:not([data-fav-state])';

/** Fill the site icons under `root` (and `root` itself) from the open
 *  book's server, for the sites followed before. No-op without a book or with the setting off. */
export function hydrateFavicons(root: ParentNode): void {
  if (!enabled) return;
  // The server of the book the links sit in (a cross-book pane's own).
  const vaultID = vaultForElement(root instanceof Element ? root : null);
  if (!vaultID) return;
  const self = root instanceof Element && root.matches(FAV_PENDING);
  if (!self && !root.querySelector(FAV_PENDING)) return;
  loadMod ??= import('./favicons-load.ts');
  void loadMod.then((m) => m.fillFavicons(root, vaultID)).catch(() => undefined);
}

/** The person followed `href` from `from` (an element, or a book's id):
 *  from now on that site's icon is asked for in this account. */
export function linkFollowed(href: string | null | undefined, from: Element | string | null | undefined): void {
  const host = enabled ? faviconHost(href) : null;
  const vaultID = typeof from === 'string' ? from : vaultForElement(from);
  if (!host || !vaultID) return;
  loadMod ??= import('./favicons-load.ts');
  void loadMod.then((m) => m.siteFollowed(vaultID, host)).catch(() => undefined);
}

/** Links the browser itself opens (a middle click, a link chip): seen on
 *  the window, and taken only when no handler of ours took the click. */
export function watchFollowed(): () => void {
  const on = (e: MouseEvent): void => {
    if (e.button > 1) return;
    const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!a) return;
    const href = a.getAttribute('href');
    const vaultID = vaultForElement(a);
    // After every handler ran.
    setTimeout(() => {
      if (!e.defaultPrevented) linkFollowed(href, vaultID);
    });
  };
  window.addEventListener('click', on, true);
  window.addEventListener('auxclick', on, true);
  return () => {
    window.removeEventListener('click', on, true);
    window.removeEventListener('auxclick', on, true);
  };
}

/** Sign-out / book closed: revoke every icon's blob: URL. */
export function clearFavicons(): void {
  if (loadMod) void loadMod.then((m) => m.clearFaviconCache()).catch(() => undefined);
}
