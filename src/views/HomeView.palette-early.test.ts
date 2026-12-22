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
type Cmd = import('../lib/palette.ts').PaletteCommand;
/** The commands the palette ran. */
const ran = vi.hoisted(() => ({ list: [] as string[] }));
vi.mock('../components/CommandPalette.svelte', async (orig) => {
  await gate.wait;
  const real = await orig<{ default: (...a: any[]) => unknown }>();
  const spied = (cs: Cmd[]) => cs.map((c) => ({ ...c, run: () => void ran.list.push(c.id) }));
  return { default: (at: unknown, props: object) => real.default(at, new Proxy(props, { get: (o, k, r) => (k === 'commands' ? spied(Reflect.get(o, k, r)) : Reflect.get(o, k, r)) })) };
});

import HomeView from './HomeView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';

let cmp: Record<string, any>;
const press = (key: string, mods: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods });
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

/** The same keys with the palette there. */
async function live(query: string, ...keys: string[]): Promise<string> {
  ran.list = [];
  press(' ');
  await vi.waitFor(() => expect(input()).not.toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(input()));
  input()!.value = query;
  input()!.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  for (const k of keys) input()!.dispatchEvent(new KeyboardEvent('keydown', { key: k.replace('Shift+', ''), shiftKey: k.startsWith('Shift+'), bubbles: true, cancelable: true }));
  flushSync();
  expect(ran.list).toHaveLength(1);
  return ran.list[0];
}

// One gate for the file: everything before `gate.open()` is before the chunk.
it('keys typed before the palette: leaders run at once, Escape leaves, and Enter runs the row they chose', async () => {
  press(' ');
  expect(press('u').defaultPrevented).toBe(true);
  expect(uiState.accountSwitcher).toBe(true);
  uiState.accountSwitcher = false;

  press(' ');
  press('x');
  press('Escape');

  // An erased character: `u` is a search now, not `Space u`.
  press(' ');
  press('x');
  press('Backspace');
  press('u');
  expect(uiState.accountSwitcher).toBe(false);
  press('Escape');

  // After a lost key no leader sequence runs either.
  press(' ');
  press('Dead');
  press('u');
  expect(uiState.accountSwitcher).toBe(false);
  press('Escape');

  press(' ');
  for (const k of ['t', 'e', 'x', 'ArrowDown', 'Backspace', 'm']) press(k);
  expect(press('Tab').defaultPrevented).toBe(true);
  press('Tab', { shiftKey: true });
  press('PageDown');
  press('Tab', { shiftKey: true });
  press('Enter', { repeat: true });
  press('Enter');
  expect(uiState.accountSwitcher).toBe(false);
  gate.open();
  await vi.waitFor(() => expect(ran.list).toHaveLength(1), { timeout: 10_000 });
  const [early] = ran.list;
  expect(input()).toBeNull();
  const first = await live('tem', 'Enter');
  expect(early).toBe(await live('tem', 'PageDown', 'Shift+Tab', 'Enter'));
  expect(early).not.toBe(first);
});
