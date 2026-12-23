// Sign-in steps past the password (SPEC-ENTERPRISE §9.3, §13.3). Lazy
// chunk: the login view's second step, its SSO buttons and the SSO return
// load it; the shell only knows `auth.adoptSession`.
//
// - A password login that answers `401 mfa_required` becomes an
//   MfaChallenge; POST /api/auth/mfa/verify with a code finishes it.
// - SSO: providers (feature-detected), the handoff redeem with this
//   tab's PKCE verifier, and the pending link / factor step.
// Codes and passwords are never logged or stored.

import { ApiError, type SessionResponse, type SsoProvider } from './types.ts';
import { accounts } from './accounts.svelte.ts';
import { auth } from './auth.svelte.ts';
import { uiState } from './uistate.svelte.ts';
import { CLIENT_KIND } from './api.ts';
import { errorMessage } from './error-message.ts';
import ts from './i18n/catalog/sso.ts';

export interface MfaChallenge {
  serverUrl: string;
  mfaToken: string;
  methods: string[];
  remember: boolean;
  publicKey: string | null;
}

/** The challenge in a failed password login, or null when it is not one. */
export function mfaChallenge(e: unknown, input: { serverUrl: string; remember: boolean; publicKey?: string | null }): MfaChallenge | null {
  if (!(e instanceof ApiError) || e.status !== 401 || e.code !== 'mfa_required') return null;
  const b = e.body as { mfa_token?: unknown; methods?: unknown };
  if (typeof b.mfa_token !== 'string' || !b.mfa_token) return null;
  const methods = Array.isArray(b.methods) ? b.methods.filter((m): m is string => typeof m === 'string') : ['totp'];
  return { serverUrl: input.serverUrl, mfaToken: b.mfa_token, methods, remember: input.remember, publicKey: input.publicKey ?? null };
}

const ALIAS: Record<string, keyof typeof ts.code> = {
  invalid_code: 'mfa_invalid_code',
  invalid_mfa_token: 'mfa_token_invalid',
  tenant_not_allowed: 'sso_not_provisioned',
  hd_mismatch: 'sso_not_provisioned',
  org_not_allowed: 'sso_not_provisioned',
};

/** One line for the user: SSO/MFA codes first, then the shared table. */
export function describe(e: unknown): string {
  const code = e instanceof ApiError ? e.code : typeof e === 'string' ? e : '';
  const k = (Object.hasOwn(ALIAS, code) ? ALIAS[code] : code) as keyof typeof ts.code;
  if (Object.hasOwn(ts.code, k)) return ts.code[k];
  if (typeof e !== 'string') return errorMessage(e);
  // From the address (`#sso_error=…`), which anybody can write: our sentence only.
  return ts.sso.failed;
}

function post(serverUrl: string, path: string, body: unknown): Promise<SessionResponse> {
  return accounts.anonymous(serverUrl).request<SessionResponse>(path, { method: 'POST', body, anonymous: true });
}

/** The session label the server shows in the user's session list. */
function deviceLabel(): string {
  try {
    return (navigator.userAgent.match(/(Firefox|Edg|Chrome|Safari)\/[\d.]+/)?.[1] ?? 'web').replace('Edg', 'Edge');
  } catch {
    return 'web';
  }
}

async function adopt(p: { serverUrl: string; remember: boolean; publicKey: string | null }, run: () => Promise<SessionResponse>): Promise<string> {
  auth.lastError = null;
  try {
    const sess = await run();
    const key = await auth.adoptSession(p.serverUrl, sess, p.remember, p.publicKey);
    // Enrolment-only session (§13.3): straight to Conta → Segundo fator.
    if (sess.restricted) uiState.openSettings('accounts');
    return key;
  } catch (e) {
    auth.lastError = describe(e);
    throw e;
  }
}

const digits = (code: string) => code.replace(/\s+/g, '');

/** Finish a login that asked for a second factor. The token is single
 *  use; a wrong code may end it (`mfa_token_invalid`). */
export function verifyMfa(ch: MfaChallenge, method: 'totp' | 'recovery', code: string): Promise<string> {
  return adopt(ch, () => post(ch.serverUrl, '/api/auth/mfa/verify', { mfa_token: ch.mfaToken, method, code: digits(code), client: CLIENT_KIND }));
}

/** Providers come as a bare array or `{providers: […]}`; malformed rows
 *  are dropped. */
export function normalizeProviders(raw: unknown): SsoProvider[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { providers?: unknown }).providers) ? (raw as { providers: unknown[] }).providers : [];
  return list.filter(
    (p): p is SsoProvider =>
      !!p && typeof p === 'object' && typeof (p as SsoProvider).id === 'string' && (p as SsoProvider).id !== '' && typeof (p as SsoProvider).display_name === 'string',
  );
}

/** Enabled SSO providers of a server; [] when it has none or no route
 *  (404 on current servers: the login view looks unchanged). */
export async function ssoProviders(serverUrl: string): Promise<SsoProvider[]> {
  try {
    return normalizeProviders(await accounts.anonymous(serverUrl).request<unknown>('/api/auth/sso/providers', { anonymous: true }));
  } catch {
    return [];
  }
}

/** The SSO handoff (§9.3 step 6): code from the fragment + verifier. */
export function redeemSso(p: { serverUrl: string; verifier: string; remember: boolean; publicKey: string | null }, code: string): Promise<string> {
  return adopt(p, () => post(p.serverUrl, '/api/auth/device-links/redeem', { code, verifier: p.verifier, client: CLIENT_KIND, label: deviceLabel() }));
}

/** An SSO login waiting for the local password (link, §10.1) or a factor.
 *  `pending` also goes as `ticket` (the E2 server's name for it). */
export function confirmSsoPending(
  p: { serverUrl: string; remember: boolean; publicKey: string | null; verifier: string | null },
  pending: string,
  need: 'link' | 'mfa',
  input: { username?: string; password?: string; method?: 'totp' | 'recovery'; code?: string },
): Promise<string> {
  const code = digits(input.code ?? '');
  const method = input.method ?? 'totp';
  return adopt(p, async () => {
    if (need === 'mfa') {
      // POST /api/auth/sso/mfa → {sso: handoff}, redeemed exactly like a
      // `#sso=` code, with this tab's PKCE verifier.
      if (!p.verifier) throw new ApiError(400, { error: 'sso_handoff_lost' });
      const r = (await post(p.serverUrl, '/api/auth/sso/mfa', { mfa_token: pending, method, code })) as unknown as { sso?: unknown };
      if (typeof r?.sso !== 'string' || !r.sso) throw new ApiError(502, { error: 'sso_token_invalid' });
      return post(p.serverUrl, '/api/auth/device-links/redeem', { code: r.sso, verifier: p.verifier, client: CLIENT_KIND, label: deviceLabel() });
    }
    return post(p.serverUrl, '/api/auth/sso/link/confirm', {
      pending,
      ticket: pending,
      username: (input.username ?? '').trim(),
      password: input.password ?? '',
      ...(p.verifier ? { verifier: p.verifier } : {}),
      ...(code ? { mfa: { method, code } } : {}),
      label: deviceLabel(),
      client: CLIENT_KIND,
        });
  });
}
