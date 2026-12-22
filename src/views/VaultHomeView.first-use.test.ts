// @vitest-environment jsdom
//
// The palette, the context menu and the leader maps' commands are lazy
// chunks preloaded when idle. Used before they arrive, they own the
// keyboard at once: nothing typed is lost or reaches the note, Esc gives
// up, and a chunk that cannot load gives the keyboard back.

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

type Lazy = import('./vault/lazy.svelte.ts').LazyComponent<never>;
/** Per test: when each chunk arrives (or fails). */
const net = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, loads: 0, palette: null as unknown, menu: null as unknown }));
vi.mock('./vault/chunks.ts', async (importOriginal) => {
  const via = (k: 'palette' | 'menu') => ({
    get current() { return (net[k] as Lazy).current; },
    get ready() { return (net[k] as Lazy).ready; },
    preload: () => (net[k] as Lazy).preload(),
  });
  return {
    ...(await importOriginal<typeof import('./vault/chunks.ts')>()),
    ShellPalette: via('palette'),
    ShellMenu: via('menu'),
    loadPaletteCommands: () => net.gate.then(() => import('./vault/palette-commands.ts')),
    // The idle preload never comes to the rescue here.
    preloadBookChunks: () => {},
  };
});
vi.mock('../lib/dates/settings-api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/dates/settings-api.ts')>()),
  getBookSettings: vi.fn(async () => ({})),
}));
vi.mock('../lib/api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/api.ts')>()),
  listNotes: vi.fn(),
  getNoteContent: vi.fn(),
}));

import VaultHomeView from './VaultHomeView.svelte';
import { lazyComponent } from './vault/lazy.svelte.ts';
import * as api from '../lib/api.ts';
import { vaults } from '../lib/vaults.svelte.ts';
import { notes } from '../lib/notes.svelte.ts';
import { accounts } from '../lib/accounts.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { toasts } from '../lib/toasts.svelte.ts';
import { runShellCommand } from '../lib/cmdline.ts';
import { LAST_NOTE_KEY } from '../lib/book-home.ts';
import { editorSettings } from '../lib/editor-settings.svelte.ts';

const proto = Element.prototype as unknown as Record<string, unknown>;
proto.getAnimations ??= () => [];
proto.animate ??= () => ({ finished: Promise.resolve(), cancel() {}, finish() {}, onfinish: null, playState: 'finished' });

let target: HTMLElement;
let cmp: Record<string, any> | null = null;
let open: () => void;
let fail: () => void;

/** Close the gate: the chunks wait for `open()` or `fail()`. */
function hold(): void {
  net.gate = new Promise((res, rej) => {
    open = res;
    fail = () => rej(new TypeError('Failed to fetch dynamically imported module'));
  });
  net.gate.catch(() => {});
}
const rounds = async (n = 4): Promise<void> => {
  for (let i = 0; i < n; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
};
const until = async <T>(fn: () => T | null | undefined | false): Promise<T> => {
  let v: T | null | undefined | false = null;
  await vi.waitFor(() => { flushSync(); v = fn(); if (!v) throw new Error('not yet: ' + fn); }, { timeout: 8000 });
  return v as unknown as T;
};
function key(k: string): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
}
const input = () => target.querySelector<HTMLInputElement>('[role="dialog"] input, .palette input');
const menu = () => target.querySelector<HTMLElement>('[data-testid="context-menu"]');
const reader = () => target.querySelector<HTMLElement>('.rendered');
const rightClick = () => reader()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));

beforeAll(async () => {
  await Promise.all([import('./vault/ShellPalette.svelte'), import('./vault/ShellMenu.svelte'), import('../components/ToastItems.svelte')]);
}, 120_000);

beforeEach(async () => {
  localStorage.clear();
  net.loads = 0;
  net.palette = lazyComponent(() => (net.loads++, net.gate.then(() => import('./vault/ShellPalette.svelte')) as never));
  net.menu = lazyComponent(() => (net.loads++, net.gate.then(() => import('./vault/ShellMenu.svelte')) as never));
  hold();
  const at = '2026-01-01T00:00:00Z';
  vi.mocked(api.listNotes).mockResolvedValue({ notes: [{ id: 'one', vault_id: 'v1', path: 'one.md', title: 'One', created_at: at, updated_at: at }], limit: 500, offset: 0 });
  vi.mocked(api.getNoteContent).mockResolvedValue({ id: 'one', vault_id: 'v1', path: 'one.md', frontmatter: {}, body: 'body' } as never);
  await accounts.add({ server_url: 'https://lumi.work.com', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: at, expires_at: null, remember: false }, 'tk');
  books.addCreated({ id: 'v1', name: 'Vault', slug: 'vault', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
  books.setActive('v1');
  editorSettings.update({ onBookOpen: 'last_note' });
  localStorage.setItem(LAST_NOTE_KEY + 'v1', 'one');
  target = document.body.appendChild(document.createElement('div'));
  cmp = mount(VaultHomeView, { target });
  await until(() => reader()?.textContent?.includes('body'));
  await rounds();
});

afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  uiState.settings = null;
  uiState.accountSwitcher = false;
  await notes.openVault(null);
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  vaults.clear();
  toasts.clear();
  editorSettings.update({ onBookOpen: 'root' });
});

describe('the palette before its chunk is in', () => {
  it('keeps what is typed as the query, the note untouched', async () => {
    key(' ');
    await rounds();
    for (const k of 'agxe') expect(key(k).defaultPrevented).toBe(true);
    key('Backspace');
    key('Backspace');
    expect(input()).toBeNull();
    open();
    expect((await until(input)).value).toBe('ag');
    await until(() => document.activeElement === input());
  });

  it('a leader sequence typed ahead runs its command, with no palette left', async () => {
    key(' ');
    await rounds();
    key('u');
    open();
    await until(() => uiState.accountSwitcher);
    await rounds();
    expect(input()).toBeNull();
  });

  it('Enter waits too, and runs what the query finds', async () => {
    key(' ');
    await rounds();
    for (const k of 'atalhos') key(k);
    expect(key('Enter').defaultPrevented).toBe(true);
    key('x'); // after Enter: nobody's
    open();
    await until(() => uiState.helpOpen);
    expect(input()).toBeNull();
    expect(notes.selectedID).toBe('one');
    uiState.helpOpen = false;
  });

  it('`;` first is the command line', async () => {
    key(' ');
    await rounds();
    for (const k of ';zoom') key(k);
    open();
    expect((await until(input)).value).toBe('zoom');
  });

  it('Esc gives up: nothing opens later and the note has its keys', async () => {
    key(' ');
    await rounds();
    key('Escape');
    await rounds();
    open();
    await rounds(8);
    expect(input()).toBeNull();
    key(',');
    expect(uiState.settings).not.toBeNull();
  });

  it('a failed load says so, gives the keyboard back and the next try loads again', async () => {
    key(' ');
    await rounds();
    fail();
    await until(() => toasts.list.some((t) => t.text.includes('tente de novo')));
    const tries = net.loads;
    hold();
    open();
    await rounds();
    key(' ');
    await until(input);
    expect(net.loads).toBeGreaterThan(tries);
  });
});

describe('the context menu before its chunk is in', () => {
  it('opens on the note when it arrives and acts on the keys pressed meanwhile', async () => {
    rightClick();
    await rounds();
    key('j');
    open();
    const m = await until(menu);
    await until(() => m.contains(document.activeElement));
    await rounds();
    expect([...m.querySelectorAll('[role="menuitem"]')].indexOf(document.activeElement!)).toBe(1);
  });

  it('Esc and a failed load both give the keyboard back', async () => {
    rightClick();
    await rounds();
    key('Escape');
    await rounds();
    rightClick();
    await rounds();
    fail();
    await until(() => toasts.list.some((t) => t.text.includes('tente de novo')));
    expect(menu()).toBeNull();
    key(',');
    expect(uiState.settings).not.toBeNull();
  });
});

describe('the leader maps’ commands (`:lumirun`)', () => {
  it('load once and run; later ones answer at once', async () => {
    expect(runShellCommand('account-switch')).toBe(true);
    expect(uiState.accountSwitcher).toBe(false);
    open();
    await until(() => uiState.accountSwitcher);
    expect(runShellCommand('nope')).toBe(false);
  });

  it('say so when the command does not exist or cannot load', async () => {
    runShellCommand('nope');
    fail();
    await until(() => toasts.list.some((t) => t.text.includes('tente de novo')));
    hold();
    open();
    runShellCommand('nope');
    await until(() => toasts.list.some((t) => t.text.includes('indisponível aqui')));
  });
});
