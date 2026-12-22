// Site icons (lazy chunk, see favicons.ts): `GET /api/favicons/:host`
// on the open book's server with the session header, the image kept as
// a blob: URL in a small in-memory LRU. 404 (no icon, or a host the
// server refuses) is remembered for the session; 429 and network
// errors pause every lookup for a while instead of retrying in a storm.
// No icon is persisted. A host the person never followed a link to is not
// asked for at all: its element keeps the globe (favicons-followed.ts).

import { vaultClient } from './api.ts';
import { vaultForElement } from './attachments/host.ts';
import { accountOf, followedHosts, rememberFollowed } from './favicons-followed.ts';
import { FAV_PENDING, linkFaviconsEnabled } from './favicons.ts';

export const FAVICON_LRU = 256;
const MAX_INFLIGHT = 4;
const PAUSE_MS = 60_000;
const IMAGE_TYPES = /^image\/(png|x-icon|vnd\.microsoft\.icon|gif|webp|jpeg)$/i;

export type FaviconFetch = (vaultID: string, host: string, followed: boolean) => Promise<Response>;

// Without `followed=1` the server answers from its cache only; with it, it
// may contact the site. Sent at the click itself, never when drawing.
const defaultFetch: FaviconFetch = async (vaultID, host, followed) =>
  (await vaultClient(vaultID)).raw(`/api/favicons/${encodeURIComponent(host)}${followed ? '?followed=1' : ''}`);

// key = account + host → blob: URL (null = none). Map order = recency.
const cache = new Map<string, Promise<string | null>>();
let pausedUntil = 0;
let inflight = 0;
const waiting: (() => void)[] = [];

async function slot<T>(run: () => Promise<T>): Promise<T> {
  if (inflight >= MAX_INFLIGHT) await new Promise<void>((r) => waiting.push(r));
  inflight++;
  try {
    return await run();
  } finally {
    inflight--;
    waiting.shift()?.();
  }
}

function remember(key: string, p: Promise<string | null>): void {
  cache.set(key, p);
  while (cache.size > FAVICON_LRU) {
    const [old, v] = cache.entries().next().value as [string, Promise<string | null>];
    cache.delete(old);
    void v.then((u) => { if (u) URL.revokeObjectURL(u); });
  }
}

const keyOf = (vaultID: string, host: string): string => (accountOf(vaultID) ?? vaultID) + '\u0000' + host;

/** The icon of `host` as a blob: URL, or null (globe). `followed`: the
 *  person just opened a link there, so "no icon" and a pause are not final. */
export function faviconURL(vaultID: string, host: string, fetchIcon: FaviconFetch = defaultFetch, followed = false): Promise<string | null> {
  const key = keyOf(vaultID, host);
  const hit = followed ? undefined : cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  if (!followed && Date.now() < pausedUntil) return Promise.resolve(null);
  let failed = false;
  const p = slot(async () => {
    if (!followed && Date.now() < pausedUntil) throw new Error('paused');
    const res = await fetchIcon(vaultID, host, followed);
    if (res.status === 404) return null;
    if (!res.ok) {
      const after = Number(res.headers.get('Retry-After'));
      pausedUntil = Date.now() + (res.status === 429 && after > 0 ? Math.min(after, 600) * 1000 : PAUSE_MS);
      throw new Error(String(res.status));
    }
    const blob = await res.blob();
    const type = (res.headers.get('Content-Type') ?? blob.type).split(';')[0].trim();
    if (!IMAGE_TYPES.test(type) || blob.size === 0) return null;
    return URL.createObjectURL(blob.type ? blob : new Blob([blob], { type }));
  }).catch(() => {
    failed = true;
    if (Date.now() >= pausedUntil) pausedUntil = Date.now() + PAUSE_MS;
    return null;
  });
  remember(key, p);
  // Transient failures are not remembered: a later render asks again.
  void p.then(() => { if (failed && cache.get(key) === p) cache.delete(key); });
  return p;
}

/** Fill every pending `[data-fav]` under `root` (and `root`) whose site was
 *  followed before; the others stay pending, with the globe. */
export async function fillFavicons(root: ParentNode, vaultID: string, fetchIcon?: FaviconFetch): Promise<void> {
  const els = Array.from(root.querySelectorAll<HTMLElement>(FAV_PENDING));
  if (root instanceof HTMLElement && root.matches(FAV_PENDING)) els.unshift(root);
  if (!els.length) return;
  const followed = followedHosts(vaultID);
  await Promise.all(els.map(async (el) => {
    const host = el.dataset.fav ?? '';
    if (!followed.has(host)) return;
    el.dataset.favState = 'loading';
    const url = linkFaviconsEnabled() ? await faviconURL(vaultID, host, fetchIcon) : null;
    if (!url) {
      el.dataset.favState = 'none';
      return;
    }
    el.style.setProperty('--fav', `url("${url}")`);
    el.dataset.favState = 'ok';
  }));
}

/** A link to `host` was followed in this book: the links on screen that
 *  go there, in any book of the account, get its icon. */
export async function siteFollowed(vaultID: string, host: string): Promise<void> {
  if (!linkFaviconsEnabled() || !rememberFollowed(vaultID, host)) return;
  // One already here is kept; "none" is asked for again.
  if (!(await cache.get(keyOf(vaultID, host))) && !(await faviconURL(vaultID, host, defaultFetch, true))) return;
  for (const el of document.querySelectorAll<HTMLElement>('[data-fav]')) {
    const vault = el.dataset.fav === host && el.dataset.favState !== 'ok' ? vaultForElement(el) : null;
    if (!vault) continue;
    delete el.dataset.favState;
    void fillFavicons(el, vault);
  }
}

/** Site icons were turned off: what is drawn and kept goes too, so turning
 *  them on again starts from the globe. */
export function forgetIcons(): void {
  for (const el of document.querySelectorAll<HTMLElement>('[data-fav-state]')) {
    delete el.dataset.favState;
    el.style.removeProperty('--fav');
  }
  clearFaviconCache();
}

/** Revoke every blob: URL (sign-out, book closed) and forget failures. */
export function clearFaviconCache(): void {
  for (const p of cache.values()) void p.then((u) => { if (u) URL.revokeObjectURL(u); });
  cache.clear();
  pausedUntil = 0;
}
