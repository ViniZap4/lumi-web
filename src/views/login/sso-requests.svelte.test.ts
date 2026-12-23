// @vitest-environment jsdom
// The marks on the "Entrar com …" buttons, a request that waits for an administrator, and the external sign-ins of an
// account in the settings (confirming what an administrator linked).
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import LoginView from '../LoginView.svelte';
import IdentitiesAccount from '../settings/identities/IdentitiesAccount.svelte';
import ProviderMark from './ProviderMark.svelte';
import { auth } from '../../lib/auth.svelte.ts';
import { messages as pt } from '../../lib/i18n/catalog/sso.ts';
import { PROVIDER_MARKS, providerMark } from '../../lib/provider-marks.ts';
import { ssoNotice } from '../../lib/sso-notice.svelte.ts';
import { handleSsoReturn } from '../../lib/sso-return.ts';
import { ApiError } from '../../lib/types.ts';

let cmp: Record<string, unknown> | null = null;
const show = (c: unknown, props: Record<string, unknown> = {}) => {
  cmp = mount(c as never, { target: document.body, props: props as never });
  flushSync();
};
const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};
const one = <T extends HTMLElement>(s: string) => document.querySelector<T>(s);
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  ssoNotice.waiting = false;
  auth.lastError = null;
  document.body.innerHTML = '';
});

describe('the mark of a provider', () => {
  it('is what the server says; else its kind; else the key', () => {
    expect(providerMark({ icon: 'microsoft', kind: 'oidc' })).toBe('microsoft');
    expect(providerMark({ icon: 'google' })).toBe('google');
    expect(providerMark({ kind: 'github' })).toBe('github');
    expect(providerMark({ icon: 'https://evil.example/x.svg', kind: 'oidc' })).toBe('generic');
    expect(providerMark({ icon: 'constructor' })).toBe('generic');
    expect(providerMark({})).toBe('generic');
  });
  it('is drawn inline, asks nobody for anything and is not read aloud', () => {
    show(ProviderMark, { of: { icon: 'google' } });
    const svg = one('svg')!;
    expect([svg.getAttribute('data-mark'), svg.getAttribute('aria-hidden')]).toEqual(['google', 'true']);
    expect(svg.querySelectorAll('path')).toHaveLength(PROVIDER_MARKS.google.paths.length);
    expect(document.body.innerHTML).not.toMatch(/href|url\(|<img|<image|<use/);
  });
});

describe('a request that waits for an administrator', () => {
  const begin = () => sessionStorage.setItem('lumi.sso.pending', JSON.stringify({ serverUrl: 'https://lumi.example.com', provider: 'p', verifier: 'v', remember: false, publicKey: null, at: Date.now() }));
  it('a link alone, with no sign-in begun here, does not say a request was sent', async () => {
    sessionStorage.clear();
    await handleSsoReturn('#sso_error=sso_request_pending');
    expect([ssoNotice.waiting, auth.lastError]).toEqual([false, pt.code.sso_handoff_lost]);
  });
  it('is told as news: no failure anywhere', async () => {
    begin();
    expect(await handleSsoReturn('#sso_error=sso_request_pending')).toBe(true);
    expect([ssoNotice.waiting, auth.lastError]).toEqual([true, null]);
  });
  it('any other refusal stays a failure', async () => {
    await handleSsoReturn('#sso_error=sso_not_provisioned');
    expect([ssoNotice.waiting, auth.lastError]).toEqual([false, pt.code.sso_not_provisioned]);
  });
  it('shows on the sign-in screen until the person goes on', async () => {
    show(LoginView);
    ssoNotice.waiting = true;
    await expect.poll(() => { flushSync(); return one('[data-testid="sso-waiting"]')?.textContent; }).toContain(pt.waiting.title);
    expect(one('[data-testid="sso-waiting"]')!.getAttribute('role')).toBe('status');
    expect(one('[role="alert"]')).toBeNull();
    for (const id of ['#lumi-username', '#lumi-password']) {
      const el = one(id) as HTMLInputElement;
      el.value = 'x';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    one('#lumi-username')!.closest('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    flushSync();
    expect(one('[data-testid="sso-waiting"]')).toBeNull();
  });
});

describe('external sign-ins of an account', () => {
  const row = (over = {}) => ({ id: 'i1', provider: 'microsoft', issuer: 'https://idp.example', subject_hint: '…9f3a', linked_at: '2026-12-22T10:00:00Z', last_login_at: null, pending: true, ...over });
  /** `answers`: what each `METHOD path` throws or gives, in order. */
  function server(list: unknown[] | ApiError, answers: Record<string, (unknown | ApiError)[]> = {}) {
    const calls: string[] = [];
    return {
      calls,
      async request<T>(path: string, o: { method?: string } = {}): Promise<T> {
        const key = `${o.method ?? 'GET'} ${path}`;
        calls.push(key);
        const got = key === 'GET /api/users/me/identities' ? list : answers[key]?.shift();
        if (got instanceof ApiError) throw got;
        return got as T;
      },
    };
  }
  const CONFIRM = 'POST /api/users/me/identities/i1/confirm';

  it('nothing on a server without them, nor without any', async () => {
    show(IdentitiesAccount, { client: server(new ApiError(404, { error: 'not_found' })) });
    await settle();
    expect(document.body.textContent).toBe('');
    void unmount(cmp!);
    show(IdentitiesAccount, { client: server([]) });
    await settle();
    expect(document.body.textContent).toBe('');
  });
  it('one that is confirmed asks for nothing', async () => {
    show(IdentitiesAccount, { client: server([row({ pending: undefined })]) });
    await settle();
    expect(one('[data-testid="identity"]')!.textContent).toContain('microsoft');
    expect(one('button')).toBeNull();
  });
  it('confirming asks for the password when the sign-in is not recent, and then goes through', async () => {
    const api = server([row()], { [CONFIRM]: [new ApiError(403, { error: 'reauth_required' }), undefined], 'POST /api/auth/step-up': [{}] });
    show(IdentitiesAccount, { client: api });
    await settle();
    expect(document.body.textContent).toContain(pt.identities.waiting);
    button(pt.second.confirm).click();
    await settle();
    const pw = one<HTMLInputElement>('input[type="password"]')!;
    expect(document.activeElement).toBe(pw);
    pw.value = 'segredo';
    pw.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    pw.form!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await settle();
    expect(api.calls.filter((c) => c === CONFIRM)).toHaveLength(2);
    expect(one('[role="status"]')!.textContent).toBe(pt.identities.done);
  });
  it('refusing removes it, and one that expired says so', async () => {
    const api = server([row()], { 'DELETE /api/users/me/identities/i1': [undefined], [CONFIRM]: [new ApiError(404, { error: 'not_found' })] });
    show(IdentitiesAccount, { client: api });
    await settle();
    button(pt.identities.refuse).click();
    await settle();
    expect(one('[role="status"]')!.textContent).toBe(pt.identities.done);
    button(pt.second.confirm).click();
    await settle();
    expect(one('[role="alert"]')!.textContent).toBe(pt.identities.gone);
  });
});
