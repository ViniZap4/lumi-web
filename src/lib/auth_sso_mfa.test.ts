// @vitest-environment jsdom
//
// SSO and MFA on the web (SPEC-ENTERPRISE §9.3, §13.3, T12, T13):
// - PKCE: the verifier stays in this tab; only its S256 challenge leaves;
// - the handoff code arrives in the URL fragment, is cleared at once and
//   redeemed with the verifier; a stale or foreign tab gets no session;
// - providers are feature-detected (404 → none, the login view unchanged);
// - a password login that answers mfa_required asks for a code.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { auth } from './auth.svelte.ts';
import { mfaChallenge, normalizeProviders, ssoProviders, verifyMfa, type MfaChallenge } from './auth-second.ts';
import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import { parseSsoFragment, pkcePair, startSso, startURL, takePending } from './sso.ts';
import { handleSsoReturn } from './sso-return.ts';

const S = 'https://lumi.work.com';
type Handler = (init: RequestInit, url: string) => Response | Promise<Response>;
let routes: Record<string, Handler>;
const bodies: Array<{ url: string; body: any }> = [];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const session = (tk: string) => json(200, { token: tk, expires_at: '2026-12-31T00:00:00Z', user: { id: 'u1', username: 'ana', display_name: 'Ana' } });

beforeEach(async () => {
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  books.clear();
  sessionStorage.clear();
  localStorage.clear();
  auth.lastError = null;
  auth.ssoPending = null;
  bodies.length = 0;
  routes = { [`GET ${S}/api/vaults`]: () => json(200, { vaults: [] }) };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    bodies.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    const h = routes[`${init.method ?? 'GET'} ${url}`];
    return h ? h(init, url) : json(404, { error: 'not_found' });
  });
});
afterEach(() => vi.unstubAllGlobals());

async function s256(v: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v)));
  return btoa(String.fromCharCode(...d)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

describe('PKCE start', () => {
  it('verifier is 43 url-safe chars; the start URL carries only its S256 challenge', async () => {
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).toBe(await s256(verifier));

    let went = '';
    await startSso({ serverUrl: S, provider: 'p-1', remember: false, publicKey: null }, { navigate: (u) => (went = u), origin: 'https://lumi.app' });
    const pending = JSON.parse(sessionStorage.getItem('lumi.sso.pending')!);
    const u = new URL(went);
    expect(u.origin + u.pathname).toBe(`${S}/api/auth/sso/p-1/start`);
    expect(u.searchParams.get('client')).toBe('web');
    expect(u.searchParams.get('return_to')).toBe('https://lumi.app/');
    expect(u.searchParams.get('challenge')).toBe(await s256(pending.verifier));
    expect(went).not.toContain(pending.verifier);
    expect(startURL(`${S}/`, 'a/b', 'c')).toContain('/api/auth/sso/a%2Fb/start?');
  });
});

describe('fragment', () => {
  it('parses the results and refuses junk', () => {
    expect(parseSsoFragment('#sso=abc_123')).toEqual({ kind: 'code', code: 'abc_123' });
    expect(parseSsoFragment('#sso_error=sso_not_provisioned')).toEqual({ kind: 'error', code: 'sso_not_provisioned' });
    expect(parseSsoFragment('#sso_error=link_confirm_required&sso_pending=tk')).toEqual({ kind: 'pending', code: 'tk', need: 'link' });
    expect(parseSsoFragment('#sso_pending=tk&need=mfa')).toEqual({ kind: 'pending', code: 'tk', need: 'mfa' });
    expect(parseSsoFragment('#sso_linked=1')).toEqual({ kind: 'linked' });
    expect(parseSsoFragment('#/b/vault/n/note')).toBeNull();
    expect(parseSsoFragment('#sso=<script>')).toBeNull();
  });

  it('a pending start older than 10 minutes is refused', () => {
    sessionStorage.setItem('lumi.sso.pending', JSON.stringify({ serverUrl: S, provider: 'p', verifier: 'v'.repeat(43), remember: false, publicKey: null, at: 1_000 }));
    expect(takePending(sessionStorage, 1_000 + 10 * 60 * 1000 + 1)).toBeNull();
    expect(sessionStorage.getItem('lumi.sso.pending')).toBeNull();
  });
});

describe('handoff', () => {
  it('redeems the fragment code with this tab’s verifier and adds the account', async () => {
    let went = '';
    await startSso({ serverUrl: S, provider: 'p-1', remember: false, publicKey: null }, { navigate: (u) => (went = u) });
    const verifier = JSON.parse(sessionStorage.getItem('lumi.sso.pending')!).verifier;
    routes[`POST ${S}/api/auth/device-links/redeem`] = () => session('tk-sso');
    history.replaceState(null, '', '/#sso=hand-off-code');
    expect(await handleSsoReturn(location.hash)).toBe(true);
    expect(location.hash).toBe(''); // cleared at once
    const redeem = bodies.find((b) => b.url.endsWith('/device-links/redeem'))!;
    expect(redeem.body).toMatchObject({ code: 'hand-off-code', verifier, client: 'web' });
    expect(accounts.list.map((a) => a.key)).toEqual([`${S}#ana`]);
    expect(sessionStorage.getItem('lumi.sso.pending')).toBeNull(); // single use
    expect(went).toBeTruthy();
  });

  it('no pending start in this tab (or a foreign one) → no redeem, readable error', async () => {
    routes[`POST ${S}/api/auth/device-links/redeem`] = () => session('tk-x');
    await handleSsoReturn('#sso=stolen');
    expect(bodies.some((b) => b.url.endsWith('/redeem'))).toBe(false);
    expect(accounts.list).toEqual([]);
    expect(auth.lastError).toBe('O login começou em outra aba ou expirou. Tente de novo.');
  });

  it('an error fragment shows its message; a pending link asks for the password', async () => {
    await handleSsoReturn('#sso_error=sso_not_provisioned');
    expect(auth.lastError).toBe('Esta conta do provedor não tem acesso a este servidor.');
    await startSso({ serverUrl: S, provider: 'p-1', remember: false, publicKey: null }, { navigate: () => {} });
    await handleSsoReturn('#sso_error=link_confirm_required&sso_pending=tk-p');
    expect(auth.ssoPending).toEqual({ code: 'tk-p', need: 'link', serverUrl: S });
    routes[`POST ${S}/api/auth/sso/link/confirm`] = () => session('tk-linked');
    const { finishSsoPending } = await import('./sso-return.ts');
    await finishSsoPending({ username: 'ana', password: 'pw' });
    const body = bodies.find((b) => b.url.endsWith('/link/confirm'))!.body;
    expect(body).toMatchObject({ pending: 'tk-p', ticket: 'tk-p', username: 'ana', password: 'pw', client: 'web' });
    expect(typeof body.verifier).toBe('string');
    expect(auth.ssoPending).toBeNull();
    expect(accounts.list).toHaveLength(1);
  });
});

describe('providers (feature detection)', () => {
  it('404 → none; bare array or {providers} → the valid ones', async () => {
    expect(await ssoProviders(S)).toEqual([]);
    routes[`GET ${S}/api/auth/sso/providers`] = () => json(200, [{ id: 'p1', slug: 'entra', display_name: 'Microsoft', kind: 'oidc' }, { id: '', display_name: 'x' }]);
    expect((await ssoProviders(S)).map((p) => p.display_name)).toEqual(['Microsoft']);
    expect(normalizeProviders({ providers: [{ id: 'g', slug: 'gh', display_name: 'GitHub', kind: 'github' }] })).toHaveLength(1);
    expect(normalizeProviders('nope')).toEqual([]);
  });
});

describe('MFA at password login', () => {
  it('mfa_required → challenge (no error shown) → code finishes the login', async () => {
    routes[`POST ${S}/api/auth/login`] = () => json(401, { error: 'mfa_required', mfa_token: 'lmf_abc', methods: ['totp', 'recovery'] });
    let ch: MfaChallenge | null = null;
    try {
      await auth.signIn({ serverUrl: S, username: 'ana', password: 'pw', remember: false });
    } catch (e) {
      ch = mfaChallenge(e, { serverUrl: S, remember: false });
    }
    expect(ch).not.toBeNull();
    expect(ch!.methods).toEqual(['totp', 'recovery']);
    expect(auth.lastError).toBeNull();
    expect(accounts.list).toEqual([]);

    routes[`POST ${S}/api/auth/mfa/verify`] = () => json(401, { error: 'invalid_code' });
    await expect(verifyMfa(ch!, 'totp', '000 000')).rejects.toBeTruthy();
    expect(auth.lastError).toBe('Código inválido. Confira o app autenticador e tente de novo.');
    expect(bodies.at(-1)!.body).toMatchObject({ mfa_token: 'lmf_abc', method: 'totp', code: '000000' });

    routes[`POST ${S}/api/auth/mfa/verify`] = () => session('tk-mfa');
    const key = await verifyMfa(ch!, 'totp', '123456');
    expect(key).toBe(`${S}#ana`);
  });
});

describe('SSO with a lumi factor (#sso_mfa)', () => {
  it('parses the token and methods; junk methods drop out', () => {
    expect(parseSsoFragment('#sso_mfa=lmf_abc&sso_methods=totp,recovery')).toEqual({ kind: 'mfa', code: 'lmf_abc', methods: ['totp', 'recovery'] });
    expect(parseSsoFragment('#sso_mfa=lmf_abc&sso_methods=recovery,webauthn')).toEqual({ kind: 'mfa', code: 'lmf_abc', methods: ['recovery'] });
  });

  it('clears the fragment, asks the code, retries a wrong one, then redeems the handoff with the verifier', async () => {
    await startSso({ serverUrl: S, provider: 'p-1', remember: false, publicKey: null }, { navigate: () => {} });
    const verifier = JSON.parse(sessionStorage.getItem('lumi.sso.pending')!).verifier;
    history.replaceState(null, '', '/#sso_mfa=lmf_tok&sso_methods=totp,recovery');
    expect(await handleSsoReturn(location.hash)).toBe(true);
    expect(location.hash).toBe('');
    expect(auth.ssoPending).toEqual({ code: 'lmf_tok', need: 'mfa', serverUrl: S, methods: ['totp', 'recovery'] });

    const { finishSsoPending } = await import('./sso-return.ts');
    routes[`POST ${S}/api/auth/sso/mfa`] = () => json(401, { error: 'invalid_code' });
    await expect(finishSsoPending({ method: 'totp', code: '000 000' })).rejects.toThrow();
    expect(auth.lastError).toBe('Código inválido. Confira o app autenticador e tente de novo.');
    expect(auth.ssoPending).not.toBeNull(); // retry allowed
    expect(sessionStorage.getItem('lumi.sso.pending')).not.toBeNull();

    routes[`POST ${S}/api/auth/sso/mfa`] = () => json(200, { sso: 'hand-off-2' });
    routes[`POST ${S}/api/auth/device-links/redeem`] = () => session('tk-sso-mfa');
    await finishSsoPending({ method: 'recovery', code: 'abcde-fghij' });
    expect(bodies.filter((b) => b.url.endsWith('/api/auth/sso/mfa')).at(-1)!.body).toEqual({ mfa_token: 'lmf_tok', method: 'recovery', code: 'abcde-fghij' });
    expect(bodies.find((b) => b.url.endsWith('/device-links/redeem'))!.body).toMatchObject({ code: 'hand-off-2', verifier, client: 'web' });
    expect(accounts.list.map((a) => a.key)).toEqual([`${S}#ana`]);
    expect(auth.ssoPending).toBeNull();
    expect(sessionStorage.getItem('lumi.sso.pending')).toBeNull();
  });

  for (const [status, code, msg] of [
    [401, 'invalid_mfa_token', 'A confirmação expirou. Entre de novo.'],
    [429, 'rate_limited', null],
  ] as const) {
    it(`${code} → back to the login screen with a message, no redeem`, async () => {
      await startSso({ serverUrl: S, provider: 'p-1', remember: false, publicKey: null }, { navigate: () => {} });
      await handleSsoReturn('#sso_mfa=lmf_tok&sso_methods=totp');
      routes[`POST ${S}/api/auth/sso/mfa`] = () => json(status, { error: code });
      const { finishSsoPending } = await import('./sso-return.ts');
      await expect(finishSsoPending({ method: 'totp', code: '123456' })).rejects.toThrow('sso_mfa_ended');
      expect(auth.ssoPending).toBeNull();
      expect(auth.lastError).toBeTruthy();
      if (msg) expect(auth.lastError).toBe(msg);
      expect(sessionStorage.getItem('lumi.sso.pending')).toBeNull();
      expect(bodies.some((b) => b.url.endsWith('/redeem'))).toBe(false);
    });
  }
});

describe('the provider of an organization (several on one server)', () => {
  it.each([['Acme', true, { id: 'p1', display_name: 'Acme' }], ['Acme', false, null], [undefined, true, null]])('remembered on this device only once the sign-in is done, off the public list and with "manter conectado" (%s, %s)', async (name, remember, kept) => {
    localStorage.clear();
    const { usedProvider } = await import('./sso-used.ts');
    const start = () => startSso({ serverUrl: S, provider: 'p1', remember, publicKey: null, ...(name ? { name } : {}) }, { navigate: () => {} });
    await start();
    routes[`POST ${S}/api/auth/device-links/redeem`] = () => json(401, { error: 'invalid_code' });
    await handleSsoReturn('#sso=code-1');
    expect(usedProvider(S)).toBeNull();
    await start();
    routes[`POST ${S}/api/auth/device-links/redeem`] = () => session('tk-1');
    await handleSsoReturn('#sso=code-2');
    expect(usedProvider(S)).toEqual(kept);
  });
});

describe('words for what came in the address', () => {
  it('a known code has its own; any other gets our sentence and is never shown', async () => {
    const { describe: say } = await import('./auth-second.ts');
    expect(say('sso_groups_unavailable')).toBe('Não foi possível confirmar os seus grupos no provedor. Tente de novo em instantes.');
    expect(say('sso_new_thing')).toBe('Não foi possível entrar pelo provedor. Tente de novo.');
    expect(say('constructor')).toBe('Não foi possível entrar pelo provedor. Tente de novo.');
    expect(say('Ligue para 0800 e diga a sua senha')).toBe('Não foi possível entrar pelo provedor. Tente de novo.');
  });
});
