// @vitest-environment jsdom
//
// The address names a book and a note (LGPD): it goes with the last account
// that signs out. A link opened while signed out waits for the sign-in.

import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import App from './App.svelte';
import { accounts } from './lib/accounts.svelte.ts';
import { auth } from './lib/auth.svelte.ts';
import './lib/forget-book.ts';
import './lib/nav/app-nav.svelte.ts';

let app: Record<string, any> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  vi.unstubAllGlobals();
});
const add = (who: string) =>
  accounts.add({ server_url: `https://${who}.example`, username: who, user_id: who, display_name: who, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');

it('the hash goes with the last account, not before', async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ protocol: 1, vaults: [] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  history.replaceState(null, '', '/#/b/livro/nota');
  app = mount(App, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('#lumi-username')).toBeTruthy(), { timeout: 15_000 });
  expect(auth.authenticated).toBe(false);
  expect(location.hash).toBe('#/b/livro/nota');

  await add('ana');
  await add('bia');
  flushSync();
  history.replaceState(null, '', '/#/b/livro/nota');
  await accounts.forget('https://ana.example#ana');
  flushSync();
  expect(location.hash).toBe('#/b/livro/nota');
  await accounts.forget('https://bia.example#bia');
  flushSync();
  expect(location.hash).toBe('');
});
