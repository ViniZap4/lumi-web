// @vitest-environment jsdom
//
// Closing "Adicionar servidor…" by its backdrop never contacts the address
// still being typed: the press does not take the focus from the field.

import 'fake-indexeddb/auto';
import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import App from './App.svelte';
import { accounts } from './lib/accounts.svelte.ts';
import { uiState } from './lib/uistate.svelte.ts';

let app: Record<string, any> | null = null;
afterEach(() => {
  if (app) void unmount(app);
  vi.unstubAllGlobals();
});
/** A press as the browser does it: not prevented, the focus leaves the field. */
function press(el: Element): MouseEvent {
  const e = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  el.dispatchEvent(e);
  if (!e.defaultPrevented) (document.activeElement as HTMLElement | null)?.blur();
  return e;
}

it('a press on the backdrop asks nothing and closes; one inside works as ever', async () => {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(String(url));
    return new Response(JSON.stringify({ protocol: 1, vaults: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  await accounts.add({ server_url: 'https://ana.example', username: 'ana', user_id: 'ana', display_name: 'ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
  app = mount(App, { target: document.body });
  uiState.accountModal = { server: null, username: null };
  await vi.waitFor(() => expect(document.querySelector('.modal-overlay #lumi-server-url')).toBeTruthy(), { timeout: 15_000 });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);

  expect(press(document.querySelector('.modal-overlay #lumi-username')!).defaultPrevented).toBe(false);
  const field = document.querySelector<HTMLInputElement>('.modal-overlay #lumi-server-url')!;
  field.focus();
  field.value = 'https://b.wor';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  const overlay = document.querySelector<HTMLElement>('.modal-overlay')!;
  press(overlay);
  overlay.click();
  flushSync();
  await new Promise((r) => setTimeout(r, 450));
  expect(uiState.accountModal).toBeNull();
  expect(calls.filter((c) => c.includes('b.wor'))).toEqual([]);
});
