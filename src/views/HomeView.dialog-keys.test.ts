// @vitest-environment jsdom
//
// Início → "Novo livro": the name typed right after the key or the click is
// the name, also while the dialog's chunk is still on its way. It used to
// close the dialog (the q), open another one (the s) or another book (⏎).

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const gate = vi.hoisted(() => {
  let open = (): void => {};
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open: () => open() };
});
vi.mock('../components/VaultCreateModal.svelte', async (orig) => {
  await gate.wait;
  return orig();
});

import HomeView from './HomeView.svelte';
import { accounts } from '../lib/accounts.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';

let cmp: Record<string, any>;
/** A real key: it goes where the focus is, and types if nobody stops it. */
function type(text: string): void {
  for (const key of text) {
    const el = document.activeElement ?? document.body;
    const free = el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    if (free && el instanceof HTMLInputElement) {
      el.value += key;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    flushSync();
  }
}
const dialog = () => document.querySelector('[data-testid="vault-create"]');
const name = () => dialog()?.querySelector<HTMLInputElement>('input[required]');

beforeEach(async () => {
  accounts.list = [{ key: 'https://a.example#ana', server_url: 'https://a.example', username: 'ana', user_id: 'u', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true, status: 'ok', statusReason: null }];
  cmp = mount(HomeView, { target: document.body });
  await tick();
});
afterEach(() => {
  void unmount(cmp);
  document.body.innerHTML = '';
  accounts.list = [];
  uiState.createBookOpen = uiState.accountSwitcher = false;
});

// One gate for the file: this test runs before the chunk is there.
it('"Pesquisa" typed while the dialog loads is the name, and Esc gives up', async () => {
  type('a');
  type('x');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  flushSync();
  expect(uiState.createBookOpen).toBe(false);

  type('a');
  expect(uiState.createBookOpen).toBe(true);
  type('Pesq');
  gate.open();
  await vi.waitFor(() => expect(name()?.value).toBe('Pesq'));
  type('uisa');
  expect(name()!.value).toBe('Pesquisa');
  expect(uiState.createBookOpen).toBe(true);
  expect(uiState.accountSwitcher).toBe(false);
});

it.each([
  ['a', () => type('a')],
  ['a click on the button', () => {
    const b = document.querySelector<HTMLButtonElement>('[data-testid="home-no-books"] button')!;
    b.focus();
    b.click();
    flushSync();
  }],
])('opened with %s, "Pesquisa" is the name and no other dialog opens', async (_how, open) => {
  open();
  await vi.waitFor(() => expect(dialog()).not.toBeNull());
  type('Pesquisa');
  expect(name()!.value).toBe('Pesquisa');
  expect(uiState.createBookOpen).toBe(true);
  expect(uiState.accountSwitcher).toBe(false);
});
