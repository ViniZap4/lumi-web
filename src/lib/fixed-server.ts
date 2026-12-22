// The fixed-server build (LUMI-365): `VITE_LUMI_SERVER_LOCKED=true` ties
// this lumi to the one server in VITE_LUMI_SERVER_URL. Both are build-time
// constants (src/build/server-config.ts checks them), so the branches of
// the other mode drop out of each bundle.
//
// The rule is enforced below the UI: ApiClient, the feed, the SSO start and
// the account registry refuse any other server, whatever named it (a link,
// an SSO return, a stored account).

import { canonicalServerUrl } from './server-url-core.ts';

export const SERVER_LOCKED: boolean = import.meta.env.VITE_LUMI_SERVER_LOCKED === 'true';

const canonical = (url: string): string | null => {
  const r = canonicalServerUrl(url);
  return 'url' in r ? r.url : null;
};

/** The only server a locked build talks to; null when nothing is fixed.
 *  An unusable value (the build refuses it) allows no server at all. */
export const FIXED_SERVER: string | null = SERVER_LOCKED
  ? canonical((import.meta.env.VITE_LUMI_SERVER_URL as string | undefined) ?? '')
  : null;

/** May this app talk to `url`? Always true without the lock. */
export function serverAllowed(url: string): boolean {
  return !SERVER_LOCKED || (FIXED_SERVER !== null && canonical(url) === FIXED_SERVER);
}

/** `user @ host` in account rows; only the user when there is one server. */
export function accountAt(username: string, label: string, sep = ' @ '): string {
  return SERVER_LOCKED ? username : username + sep + label;
}

const SERVER_PARAMS = ['server', 'server_url', 'api', 'api_url'];

/**
 * A link that names another server (`?server=…`, in the query or in the
 * hash's own query). Returns the address without what must not run here
 * (the server, its invite and the book link), or null when the link is
 * fine. An address nobody can read counts as another server.
 */
export function otherServerLink(href: string): string | null {
  if (!SERVER_LOCKED) return null;
  const u = new URL(href);
  const h = u.hash.indexOf('?');
  const named = [u.searchParams, new URLSearchParams(h < 0 ? '' : u.hash.slice(h + 1))]
    .flatMap((q) => SERVER_PARAMS.flatMap((k) => q.getAll(k)));
  if (named.every(serverAllowed)) return null;
  for (const k of [...SERVER_PARAMS, 'invite']) u.searchParams.delete(k);
  return u.pathname + u.search;
}
