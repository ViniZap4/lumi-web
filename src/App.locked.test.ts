// @vitest-environment jsdom
//
// Opening a link that names another server in a fixed-server build
// (LUMI-365): the sign-in says why, the address is cleaned (its invite must
// not be tried here) and nothing reaches the other server.

import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

vi.hoisted(() => {
  vi.stubEnv('VITE_LUMI_SERVER_LOCKED', 'true');
  vi.stubEnv('VITE_LUMI_SERVER_URL', 'https://lumi.example.com');
});

import App from './App.svelte';
import { accounts } from './lib/accounts.svelte.ts';
import { uiState } from './lib/uistate.svelte.ts';

const SAYS = 'Este lumi funciona só com o servidor dele. O link aponta para outro servidor.';
let app: Record<string, any> | null = null;
afterEach(async () => {
  if (app) await unmount(app);
  // The account asked for this module (offline.svelte.ts `claim`): it ends here,
  // not in the next test file.
  await import('./lib/conv-local.ts');
  await new Promise((r) => setTimeout(r));
  vi.unstubAllGlobals();
});

it('signed out: the sign-in says it; signed in: a notice does', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (u: string) => (calls.push(String(u)), new Response(JSON.stringify({ protocol: 1, vaults: [] }), { status: 200, headers: { 'content-type': 'application/json' } })));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  history.replaceState(null, '', '/?server=https://other.example&invite=tok#/b/x/n');
  app = mount(App, { target: document.body });
  await vi.waitFor(() => expect(document.querySelector('[data-testid="other-server"]')?.textContent).toBe(SAYS), { timeout: 15_000 });
  expect(location.pathname + location.search + location.hash).toBe('/');
  expect(document.querySelectorAll('.invite-banner')).toHaveLength(1); // no invite form
  expect(document.querySelector('#lumi-server-url')).toBeNull();

  await accounts.add({ server_url: 'https://lumi.example.com', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
  flushSync();
  history.replaceState(null, '', '/#/b/x/n?server=other.example');
  window.dispatchEvent(new Event('hashchange'));
  expect(uiState.notice).toBe(SAYS);
  expect(location.hash).toBe('');
  expect(calls.filter((c) => !c.startsWith('https://lumi.example.com/'))).toEqual([]);
});
