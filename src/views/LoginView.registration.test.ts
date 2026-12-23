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

describe('the acceptance of the terms', () => {
  const box = () => $<HTMLInputElement>('.consent input');
  const accept = () => {
    fill('lumi-tos', '2026-01');
    const privacy = $<HTMLInputElement>('#lumi-tos + input')!;
    privacy.value = '2026-02';
    privacy.dispatchEvent(new Event('input', { bubbles: true }));
    box()!.click();
    flushSync();
  };

  it('LGPD: an invite asks for it from the start, and the first try sends both versions', async () => {
    window.history.replaceState({}, '', '/?invite=tok1');
    let sent: any = null;
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
      if (url.endsWith('/accept')) sent = JSON.parse(String(init.body));
      return real(url, init);
    });
    routes[`GET ${A}/api/info`] = info('invite-only');
    routes[`POST ${A}/api/invites/tok1/accept`] = () => json(410, { error: 'invite_expired' });
    await open();
    expect($('.consent')!.textContent!.trim()).toBe('Aceito os Termos de Uso e a Política de Privacidade.');
    expect(box()!.checked).toBe(false);
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
    accept();
    submit();
    await settle();
    expect(sent.consent).toMatchObject({ tos_version: '2026-01', privacy_version: '2026-02' });
    $('#login-tab-signin')!.click();
    flushSync();
    expect($('.consent')).toBeNull();
  });

  it('LGPD: what was accepted for one server is never kept for another', async () => {
    window.history.replaceState({}, '', '/?invite=tok1');
    await open({});
    accept();
    expect(box()!.checked).toBe(true);
    fill('lumi-server-url', B);
    expect(box()!.checked).toBe(false);
    expect($<HTMLInputElement>('#lumi-tos')!.value).toBe('');
    expect($<HTMLInputElement>('#lumi-tos + input')!.value).toBe('');
  });
});

describe('a server URL that changes', () => {
  /** The person leaves the field: the address is what they meant. */
  const leave = async (url: string) => {
    fill('lumi-server-url', url);
    $('#lumi-server-url')!.dispatchEvent(new FocusEvent('blur'));
    await settle();
  };

  it('an address still being typed is never contacted, however long the pause; leaving the field asks', async () => {
    await open({});
    calls = [];
    for (const typed of ['https://b', 'https://b.wor', B]) {
      fill('lumi-server-url', typed);
      await settle(DEBOUNCE);
    }
    expect(calls).toEqual([]);
    routes[`GET ${B}/api/info`] = info('invite-only');
    await leave(B);
    expect(count(`GET ${B}/api/info`)).toBe(1);
    expectClosed();
    // Its sign-in providers too, once the field is left.
    await settle(DEBOUNCE);
    expect(calls.every((c) => c.includes(`${B}/`))).toBe(true);
  });

  it('follows the current server', async () => {
    routes[`GET ${A}/api/info`] = info('invite-only');
    routes[`GET ${B}/api/info`] = info('open');
    await open({});
    await leave(A);
    expectClosed();
    fill('lumi-server-url', 'https://b.wor');
    expectOpen(); // unknown again at once
    await leave(B);
    expectOpen();
    await leave(`${A}/`);
    expectClosed();
  });

  it('ignores a late answer from an earlier server', async () => {
    const late = held('invite-only');
    routes[`GET ${A}/api/info`] = late.reply;
    routes[`GET ${B}/api/info`] = info('open');
    await open({});
    // The probe of A is waiting: it must not describe B later.
    await leave(A);
    fill('lumi-server-url', B);
    late.release();
    await settle();
    expectOpen();
    expect($('[data-testid="server-info"]')).toBeNull();
    expect($('.server-note')).toBeNull();
  });

  it('the server field keeps its focus when its server turns out closed', async () => {
    const h = held('invite-only');
    routes[`GET ${location.origin}/api/info`] = h.reply;
    await open({});
    $('#lumi-server-url')!.focus();
    h.release();
    await settle();
    expectClosed();
    expect(document.activeElement?.id).toBe('lumi-server-url');
  });
});

describe('leaving the server field without meaning its address', () => {
  it('closed by Esc: a browser that blurs a field as it is removed asks nothing', async () => {
    await open({});
    fill('lumi-server-url', 'https://b.wor');
    calls = [];
    const field = $('#lumi-server-url')!;
    field.focus();
    const root = target.firstElementChild as HTMLElement;
    const blurred = vi.fn();
    const remove = root.remove.bind(root);
    root.remove = () => {
      field.dispatchEvent(new FocusEvent('blur'));
      blurred();
      remove();
    };
    void unmount(cmp!);
    cmp = null;
    await settle(DEBOUNCE);
    expect(blurred).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });

  const blur = (init: FocusEventInit = {}) => $('#lumi-server-url')!.dispatchEvent(new FocusEvent('blur', init));

  it('the window itself lost the focus: nothing is asked; leaving the field later asks', async () => {
    await open({});
    fill('lumi-server-url', 'https://b.wor');
    calls = [];
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    blur();
    await settle(DEBOUNCE);
    expect(calls).toEqual([]);
    focus.mockRestore();
    fill('lumi-server-url', B);
    $('#lumi-server-url')!.focus();
    blur();
    await settle();
    expect(count(`GET ${B}/api/info`)).toBe(1);
  });

  it('the focus went to "Cancelar", by Tab or by the pointer: nothing is asked', async () => {
    const cancelled = vi.fn();
    await open({ oncancel: cancelled });
    fill('lumi-server-url', 'https://b.wor');
    calls = [];
    const cancel = $<HTMLButtonElement>('button.cancel')!;
    blur({ relatedTarget: cancel });
    // Some browsers do not focus a pressed button: the field keeps the focus.
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    cancel.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    cancel.click();
    await settle(DEBOUNCE);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
  });
});

describe('what is sent is what was submitted', () => {
  async function signup(): Promise<void> {
    $('#login-tab-signup')!.click();
    flushSync();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
  }
  const bodies: string[] = [];
  const register = (at: string) => {
    bodies.length = 0;
    const was = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (init.method === 'POST') bodies.push(`${url} ${init.body}`);
      return was(url, init);
    });
    routes[`POST ${at}/api/auth/register`] = () => json(400, { error: 'invalid' });
  };

  it('to the server, and with the name and password, of the moment it was sent; nothing in the form answers meanwhile', async () => {
    routes[`GET ${A}/api/info`] = info('open');
    routes[`GET ${B}/api/info`] = info('open');
    register(A);
    routes[`POST ${B}/api/auth/register`] = () => json(400, { error: 'invalid' });
    await open({});
    fill('lumi-server-url', A);
    await signup();
    const h = held('open');
    routes[`GET ${A}/api/info`] = h.reply;
    submit();
    await settle();
    for (const el of target.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, [role="tab"], button[type="submit"]')) expect(el.disabled, el.id || el.textContent!).toBe(true);
    // Something that writes in a disabled field all the same (a password manager).
    fill('lumi-server-url', B);
    fill('lumi-username', 'bia');
    fill('lumi-password', 'another-password');
    h.release();
    await settle();
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toContain(`${A}/api/auth/register`);
    expect(bodies[0]).toContain('"username":"ana"');
    expect(bodies[0]).toContain('"password":"long-password"');
    expect(bodies[0]).not.toMatch(/bia|another/);
  });

  it('the policy is read again right before: closed since the view opened, nothing goes out', async () => {
    routes[`GET ${A}/api/info`] = info('open');
    register(A);
    await open();
    await signup();
    $('#lumi-server-url')!.dispatchEvent(new FocusEvent('blur')); // already probed
    await settle();
    routes[`GET ${A}/api/info`] = info('invite-only');
    submit();
    await settle();
    expect(bodies).toEqual([]);
    expectClosed();
    expect($('[role="alert"]')?.textContent).toBe(REFUSED);
    expect($<HTMLInputElement>('#lumi-password')!.value).toBe('');
  });

  it('the answer it waited for decides, whatever else is asked meanwhile', async () => {
    routes[`GET ${A}/api/info`] = info('open');
    routes[`GET ${B}/api/info`] = info('open');
    register(A);
    await open({});
    fill('lumi-server-url', A);
    await signup();
    const h = held('invite-only');
    routes[`GET ${A}/api/info`] = h.reply;
    submit();
    await settle();
    fill('lumi-server-url', B);
    $('#lumi-server-url')!.dispatchEvent(new FocusEvent('blur'));
    await settle();
    h.release();
    await settle();
    expect(bodies).toEqual([]);
    expect($('[role="alert"]')?.textContent).toBe(REFUSED);
  });

  it('closed (Esc, "Cancelar") while the policy is being read: nothing goes out', async () => {
    routes[`GET ${A}/api/info`] = info('open');
    register(A);
    await open();
    await signup();
    const h = held('open');
    routes[`GET ${A}/api/info`] = h.reply;
    submit();
    await settle();
    unmount(cmp!);
    cmp = null;
    h.release();
    await settle();
    expect(bodies).toEqual([]);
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
    fill('lumi-password', 'long-password');
    $(`#${id}`)!.focus();
    expect(document.activeElement?.id).toBe(id);
    h.release();
    await settle();
    expectClosed();
    expect($<HTMLInputElement>('#lumi-username')!.value).toBe('ana');
    // A password made up for a new account is not one to sign in with.
    expect($<HTMLInputElement>('#lumi-password')!.value).toBe('');
    expect(document.activeElement?.id).toBe('lumi-password');
  });

  it('403 registration_closed: closed state, username kept, focus on the password, info read again', async () => {
    let now = 'open';
    routes[`GET ${A}/api/info`] = () => info(now)() as Response;
    // It closes between the read and the request.
    routes[`POST ${A}/api/auth/register`] = () => ((now = 'invite-only'), json(403, { error: 'registration_closed' }));
    await open();
    $('#login-tab-signup')!.click();
    flushSync();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'long-password');
    submit();
    await settle();
    expectClosed();
    expect($('[role="alert"]')?.textContent).toBe(REFUSED);
    expect($<HTMLInputElement>('#lumi-username')!.value).toBe('ana');
    expect($<HTMLInputElement>('#lumi-password')!.value).toBe('');
    expect(document.activeElement?.id).toBe('lumi-password');
    expect(count(`GET ${A}/api/info`)).toBe(3);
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
