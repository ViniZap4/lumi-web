// Single sign-on on the web (SPEC-ENTERPRISE §9.2, §9.3). Lazy chunk:
// loaded only by the login view (providers) and at boot when the URL
// fragment carries an SSO result.
//
// 1. The app makes a PKCE verifier v (43 chars, base64url of 32 random
//    bytes), keeps it in sessionStorage (this tab only, 10 minutes) and
//    navigates to GET /api/auth/sso/:id/start?client=web&challenge=S256(v)
//    &return_to=<this origin>/.
// 2. The server answers back to return_to with the result in the
//    FRAGMENT (never the query, never sent to a server): `#sso=<code>`,
//    `#sso_error=<code>`, `#sso_pending=<code>[&need=link|mfa]` or, for an
//    account with a lumi factor, `#sso_mfa=<mfa_token>&sso_methods=totp,…`
//    (the code goes to POST /api/auth/sso/mfa, which answers a handoff).
// 3. The app clears the fragment at once, then redeems the code with v
//    (POST /api/auth/device-links/redeem). The verifier never leaves the
//    app before that call; the code alone is useless (T12, T13).

import { ApiError } from './types.ts';
import { serverAllowed } from './fixed-server.ts';

const STORE_KEY = 'lumi.sso.pending';
const TTL_MS = 10 * 60 * 1000;

export interface PendingSso {
  serverUrl: string;
  provider: string;
  verifier: string;
  remember: boolean;
  publicKey: string | null;
  /** The provider's name when the server does not list it in public:
   *  remembered on this device once the sign-in is done (sso-used.ts). */
  name?: string;
  at: number;
}

export type SsoFragment =
  | { kind: 'code'; code: string }
  | { kind: 'error'; code: string }
  | { kind: 'pending'; code: string; need: 'link' | 'mfa' }
  | { kind: 'mfa'; code: string; methods: string[] }
  | { kind: 'linked' };

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A PKCE verifier (RFC 7636: 43–128 unreserved chars) and its S256 challenge. */
export async function pkcePair(c: Crypto = globalThis.crypto): Promise<{ verifier: string; challenge: string }> {
  const raw = new Uint8Array(32);
  c.getRandomValues(raw);
  const verifier = b64url(raw);
  const digest = await c.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

/** The `return_to` this app sends: its own origin plus `/` (§9.3). */
export function returnTo(origin: string = location.origin): string {
  return `${origin}/`;
}

export function startURL(serverUrl: string, providerID: string, challenge: string, origin?: string): string {
  const q = new URLSearchParams({ client: 'web', challenge, return_to: returnTo(origin) });
  return `${serverUrl.replace(/\/+$/, '')}/api/auth/sso/${encodeURIComponent(providerID)}/start?${q.toString()}`;
}

/** Begin a sign-in: keep the verifier for this tab, leave for the IdP. */
export async function startSso(
  p: Omit<PendingSso, 'verifier' | 'at'>,
  deps: { storage?: Storage; navigate?: (url: string) => void; crypto?: Crypto; origin?: string; now?: () => number } = {},
): Promise<void> {
  if (!serverAllowed(p.serverUrl)) throw new ApiError(0, { error: 'other_server' });
  const { verifier, challenge } = await pkcePair(deps.crypto);
  const storage = deps.storage ?? sessionStorage;
  const pending: PendingSso = { ...p, verifier, at: (deps.now ?? Date.now)() };
  storage.setItem(STORE_KEY, JSON.stringify(pending));
  (deps.navigate ?? ((u: string) => location.assign(u)))(startURL(p.serverUrl, p.provider, challenge, deps.origin));
}

/** The SSO result in a URL fragment, or null when there is none. */
export function parseSsoFragment(hash: string): SsoFragment | null {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!/^sso(_error|_pending|_linked|_mfa)?=/.test(h)) return null;
  const q = new URLSearchParams(h);
  const clean = (v: string | null) => (v && /^[A-Za-z0-9._~-]{1,512}$/.test(v) ? v : null);
  const code = clean(q.get('sso'));
  if (code) return { kind: 'code', code };
  const mfa = clean(q.get('sso_mfa'));
  if (mfa) {
    const methods = (q.get('sso_methods') ?? '').split(',').filter((m) => m === 'totp' || m === 'recovery');
    return { kind: 'mfa', code: mfa, methods: methods.length ? methods : ['totp', 'recovery'] };
  }
  const err = clean(q.get('sso_error'));
  const pend = clean(q.get('sso_pending'));
  // `#sso_error=link_confirm_required&sso_pending=<t>` (or mfa_required):
  // the person proves the local password (or a factor) to finish.
  if (pend) {
    const need = q.get('need') === 'mfa' || err === 'mfa_required' ? 'mfa' : 'link';
    return { kind: 'pending', code: pend, need };
  }
  if (err) return { kind: 'error', code: err };
  if (q.get('sso_linked') === '1') return { kind: 'linked' };
  return null;
}

/** Take (and forget) this tab's pending sign-in; null when missing or stale. */
export function takePending(storage: Storage = sessionStorage, now: number = Date.now()): PendingSso | null {
  let raw: string | null = null;
  try {
    raw = storage.getItem(STORE_KEY);
    storage.removeItem(STORE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as PendingSso;
    if (typeof p.verifier !== 'string' || typeof p.serverUrl !== 'string' || now - p.at > TTL_MS || now < p.at) return null;
    return p;
  } catch {
    return null;
  }
}

/** Peek without consuming (the pending prompt keeps it until it finishes). */
export function peekPending(storage: Storage = sessionStorage, now: number = Date.now()): PendingSso | null {
  try {
    const raw = storage.getItem(STORE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingSso;
    return now - p.at > TTL_MS ? null : p;
  } catch {
    return null;
  }
}

/** Drop the fragment from the address bar and history (the code must not
 *  linger in history or reach a Referer). */
export function clearFragment(): void {
  try {
    history.replaceState(history.state, '', location.pathname + location.search);
  } catch {
    // ignore
  }
}
