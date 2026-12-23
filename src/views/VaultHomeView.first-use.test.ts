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
const net = vi.hoisted(() => ({ gate: Promise.resolve() as Promise<void>, loads: 0, palette: null as unknown, menu: null as unknown, ran: null as string[] | null, ws: null as unknown, onrun: () => {} }));
/** `net.ran` set: commands are noted there instead of run. */
vi.mock('./vault/palette-commands.ts', async (orig) => {
  const real = await orig<typeof import('./vault/palette-commands.ts')>();
  return { ...real, paletteCommands: (ws: never) => (net.ws = ws, real.paletteCommands(ws)).map((c) => ({ ...c, run: () => void (net.ran ? (net.onrun(), net.ran.push(c.id)) : c.run()) })) };
});
const convertOne = vi.hoisted(() => vi.fn());
vi.mock('./vault/links-ui.ts', async (orig) => ({ ...(await orig<object>()), convertOne }));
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
import { openLeader, runShellCommand } from '../lib/cmdline.ts';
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
function key(k: string, mods: KeyboardEventInit = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e;
}
const input = () => target.querySelector<HTMLInputElement>('[role="dialog"] input, .palette input');
const menu = () => target.querySelector<HTMLElement>('[data-testid="context-menu"]');
const reader = () => target.querySelector<HTMLElement>('.rendered');
const rightClick = () => reader()!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));

/** The shell's workspace, seen when a palette of this test opened. */
async function workspace() {
  open();
  key(' ');
  await until(input);
  await until(() => document.activeElement === input());
  key('Escape');
  await rounds();
  hold();
  return net.ws as import('./vault/workspace.svelte.ts').Workspace;
}

beforeAll(async () => {
  await Promise.all([import('./vault/ShellPalette.svelte'), import('./vault/ShellMenu.svelte'), import('../components/ToastItems.svelte')]);
}, 120_000);

beforeEach(async () => {
  localStorage.clear();
  net.loads = 0;
  net.ran = null;
  net.onrun = () => {};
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

  /** Space, the keys and Enter: the command that ran, or null. */
  async function ranBy(when: 'before' | 'after', keys: Array<string | [string, KeyboardEventInit]>): Promise<string | null> {
    net.ran = [];
    net.palette = lazyComponent(() => net.gate.then(() => import('./vault/ShellPalette.svelte')) as never);
    hold();
    if (when === 'after') { open(); await (net.palette as Lazy).preload(); }
    key(' ');
    await rounds();
    if (when === 'after') await until(() => document.activeElement === input());
    for (const k of [...keys, 'Enter']) {
      const [name, mods] = typeof k === 'string' ? [k] : k;
      const el = when === 'after' ? input() : null;
      if (el && !mods && name.length === 1) el.value += name;
      else if (el && name === 'Backspace') el.value = el.value.slice(0, -1);
      else { key(name, mods); continue; }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    }
    open();
    if (when === 'before') await (net.palette as Lazy).preload();
    await rounds(12);
    if (input()) { key('Escape'); await rounds(); return null; }
    return net.ran[0];
  }

  it('Tab, Shift+Tab, PageUp and PageDown choose the same command as with the palette there', async () => {
    await ranBy('after', ['x']); // the settings commands are in
    const seen = new Set<string | null>();
    for (const keys of [
      ['l', 'i'],
      ['l', 'i', 'Tab'],
      ['l', 'i', 'PageDown'],
      ['l', 'i', 'PageDown', ['Tab', { shiftKey: true }]],
      ['l', 'i', 'PageDown', 'PageUp', 'Tab', 'Tab'],
      ['l', 'i', 'v', 'ArrowDown', 'Backspace'],
    ] as Parameters<typeof ranBy>[1][]) {
      const id = await ranBy('before', keys);
      expect(id, String(keys)).toBeTruthy();
      expect(id, String(keys)).toBe(await ranBy('after', keys));
      seen.add(id);
    }
    expect(seen.size).toBe(5); // the last is the first again
  });

  it('nothing runs on an Enter alone, nor after a movement or a character that was dropped', async () => {
    expect(await ranBy('before', [])).toBeNull();
    expect(await ranBy('before', ['l', 'i', ['n', { ctrlKey: true }]])).toBeNull();
    expect(await ranBy('before', ['l', 'Dead', 'i'])).toBeNull();
    expect(await ranBy('before', ['l', ['@', { ctrlKey: true, altKey: true }]])).toBeNull();
  });

  it.each([[['x', 'Backspace', 'u']], [['Dead', 'u']]])('after an erased or a lost character `u` is a search, not `Space u`: %s', async (keys) => {
    key(' ');
    await rounds();
    for (const k of keys) key(k);
    open();
    expect((await until(input)).value).toBe('u');
    expect(uiState.accountSwitcher).toBe(false);
  });

  it('no key, paste or other text reaches what is under it; the browser keeps its shortcuts', async () => {
    const under = vi.fn();
    const stop = ['keydown', 'paste', 'beforeinput'].map((n) => (document.body.addEventListener(n, under), () => document.body.removeEventListener(n, under)));
    key(' ');
    await rounds();
    under.mockClear();
    for (const k of ['Tab', 'Delete', 'Dead', 'Home', 'ArrowLeft']) expect(key(k).defaultPrevented, k).toBe(true);
    expect(key('€', { altKey: true }).defaultPrevented).toBe(true);
    expect(key('d', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(key('r', { ctrlKey: true }).defaultPrevented).toBe(false);
    for (const n of ['paste', 'beforeinput']) {
      const e = new Event(n, { bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      expect(e.defaultPrevented, n).toBe(true);
    }
    expect(under).not.toHaveBeenCalled();
    key('Escape');
    await rounds();
    key('Shift');
    expect(under).toHaveBeenCalledOnce();
    stop.forEach((f) => f());
  });

  it('says "abrindo…" when it takes a while, and gives up in the end', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      key(' ');
      await tick();
      const texts = () => toasts.list.map((t) => t.text);
      vi.advanceTimersByTime(499);
      expect(texts()).toEqual([]);
      vi.advanceTimersByTime(1);
      flushSync();
      expect(texts()).toEqual(['abrindo…']);
      expect(target.querySelector('[role="status"][aria-live="polite"]')!.textContent).toContain('abrindo…');
      vi.advanceTimersByTime(9500);
      flushSync();
      await tick();
      expect(texts()).toEqual(['não foi possível abrir agora; tente de novo']);
    } finally {
      vi.useRealTimers();
    }
    open();
    await rounds(8);
    expect(input()).toBeNull();
    key(',');
    expect(uiState.settings).not.toBeNull();
  });
});

describe('leader keys the editor already typed (`Space t`)', () => {
  it.each([
    ['t', ['t'], 'task-toggle'],
    ['t', ['Backspace', 't'], null],
    ['n', ['Backspace', 'n', 'k'], 'new-board'],
  ])('%s, then %s', async (first, keys, ran) => {
    (await workspace()).edit.mode = true; // the task commands are the editor's
    net.palette = lazyComponent(() => net.gate.then(() => import('./vault/ShellPalette.svelte')) as never);
    net.ran = [];
    openLeader(first);
    await rounds();
    keys.forEach((k) => key(k));
    open();
    await (net.palette as Lazy).preload();
    await rounds(8);
    expect(net.ran).toEqual(ran ? [ran] : []);
    expect(input()?.value).toBe(ran ? undefined : 't');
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

  it('a click elsewhere cancels it', async () => {
    rightClick();
    await rounds();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await rounds();
    open();
    await rounds(8);
    expect(menu()).toBeNull();
  });

  it.each([
    // Backspace is no eraser in a menu: both `j` count.
    ['two rows down', ['j', 'Backspace', 'j'], 2],
    // A lost key: the row Enter would run is unknown, so it is left to the person.
    ['a lost key', ['j', 'Dead', 'j', 'Enter'], 1],
    ['Enter, the last key', ['j', 'Enter', 'j'], null],
  ])('acts on every key in order: %s', async (_what, keys, row) => {
    rightClick();
    await rounds();
    keys.forEach((k) => key(k));
    open();
    await (net.menu as Lazy).preload();
    await rounds(8);
    const m = menu();
    expect(m && [...m.querySelectorAll('[role="menuitem"]')].indexOf(document.activeElement!)).toBe(row);
  });

  it('"Converter em link markdown" converts the wikilink it was opened on', async () => {
    open();
    const link = reader()!.appendChild(document.createElement('a'));
    link.className = 'md-wikilink';
    link.setAttribute('data-wiki-link', 'Outra nota');
    link.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const m = await until(menu);
    expect(m.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
    m.querySelector<HTMLElement>('[role="menuitem"]')!.click();
    await vi.waitFor(() => expect(convertOne).toHaveBeenCalledOnce(), { timeout: 10_000 }); // a lazy chunk
    expect(convertOne.mock.calls[0].slice(1)).toEqual(['Outra nota', 'one.md']);
    flushSync();
    expect(menu()).toBeNull();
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

  it('hold the keyboard: what is typed is nobody’s, and Esc cancels', async () => {
    runShellCommand('account-switch');
    await rounds();
    for (const k of [',', 'x', 'Enter', 'Tab']) expect(key(k).defaultPrevented).toBe(true);
    expect(uiState.settings).toBeNull();
    key('Escape');
    await rounds();
    open();
    await rounds(8);
    expect(uiState.accountSwitcher).toBe(false);
    expect(toasts.list).toEqual([]); // their own doing: nothing to say
    key(',');
    expect(uiState.settings).not.toBeNull();
  });

  it('do not run after the book shell left', async () => {
    net.ran = [];
    runShellCommand('account-switch');
    await rounds();
    unmount(cmp!);
    cmp = null;
    open();
    await rounds(8);
    expect(net.ran).toEqual([]);
    expect(toasts.list).toEqual([]);
  });

  it('run with the focus back in the editor', async () => {
    const ed = document.querySelector('.rendered')!.appendChild(document.createElement('div'));
    ed.innerHTML = '<div class="cm-editor"><div class="cm-content" contenteditable="true" tabindex="0"></div></div>';
    const text = ed.querySelector<HTMLElement>('.cm-content')!;
    text.focus();
    let at: Element | null = null;
    net.onrun = () => (at = document.activeElement);
    net.ran = [];
    runShellCommand('account-switch');
    await rounds();
    expect(document.activeElement).not.toBe(text);
    open();
    await until(() => net.ran!.length);
    expect(at).toBe(text);
  });

  it('one at most waits: the last asked for', async () => {
    net.ran = [];
    runShellCommand('help');
    runShellCommand('account-switch');
    open();
    await until(() => net.ran!.length);
    await rounds();
    expect(net.ran).toEqual(['account-switch']);
  });

  let caret = 0;
  it.each([
    ['nothing', () => {}, ['account-switch']],
    ['note', () => (notes.selectedID = null), []],
    ['book', () => {
      books.addCreated({ id: 'v2', name: 'Outro', slug: 'outro', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://lumi.work.com#ana');
      books.setActive(books.list.find((b) => b.vault_id === 'v2')!.id);
    }, []],
    ['caret', () => (caret = 7), []],
    ['layer on top', () => (uiState.helpOpen = true), []],
    ['focus, by a click,', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })), []],
  ])('dropped when it changed meanwhile: %s', async (_what, move, ran) => {
    const ws = await workspace();
    caret = 3;
    ws.edit.editorRef = { editorView: () => ({ state: { selection: { main: { head: caret } } } }) } as never;
    await rounds();
    net.ran = [];
    runShellCommand('account-switch');
    await rounds();
    expect(net.ran).toEqual([]);
    move();
    open();
    await rounds(8);
    expect(net.ran).toEqual(ran);
    expect(toasts.list.map((t) => t.text)).toEqual(ran.length ? [] : ['comando não executado: o lugar mudou; tente de novo']);
    uiState.helpOpen = false;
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
