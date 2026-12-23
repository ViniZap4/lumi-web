// @vitest-environment jsdom
//
// Back from a provider with a refusal: the form says why, whichever of the
// two lazy files comes first, and only once.

import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import { auth } from '../../lib/auth.svelte.ts';
import { handleSsoReturn } from '../../lib/sso-return.ts';
import LoginView from '../LoginView.svelte';
import ts from '../../lib/i18n/catalog/sso.ts';

let cmp: Record<string, unknown> | null = null;
const target = document.createElement('div');
const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};
const open = async () => {
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 404 }));
  document.body.appendChild(target);
  cmp = mount(LoginView, { target, props: {} });
  await settle();
};
const leave = () => {
  if (cmp) void unmount(cmp);
  cmp = null;
  flushSync();
};
const said = () => target.querySelector('.login-error')?.textContent ?? '';
afterEach(() => {
  leave();
  auth.lastError = null;
  vi.unstubAllGlobals();
});

it('the answer first, the form second: the sentence is there', async () => {
  await handleSsoReturn('#sso_error=sso_not_provisioned');
  await open();
  expect(said()).toContain('não tem acesso a este servidor');
});

it('the form first, the answer second: the same', async () => {
  await open();
  await handleSsoReturn('#sso_error=sso_not_provisioned');
  await settle();
  expect(said()).toContain('não tem acesso a este servidor');
});

it('leaving and coming back: the old sentence is gone', async () => {
  await handleSsoReturn('#sso_error=sso_not_provisioned');
  await open();
  leave();
  await open();
  expect(said()).toBe('');
});

it('a code that lumi does not know is never shown', async () => {
  for (const code of ['call_555_1234_now', 'constructor', 'toString']) {
    await handleSsoReturn(`#sso_error=${code}`);
    await open();
    expect(said()).toBe(ts.sso.failed);
    leave();
  }
});

it('a sign-in that fails after the form is gone says nothing in the next one', async () => {
  let answer = () => {};
  await open();
  vi.stubGlobal('fetch', async (url: string | URL | Request) => {
    if (!String(url instanceof Request ? url.url : url).includes('/login')) return Response.json({ name: 'lumi', version: '1', registration: 'open' });
    await new Promise<void>((r) => (answer = r));
    return Response.json({ error: 'invalid_credentials' }, { status: 401 });
  });
  for (const [id, v] of [['lumi-username', 'ana'], ['lumi-password', 'segredo-ruim']]) {
    const el = target.querySelector<HTMLInputElement>(`#${id}`)!;
    el.value = v!;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const signIn = vi.spyOn(auth, 'signIn');
  target.querySelector('form')!.requestSubmit();
  await vi.waitFor(() => expect(signIn).toHaveBeenCalled());
  await settle();
  leave();
  answer();
  await expect(signIn.mock.results[0]!.value).rejects.toThrow();
  await open();
  expect(said()).toBe('');
  signIn.mockRestore();
});
