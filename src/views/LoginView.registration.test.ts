// @vitest-environment jsdom
//
// Signup follows the server's policy (GET /api/info `registration`):
// open, closed, closed with an invite, unknown, a server URL that
// changes under the view, and a policy that closes while the form is
// open. Real auth/api code; only the network is stubbed.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import LoginView from './LoginView.svelte';
import { auth } from '../lib/auth.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';

const A = 'https://a.work.com';
const B = 'https://b.work.com';
const NOTE = 'Neste servidor, contas são criadas por convite.';
const REFUSED = 'Este servidor não aceita cadastros. Peça um convite a um administrador.';

type Reply = () => Response | Promise<Response>;
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const info = (registration?: unknown): Reply => () => json(200, { name: 'Work', version: '1', protocol: 1, registration });
/** An /api/info answer the test releases by hand. */
function held(registration: unknown): { reply: Reply; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  return { reply: () => gate.then(() => json(200, { protocol: 1, registration })), release };
}

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let routes: Record<string, Reply>;
let calls: string[];

async function settle(ms = 0): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
const DEBOUNCE = 420;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => target.querySelector<T>(sel);
const tabs = () => [...target.querySelectorAll('[role="tab"]')].map((b) => b.textContent?.trim());
const count = (key: string) => calls.filter((c) => c === key).length;

function fill(id: string, value: string): void {
  const el = $<HTMLInputElement>(`#${id}`)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}
function submit(): void {
  $('form.login-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}
async function open(props: Record<string, unknown> = { presetServer: A }): Promise<void> {
  cmp = mount(LoginView, { target, props });
  flushSync();
  await settle(5);
}
function expectOpen(): void {
  expect(tabs()).toEqual(['Entrar', 'Criar conta']);
  expect($('[data-testid="signup-closed"]')).toBeNull();
}
function expectClosed(): void {
  // Never a one-tab tablist.
  expect($('[role="tablist"]')).toBeNull();
  expect(tabs()).toEqual([]);
  expect($('[data-testid="signup-closed"]')?.textContent).toBe(NOTE);
  expect($('#lumi-display')).toBeNull();
  expect($('button[type="submit"]')?.textContent?.trim()).toBe('Entrar');
}

beforeEach(async () => {
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  auth.lastError = null;
  calls = [];
  routes = {};
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? 'GET'} ${url}`;
    calls.push(key);
    return routes[key]?.() ?? json(404, { error: 'not_found' });
  });
  target = document.createElement('div');
  document.body.appendChild(target);
});

afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  window.history.replaceState({}, '', '/');
  vi.unstubAllGlobals();
});

describe('signup policy of the chosen server', () => {
  it('open: both tabs, no line, and no server note before a blur', async () => {
    routes[`GET ${A}/api/info`] = info('open');
    await open();
    expect(count(`GET ${A}/api/info`)).toBe(1);
    expectOpen();
    expect($('.server-note')).toBeNull();
  });

  it.each(['invite-only', 'closed', 'something-new', false])('%s: one quiet line instead of the tabs', async (value) => {
    routes[`GET ${A}/api/info`] = info(value);
    await open();
    expectClosed();
    expect(document.activeElement?.id).toBe('lumi-username');
  });

  it.each<[string, Reply]>([
    ['no field (old server)', info(undefined)],
    ['no /api/info (404)', () => json(404, { error: 'not_found' })],
    ['network failure', () => { throw new TypeError('Failed to fetch'); }],
    ['server error', () => json(500, { error: 'internal' })],
  ])('unknown stays as before, without an error: %s', async (_name, reply) => {
    routes[`GET ${A}/api/info`] = reply;
    await open();
    expectOpen();
    expect($('[role="alert"]')).toBeNull();
    expect($('.server-note')).toBeNull();
  });

  it('a pending answer blocks nothing: tabs and sign-up are there', async () => {
    const h = held('invite-only');
    routes[`GET ${A}/api/info`] = h.reply;
    await open();
    expectOpen();
    $('#login-tab-signup')!.click();
    flushSync();
    expect($('#lumi-display')).not.toBeNull();
    h.release();
    await settle();
    expectClosed();
  });

  it('sign-in still works on a closed server, and reuses the one /api/info read', async () => {
    routes[`GET ${A}/api/info`] = info('invite-only');
    routes[`POST ${A}/api/auth/login`] = () => json(401, { error: 'invalid_credentials' });
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    submit();
    await settle();
    expect(count(`POST ${A}/api/auth/login`)).toBe(1);
    expect(count(`GET ${A}/api/info`)).toBe(1);
  });
});

describe('with an invite', () => {
  it('keeps sign-up on a closed server and uses the invite endpoint', async () => {
    window.history.replaceState({}, '', '/?invite=tok1');
    routes[`GET ${A}/api/info`] = info('invite-only');
    routes[`POST ${A}/api/invites/tok1/accept`] = () => json(410, { error: 'invite_expired' });
    await open();
    expectOpen();
    expect($('#login-tab-signup')!.getAttribute('aria-selected')).toBe('true');
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
    submit();
    await settle();
    expect(count(`POST ${A}/api/invites/tok1/accept`)).toBe(1);
    expect(calls.some((c) => c.endsWith('/api/auth/register'))).toBe(false);
    expectOpen();
  });
});

describe('a server URL that changes', () => {
  it('follows the current server, debounced', async () => {
    routes[`GET ${A}/api/info`] = info('invite-only');
    routes[`GET ${B}/api/info`] = info('open');
    await open({});
    fill('lumi-server-url', A);
    await settle(DEBOUNCE);
    expectClosed();
    fill('lumi-server-url', 'https://b.wor');
    expectOpen(); // unknown again at once
    fill('lumi-server-url', B);
    await settle(DEBOUNCE);
    expectOpen();
    expect(calls.some((c) => c.includes('b.wor/'))).toBe(false);
    fill('lumi-server-url', `${A}/`);
    await settle(DEBOUNCE);
    expectClosed();
  });

  it('ignores a late answer from an earlier server', async () => {
    const late = held('invite-only');
    routes[`GET ${A}/api/info`] = late.reply;
    routes[`GET ${B}/api/info`] = info('open');
    await open({});
    fill('lumi-server-url', A);
    await settle(DEBOUNCE);
    // The blur probe of A is waiting too: it must not describe B later.
    $('#lumi-server-url')!.dispatchEvent(new FocusEvent('blur'));
    fill('lumi-server-url', B);
    await settle(DEBOUNCE);
    late.release();
    await settle();
    expectOpen();
    expect($('[data-testid="server-info"]')).toBeNull();
    expect($('.server-note')).toBeNull();
  });

  it('typing in the server field keeps its focus when that server is closed', async () => {
    routes[`GET ${A}/api/info`] = info('invite-only');
    await open({});
    $('#lumi-server-url')!.focus();
    fill('lumi-server-url', A);
    await settle(DEBOUNCE);
    expectClosed();
    expect(document.activeElement?.id).toBe('lumi-server-url');
  });
});

describe('closing while the view is open', () => {
  it.each(['login-tab-signup', 'lumi-display'])('focus on %s moves to a field that stays', async (id) => {
    const h = held('invite-only');
    routes[`GET ${A}/api/info`] = h.reply;
    await open();
    $('#login-tab-signup')!.click();
    flushSync();
    fill('lumi-username', 'ana');
    $(`#${id}`)!.focus();
    expect(document.activeElement?.id).toBe(id);
    h.release();
    await settle();
    expectClosed();
    expect($<HTMLInputElement>('#lumi-username')!.value).toBe('ana');
    expect(document.activeElement?.id).toBe('lumi-password');
  });

  it('403 registration_closed: closed state, username kept, focus on the password, info read again', async () => {
    let now = 'open';
    routes[`GET ${A}/api/info`] = () => info(now)() as Response;
    routes[`POST ${A}/api/auth/register`] = () => json(403, { error: 'registration_closed' });
    await open();
    $('#login-tab-signup')!.click();
    flushSync();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
    now = 'invite-only';
    submit();
    await settle();
    expectClosed();
    expect($('[role="alert"]')?.textContent).toBe(REFUSED);
    expect($<HTMLInputElement>('#lumi-username')!.value).toBe('ana');
    expect($<HTMLInputElement>('#lumi-password')!.value).toBe('');
    expect(document.activeElement?.id).toBe('lumi-password');
    expect(count(`GET ${A}/api/info`)).toBe(2);
    expect(accounts.list).toHaveLength(0);
  });

  it('403 with the refresh failing stays closed', async () => {
    routes[`GET ${A}/api/info`] = info('open');
    routes[`POST ${A}/api/auth/register`] = () => {
      routes[`GET ${A}/api/info`] = () => { throw new TypeError('Failed to fetch'); };
      return json(403, { error: 'registration_closed' });
    };
    await open();
    $('#login-tab-signup')!.click();
    flushSync();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
    submit();
    await settle();
    expectClosed();
  });

  it('a sign-up sent before the policy is known is never turned into a sign-in', async () => {
    const h = held('invite-only');
    routes[`GET ${A}/api/info`] = h.reply;
    await open();
    $('#login-tab-signup')!.click();
    flushSync();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
    submit();
    h.release();
    await settle();
    expectClosed();
    expect($('[role="alert"]')?.textContent).toBe(REFUSED);
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });
});
