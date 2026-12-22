// @vitest-environment jsdom
//
// The sign-in of a fixed-server build (LUMI-365): no server field, address or
// note about it; the signup policy still follows the server; when it does not
// answer, one sentence and a retry that keeps the focus.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

vi.hoisted(() => {
  vi.stubEnv('VITE_LUMI_SERVER_LOCKED', 'true');
  vi.stubEnv('VITE_LUMI_SERVER_URL', 'https://lumi.example.com');
});

import LoginView from './LoginView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { auth } from '../lib/auth.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';

const S = 'https://lumi.example.com';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let calls: string[];
let info: () => Response;
const $ = <T extends HTMLElement = HTMLElement>(s: string) => target.querySelector<T>(s);

async function settle(): Promise<void> {
  for (let i = 0; i < 8; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 2));
  }
  flushSync();
}
async function open(props: Record<string, unknown> = {}): Promise<void> {
  cmp = mount(LoginView, { target, props });
  await settle();
}
function fill(id: string, value: string): void {
  const el = $<HTMLInputElement>('#' + id)!;
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

beforeEach(async () => {
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  target = document.body.appendChild(document.createElement('div'));
  calls = [];
  info = () => json(200, { protocol: 1, registration: 'open' });
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? 'GET'} ${url}`);
    if (url === `${S}/api/info`) return info();
    if (url === `${S}/api/auth/login`) return json(200, { token: 'tk', expires_at: '2030-01-01T00:00:00Z', user: { id: 'u1', username: 'ana', display_name: 'Ana' } });
    return json(404, { error: 'not_found' });
  });
});
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  uiState.otherServer = false;
  history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('nothing about the server to see or change', () => {
  it('no field, address or note; the focus starts on the user name', async () => {
    await open();
    expect($('#lumi-server-url')).toBeNull();
    expect(target.textContent).not.toContain('lumi.example.com');
    expect(target.textContent).not.toMatch(/https?:/);
    expect(document.activeElement?.id).toBe('lumi-username');
  });

  it('a preset for another server is ignored', async () => {
    await open({ presetServer: 'https://other.example', embedded: true });
    expect($('.embedded-title')?.textContent).toBe('Adicionar conta');
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    $('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(accounts.list.map((a) => a.key)).toEqual([`${S}#ana`]);
    expect(calls.some((c) => c.includes('other.example'))).toBe(false);
  });
});

describe('the signup policy follows the fixed server', () => {
  it('open: both tabs; closed: the note', async () => {
    await open();
    expect([...target.querySelectorAll('[role="tab"]')].map((b) => b.textContent?.trim())).toEqual(['Entrar', 'Criar conta']);
    void unmount(cmp!);
    info = () => json(200, { protocol: 1, registration: 'closed' });
    await open();
    expect($('[role="tablist"]')).toBeNull();
    expect($('[data-testid="signup-closed"]')?.textContent).toContain('convite');
  });
});

describe('the server does not answer', () => {
  it('one sentence and a retry; the button keeps the focus until it answers, then the form has it', async () => {
    info = () => { throw new TypeError('down'); };
    await open();
    const note = () => $('[data-testid="server-unreachable"]');
    expect(note()?.textContent?.replace(/\s+/g, ' ').trim()).toBe('O servidor não respondeu. Tentar de novo');
    expect(target.querySelectorAll('[role="alert"]')).toHaveLength(1);
    const retry = note()!.querySelector('button')!;
    retry.focus();
    const before = calls.length;
    retry.click();
    await settle();
    expect(calls.length).toBe(before + 1);
    expect(document.activeElement).toBe(note()!.querySelector('button'));
    info = () => json(200, { protocol: 1, registration: 'open' });
    note()!.querySelector('button')!.click();
    await settle();
    expect(note()).toBeNull();
    expect(document.activeElement?.id).toBe('lumi-username');
  });

  it('sending asks again and signs in when it is back', async () => {
    info = () => { throw new TypeError('down'); };
    await open();
    fill('lumi-username', 'ana');
    fill('lumi-password', 'pw');
    info = () => json(200, { protocol: 1 });
    $('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(auth.lastError).toBeNull();
    expect(accounts.list.map((a) => a.username)).toEqual(['ana']);
  });
});

it('says when a link named another server', async () => {
  uiState.otherServer = true;
  await open();
  expect($('[data-testid="other-server"]')?.textContent).toBe('Este lumi funciona só com o servidor dele. O link aponta para outro servidor.');
});
