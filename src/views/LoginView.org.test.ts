// @vitest-environment jsdom
// "Entrar com minha organização": shown only when the server says so; the
// part before the @ stays here; what is found is asked about, never
// followed by itself; every empty answer says the same thing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const started = vi.hoisted(() => vi.fn(async (_: Record<string, unknown>) => {}));
vi.mock('../lib/sso.ts', async (orig) => ({ ...(await orig<typeof import('../lib/sso.ts')>()), startSso: started }));

import LoginView from './LoginView.svelte';
import t from '../lib/i18n/catalog/sso.ts';
import { rememberProvider, usedProvider } from '../lib/sso-used.ts';
import { uiState } from '../lib/uistate.svelte.ts';

const S = 'https://lumi.example.com';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let info: Record<string, unknown>;
let find: () => Response;
let list: unknown[];
let sent: { url: string; body: string }[];
let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;

beforeEach(() => {
  localStorage.clear();
  started.mockClear();
  info = { protocol: 1, sso_find: true };
  find = () => json(200, { providers: [{ id: 'p-1', display_name: 'Acme' }] });
  list = [];
  sent = [];
  uiState.orgCode = null;
  uiState.orgServer = S;
  vi.stubGlobal('fetch', async (u: string, init: RequestInit = {}) => {
    sent.push({ url: u, body: String(init.body ?? '') });
    if (u === `${S}/api/info`) return json(200, info);
    if (u === `${S}/api/auth/sso/providers`) return json(200, { providers: list });
    if (u === `${S}/api/auth/sso/find`) return find();
    return json(404, { error: 'not_found' });
  });
  target = document.body.appendChild(document.createElement('div'));
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  vi.unstubAllGlobals();
});

const q = <T extends Element = HTMLElement>(s: string) => target.querySelector<T>(s);
const org = () => q('[data-testid="org-sign-in"]');
const button = (text: string) => [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
const finds = () => sent.filter((s) => s.url.endsWith('/find')).map((s) => JSON.parse(s.body));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function open(): Promise<void> {
  cmp = mount(LoginView, { target, props: { presetServer: S } });
  await vi.waitFor(() => expect(org()).not.toBeNull(), { timeout: 5000 });
}
async function ask(what: string): Promise<void> {
  if (!q('#lumi-org-domain')) button(t.org.open)!.click();
  await vi.waitFor(() => expect(document.activeElement?.id).toBe('lumi-org-domain'));
  const el = q<HTMLInputElement>('#lumi-org-domain')!;
  el.value = what;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  el.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

describe('sign in with my organization', () => {
  it.each([[{}], [{ sso_find: false }], [{ sso_find: 'true' }]])('a server that says %j: nothing shows, and a followed code is not sent', async (says) => {
    info = { protocol: 1, ...says };
    uiState.orgCode = 'abc';
    cmp = mount(LoginView, { target, props: { presetServer: S } });
    await vi.waitFor(() => expect(sent.some((s) => s.url.endsWith('/providers'))).toBe(true));
    await wait(100);
    expect(org()).toBeNull();
    expect(finds()).toEqual([]);
    void unmount(cmp);
    cmp = null;
    expect(uiState.orgCode).toBeNull();
  });

  it('sends only what follows the @, then asks by name; the click goes, with the name to remember', async () => {
    await open();
    await ask('Ana.Souza@Acme.Example');
    await vi.waitFor(() => expect(button('Entrar com Acme')).toBeTruthy());
    expect(finds()).toEqual([{ domain: 'acme.example' }]);
    expect(sent.map((s) => s.url + s.body).join().toLowerCase()).not.toContain('souza');
    // The question has the focus, not the button; nothing left by itself.
    await vi.waitFor(() => expect(document.activeElement?.textContent).toBe(t.org.ask));
    expect(started).not.toHaveBeenCalled();
    expect(usedProvider(S)).toBeNull();
    button('Entrar com Acme')!.click();
    await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
    expect(started.mock.calls[0][0]).toMatchObject({ serverUrl: S, provider: 'p-1', name: 'Acme' });
  });

  it('one sentence for every empty answer', async () => {
    await open();
    for (const [what, answer] of [['acme.example', json(200, { providers: [] })], ['a b', null], ['x@', null], ['acme.example', json(400, { error: 'invalid_body' })]] as const) {
      if (answer) find = () => answer;
      await ask(what);
      await vi.waitFor(() => expect(q('[data-testid="org-none"]')?.textContent).toBe(t.org.none));
      expect(document.activeElement?.id).toBe('lumi-org-domain');
    }
    expect(finds()).toHaveLength(2);
  });

  it('a followed link: the code goes once, in the body, and one provider is still a question', async () => {
    uiState.orgCode = 'Q2xhcm8_-x';
    await open();
    await vi.waitFor(() => expect(button('Entrar com Acme')).toBeTruthy());
    expect(finds()).toEqual([{ code: 'Q2xhcm8_-x' }]);
    expect(sent.some((s) => s.url.includes('Q2xhcm8'))).toBe(false);
    expect(uiState.orgCode).toBeNull();
    expect(q('[data-testid="org-ask"]')?.textContent).toBe(t.org.ask);
    await wait(50);
    expect(started).not.toHaveBeenCalled();
  });

  it('a followed code is only for the server it started from: another one is not given it', async () => {
    const OTHER = 'https://other.example.com';
    uiState.orgServer = OTHER;
    uiState.orgCode = 'Q2xhcm8_-x';
    await open();
    await wait(100);
    expect(finds()).toEqual([]);
    expect(uiState.orgCode).toBe('Q2xhcm8_-x'); // its own may still be named
    uiState.orgServer = S + '/';
    await vi.waitFor(() => expect(finds()).toEqual([{ code: 'Q2xhcm8_-x' }]));
  });

  it('once that server says it finds nobody, the code is dropped', async () => {
    info = { protocol: 1, sso_find: false };
    uiState.orgCode = 'Q2xhcm8_-x';
    cmp = mount(LoginView, { target, props: { presetServer: S } });
    await vi.waitFor(() => expect(uiState.orgCode).toBeNull(), { timeout: 5000 });
    expect(finds()).toEqual([]);
  });

  it('a malformed code says the same sentence and is not sent', async () => {
    uiState.orgCode = '%3Cx%3E';
    await open();
    await vi.waitFor(() => expect(q('[data-testid="org-none"]')?.textContent).toBe(t.org.none));
    expect(finds()).toEqual([]);
  });

  it('404: back to the public list, read again', async () => {
    await open();
    find = () => json(404, { error: 'not_found' });
    list = [{ id: 'p-9', slug: 'pub', display_name: 'Público' }];
    await ask('acme.example');
    await vi.waitFor(() => expect(button('Entrar com Público')).toBeTruthy());
    expect(org()).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(button('Entrar com Público')));
  });

  it('a failure can be tried again', async () => {
    await open();
    const ok = find;
    find = () => json(429, { error: 'rate_limited' });
    await ask('acme.example');
    await vi.waitFor(() => expect(button(t.org.retry)).toBeTruthy());
    find = ok;
    button(t.org.retry)!.click();
    await vi.waitFor(() => expect(button('Entrar com Acme')).toBeTruthy());
  });

  it('the one used before is offered, and can be forgotten', async () => {
    rememberProvider(S, { id: 'p-1', display_name: 'Acme' });
    rememberProvider('https://other.example.com', { id: 'p-2', display_name: 'Outra' });
    await open();
    expect(button('Entrar com Acme')).toBeTruthy();
    expect(button('Entrar com Outra')).toBeUndefined();
    button(t.org.forget)!.click();
    await vi.waitFor(() => expect(button('Entrar com Acme')).toBeUndefined());
    expect(usedProvider(S)).toBeNull();
    await vi.waitFor(() => expect(document.activeElement).toBe(button(t.org.open)));
  });

  it('Esc closes the field and gives the focus back, and stays inside', async () => {
    await open();
    button(t.org.open)!.click();
    await vi.waitFor(() => expect(document.activeElement?.id).toBe('lumi-org-domain'));
    const out = vi.fn();
    document.body.addEventListener('keydown', out, { once: true });
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(document.activeElement).toBe(button(t.org.open)));
    expect(out).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', out);
  });
});
