// @vitest-environment jsdom
//
// What the sign-in form does when something is wrong: the focus goes to
// the field to correct, the words are ours (never the browser's bubble or
// a server code alone), consent shows only when the server requires it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import LoginView from './LoginView.svelte';
import { auth } from '../lib/auth.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';

const S = 'https://lumi.work.com';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let routes: Record<string, () => Response | Promise<Response>>;
let sent: string[];

const el = <T extends HTMLElement = HTMLInputElement>(sel: string) => target.querySelector<T>(sel)!;
const focused = () => (document.activeElement as HTMLElement | null)?.id ?? '';
async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
function fill(id: string, value: string): void {
  const f = el(`#${id}`);
  f.value = value;
  f.dispatchEvent(new Event('input', { bubbles: true }));
}
async function submit(): Promise<void> {
  el('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await settle();
}
async function open(props: Record<string, unknown> = {}): Promise<void> {
  cmp = mount(LoginView, { target, props });
  await settle();
  fill('lumi-server-url', S);
}

beforeEach(async () => {
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  auth.lastError = null;
  sent = [];
  routes = {};
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${url}`;
    sent.push(key);
    return routes[key]?.() ?? json(404, { error: 'not_found' });
  });
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('the focus after a failure', () => {
  it('a wrong password: back in the password, its text selected', async () => {
    routes[`POST ${S}/api/auth/login`] = () => json(401, { error: 'invalid_credentials' });
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'nope1');
    await submit();
    expect(focused()).toBe('lumi-password');
    const pw = el('#lumi-password');
    expect([pw.selectionStart, pw.selectionEnd]).toEqual([0, 5]);
  });

  it('a server that does not answer: in the server field, with the admin part folded', async () => {
    routes[`GET ${S}/api/info`] = () => { throw new TypeError('Failed to fetch'); };
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    await submit();
    expect(focused()).toBe('lumi-server-url');
    expect(el('#lumi-server-err').textContent).toBe('Não encontramos um servidor neste endereço. Confira o endereço e a sua internet.');
    const more = el<HTMLDetailsElement>('details.for-admin');
    expect(more.open).toBe(false);
    expect(more.textContent).toContain('LUMI_ALLOWED_ORIGINS');
  });

  it('a wrong second factor: back in the code', async () => {
    routes[`POST ${S}/api/auth/login`] = () => json(401, { error: 'mfa_required', mfa_token: 'lmf_1', methods: ['totp'] });
    routes[`POST ${S}/api/auth/mfa/verify`] = () => json(401, { error: 'mfa_invalid_code' });
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    await submit();
    await expect.poll(() => { flushSync(); return !!el('#lumi-2-code'); }).toBe(true);
    fill('lumi-2-code', '000000');
    await submit();
    await expect.poll(focused).toBe('lumi-2-code');
  });
});

describe('the second step, left or ended while it waits', () => {
  const said = () => el('.login-error')?.textContent?.trim() ?? '';

  it('the form is closed: its failure is not said in the next form', async () => {
    let answer = () => {};
    routes[`POST ${S}/api/auth/login`] = () => json(401, { error: 'mfa_required', mfa_token: 'lmf_1', methods: ['totp'] });
    routes[`POST ${S}/api/auth/mfa/verify`] = async () => {
      await new Promise<void>((r) => (answer = r));
      return json(401, { error: 'mfa_invalid_code' });
    };
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    await submit();
    await expect.poll(() => { flushSync(); return !!el('#lumi-2-code'); }).toBe(true);
    fill('lumi-2-code', '000000');
    await submit();
    unmount(cmp!);
    cmp = null;
    answer();
    await new Promise((r) => setTimeout(r, 30));
    expect(auth.lastError).toBeNull();
    await open();
    expect(said()).toBe('');
  });

  it("a provider's step that ends itself: the message stays in the form", async () => {
    const { startSso } = await import('../lib/sso.ts');
    const { handleSsoReturn } = await import('../lib/sso-return.ts');
    routes[`POST ${S}/api/auth/sso/mfa`] = () => json(401, { error: 'invalid_mfa_token' });
    await startSso({ serverUrl: S, provider: 'p-1', remember: false, publicKey: null }, { navigate: () => {} });
    await open();
    await handleSsoReturn('#sso_mfa=lmf_tok&sso_methods=totp');
    await expect.poll(() => { flushSync(); return !!el('#lumi-2-code'); }).toBe(true);
    fill('lumi-2-code', '123456');
    await submit();
    await expect.poll(() => { flushSync(); return said(); }).toBe('A confirmação expirou. Entre de novo.');
    expect(el('#lumi-2-code')).toBeNull();
  });
});

describe('our own words', () => {
  it('empty fields are named under each one, nothing is sent, the first gets the focus', async () => {
    await open();
    sent = [];
    expect(el<HTMLFormElement>('form').noValidate).toBe(true);
    await submit();
    expect(sent.filter((k) => k.startsWith('POST'))).toEqual([]);
    expect(el('#lumi-username-err').textContent).toBe('Preencha o usuário.');
    expect(el('#lumi-password-err').textContent).toBe('Preencha a senha.');
    expect(el('#lumi-username').getAttribute('aria-describedby')).toBe('lumi-username-err');
    expect(focused()).toBe('lumi-username');
    fill('lumi-username', 'a');
    await settle();
    expect(el('#lumi-username-err')).toBeNull();
  });

  it('an address without https:// is taken as it is spoken', async () => {
    routes[`POST ${S}/api/auth/login`] = () => json(401, { error: 'invalid_credentials' });
    await open();
    fill('lumi-server-url', 'lumi.work.com');
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    await submit();
    expect(sent).toContain(`POST ${S}/api/auth/login`);
  });

  it('an unknown invite is explained; an unknown code never stands alone', async () => {
    window.history.replaceState({}, '', '/?invite=tok1');
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    await submit();
    expect(el('.login-error').textContent).toBe('Este convite não existe mais. Peça um novo a quem convidou você.');
    routes[`POST ${S}/api/invites/tok1/accept`] = () => json(500, { error: 'boom' });
    await submit();
    expect(el('.login-error').firstChild?.textContent).toBe('Algo deu errado. Tente de novo.');
    expect(el('.err-code').textContent).toBe('boom');
  });
});

it('consent: nothing at rest, the fields once the server requires them', async () => {
  routes[`POST ${S}/api/auth/register`] = () => json(400, { error: 'consent_required' });
  await open();
  el<HTMLButtonElement>('#login-tab-signup').click();
  await settle();
  expect(el('.consent')).toBeNull();
  fill('lumi-username', 'ana');
  fill('lumi-password', 'pw');
  await submit();
  expect(el('.consent')).not.toBeNull();
  expect(focused()).toBe('lumi-tos');
});

it('"Mostrar senha" shows and hides what was typed', async () => {
  await open();
  fill('lumi-password', 'segredo');
  const eye = el<HTMLButtonElement>('.eye');
  expect([eye.type, eye.getAttribute('aria-label'), eye.getAttribute('aria-pressed')]).toEqual(['button', 'Mostrar senha', 'false']);
  eye.click();
  flushSync();
  expect([el('#lumi-password').type, el('#lumi-password').value, eye.getAttribute('aria-pressed')]).toEqual(['text', 'segredo', 'true']);
});
