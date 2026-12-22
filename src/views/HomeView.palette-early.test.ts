// @vitest-environment jsdom
//
// Início: keys typed after Space while the palette's chunk still loads are
// kept (`Space u` typed fast must open the account switcher).

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

// Holds the palette's chunk back until a test lets it in.
const gate = vi.hoisted(() => {
  let open = (): void => {};
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open: () => open() };
});
vi.mock('../components/CommandPalette.svelte', async (orig) => {
  await gate.wait;
  return await orig();
});

import HomeView from './HomeView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';

let cmp: Record<string, any>;
const press = (key: string) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  window.dispatchEvent(e);
  flushSync();
  return e;
};
const input = () => document.querySelector<HTMLInputElement>('[data-testid="palette"] input');

beforeEach(async () => {
  accounts.list = [{ key: 'https://a.example#ana', server_url: 'https://a.example', username: 'ana', user_id: 'u', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true, status: 'ok', statusReason: null }];
  cmp = mount(HomeView, { target: document.body });
  await tick();
});
afterEach(() => {
  void unmount(cmp);
  document.body.innerHTML = '';
  accounts.list = [];
  uiState.accountSwitcher = false;
});

it('Space u runs at once, Escape leaves, and a search arrives in the palette', async () => {
  press(' ');
  expect(press('u').defaultPrevented).toBe(true);
  expect(uiState.accountSwitcher).toBe(true);
  uiState.accountSwitcher = false;

  press(' ');
  press('x');
  press('Escape');
  press(' ');
  for (const k of ['t', 'e', 'x', 'Backspace', 'm']) press(k);
  expect(press('Tab').defaultPrevented).toBe(false);
  expect(uiState.accountSwitcher).toBe(false);
  gate.open();
  await vi.waitFor(() => expect(input()?.value).toBe('tem'), { timeout: 10_000 });
});
