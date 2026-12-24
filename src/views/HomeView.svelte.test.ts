// @vitest-environment jsdom
//
// Início (HOME3): the title, one status line, ONE list of books (last
// opened first), recents only under the `/` filter, the ways-out line;
// the keyboard model (j/k, Enter, t, a, o, /, gb, g1, m, f).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const agenda = vi.hoisted(() => ({ reads: [] as string[], empty: false }));
vi.mock('../lib/dates/agenda.svelte.ts', () => ({
  readAgenda: async (vault: string) => {
    agenda.reads.push(vault);
    const today = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const t = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
    return {
      from: t, to: t, today: t,
      items: agenda.empty
        ? []
        : vault === 'v-a'
          ? [{ kind: 'task', note: 'plano.md', note_id: 'plano', order: 1, title: 'Revisar plano', date: t, done: false, addr: { h: 'x', n: 0 } }]
          : [{ kind: 'card', note: 'quadro.md', note_id: 'quadro', order: 1, title: 'Pagar conta', date: '2020-01-01', overdue: true, done: false, addr: { card: 'c' } }],
    };
  },
}));

import HomeView from './HomeView.svelte';
import { setLocale } from '../lib/i18n/core.svelte.ts';
import { books } from '../lib/books.svelte.ts';
import { accounts, type Account } from '../lib/accounts.svelte.ts';
import { uiState } from '../lib/uistate.svelte.ts';
import { recordRecent } from '../lib/home/recents.ts';
import { clearTodayCache } from '../lib/home/today.svelte.ts';
import { forgetCursor } from '../lib/home/home-cursor.ts';
import type { Book } from '../lib/books-model.ts';

const A = 'https://a.example';
const B = 'https://b.example';
const acct = (server_url: string, username: string): Account => ({
  key: `${server_url}#${username}`, server_url, username, user_id: 'u-' + username, display_name: username, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: true, status: 'ok', statusReason: null,
});
const book = (id: string, server_url: string, account: string, sort: number): Book => ({ id, name: id.toUpperCase(), kind: 'bound', server_url, account, vault_id: 'v-' + id, sort, added_at: '2026-01-01T00:00:00Z', last_opened_at: null });

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
function key(k: string, o: KeyboardEventInit = {}): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  flushSync();
}
/** Lazy chunks (the menu, the status picker) land a few ticks later. */
async function until(f: () => boolean, ms = 2000): Promise<void> {
  const t0 = Date.now();
  while (!f() && Date.now() - t0 < ms) await settle();
}
const cursorText = () => target.querySelector('.cursor')?.textContent ?? '';

// jsdom has no Web Animations API; Svelte transitions call element.animate.
if (typeof Element !== 'undefined' && !('animate' in Element.prototype)) {
  (Element.prototype as unknown as { animate: () => unknown }).animate = () => ({
    cancel() {}, finish() {}, onfinish: null, currentTime: 0, effect: null, play() {}, pause() {},
  });
}

beforeEach(async () => {
  localStorage.clear();
  clearTodayCache();
  forgetCursor();
  agenda.reads.length = 0;
  agenda.empty = false;
  accounts.list = [acct(A, 'ana'), acct(B, 'bia')];
  books.list = [book('a', A, 'ana', 10), book('b', B, 'bia', 20)];
  books.homeOpen = true;
  uiState.pendingNote = null;
  uiState.pendingDates = null;
  recordRecent(`${A}#ana`, { vault: 'v-a', note: 'ideias', title: 'Ideias', kind: 'markdown', at: '2026-12-01T10:00:00Z' }, localStorage);
  recordRecent(`${B}#bia`, { vault: 'v-b', note: 'mapa', title: 'Mapa', kind: 'canvas', at: '2026-12-01T12:00:00Z' }, localStorage);
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(HomeView, { target });
  await settle();
});

afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  books.list = [];
  books.activeID = null;
  books.homeOpen = false;
});

describe('Início (HOME3)', () => {
  it('title, one status line, one list of books, the book actions, the ways out; no Hoje or Recentes', () => {
    expect(target.querySelector('h1')?.textContent).toBe('Início');
    expect(agenda.reads.sort()).toEqual(['v-a', 'v-b']);
    const status = target.querySelector('[data-testid=home-status]')?.textContent ?? '';
    expect(status).toContain('2 livros');
    expect(status).toContain('2 tarefas hoje');
    expect(target.querySelectorAll('[data-testid=home-book]')).toHaveLength(2);
    expect(target.querySelectorAll('[data-testid=home-recent]')).toHaveLength(0);
    expect(target.querySelector('[data-testid=home-today]')).toBeNull();
    // LUMI-144: a Novo livro · u Ligar livro de um servidor · s Contas e servidores.
    expect(target.querySelector('[data-testid=home-actions]')?.textContent).toMatch(/a\s*Novo livro.*u\s*Ligar livro de um servidor.*s\s*Contas e servidores/);
    // gb is dropped from the ways out (it already is Início).
    expect(target.querySelector('.q-keys')?.textContent).toMatch(/explorador.*comandos.*buscar.*atalhos/);
    expect(target.querySelector('.q-keys')?.textContent).not.toContain('livros');
    // two accounts: account headers (not rows), the most recent group first
    const heads = [...target.querySelectorAll('[data-testid=home-group]')].map((e) => e.textContent);
    // the current account (none open: the first usable one) says so
    expect(heads).toEqual(['ana@a.exampleatual', 'bia@b.example']);
  });

  it('the tasks segment is hidden at zero; one account shows no user@server', async () => {
    if (cmp) unmount(cmp);
    clearTodayCache();
    agenda.empty = true;
    accounts.list = [acct(A, 'ana')];
    books.list = [book('a', A, 'ana', 10)];
    cmp = mount(HomeView, { target });
    await settle();
    expect(target.querySelector('[data-testid=home-tasks]')).toBeNull();
    expect(target.querySelector('[data-testid=home-status]')?.textContent).toContain('1 livro');
    expect(target.querySelector('[data-testid=home-books]')?.textContent).not.toContain('@a.example');
  });

  it('books follow the manual order, never last opened (LUMI-292)', async () => {
    if (cmp) unmount(cmp);
    books.list = [{ ...book('a', A, 'ana', 10), last_opened_at: '2026-12-01T10:00:00Z' }, { ...book('b', B, 'bia', 20), last_opened_at: '2026-12-05T10:00:00Z' }];
    cmp = mount(HomeView, { target });
    await settle();
    const names = [...target.querySelectorAll('[data-testid=home-book] .br-name')].map((e) => e.textContent);
    expect(names).toEqual(['A', 'B']);
  });

  it('t and the tasks segment open the agenda of the default book', () => {
    key('t');
    expect(uiState.pendingDates).toEqual({ vault: 'v-a', what: 'agenda' });
    uiState.pendingDates = null;
    books.homeOpen = true;
    (target.querySelector('[data-testid=home-tasks]') as HTMLButtonElement).click();
    expect(uiState.pendingDates).toEqual({ vault: 'v-a', what: 'agenda' });
  });

  it('a creates a book', () => {
    uiState.createBookOpen = false;
    key('a');
    expect(uiState.createBookOpen).toBe(true);
    uiState.createBookOpen = false;
  });

  it('u links a book, s opens Contas e servidores (LUMI-144)', () => {
    key('u');
    expect(uiState.accountModal).toEqual({ server: null, username: null });
    uiState.accountModal = null;
    key('s');
    expect(uiState.settings).toBe('accounts');
    uiState.settings = null;
  });

  it('access level and the read-only seal on rows; the menu names the role (LUMI-165)', async () => {
    books.info = { 'v-a': { id: 'v-a', role: 'Viewer', can_edit: false } as never, 'v-b': { id: 'v-b', role: 'Commenter', can_edit: false } as never };
    books.canEdit = { 'v-a': false, 'v-b': false };
    await settle();
    const rows = [...target.querySelectorAll('[data-testid=home-book]')];
    expect(rows[0].querySelector('[data-testid=read-only-seal]')?.getAttribute('aria-label')).toBe('Somente leitura');
    expect(rows[0].querySelector('[data-testid=book-access]')).toBeNull();
    expect(rows[1].querySelector('[data-testid=book-access]')?.textContent).toBe('comentários');
    key('m');
    await until(() => !!document.querySelector('[data-testid=item-menu]'));
    expect(document.querySelector('[data-testid=item-menu]')?.textContent).toContain('Acesso: leitura (Viewer)');
    key('Escape');
    (document.activeElement as HTMLElement)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    books.info = {};
    books.canEdit = {};
    await settle();
  });

  it('gb puts the cursor back on the open book, clearing the filter', async () => {
    books.activeID = 'b';
    key('/');
    await settle();
    const input = target.querySelector<HTMLInputElement>('.filter-input')!;
    input.value = 'zzz';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    key('g');
    key('b');
    await settle();
    expect(target.querySelector('.filter-input')).toBeNull();
    expect(cursorText()).toContain('B');
  });

  it('removed keys do nothing: Tab, x, b, gS, .', () => {
    for (const k of ['Tab', 'x', 'b', '.']) key(k);
    key('g');
    key('S');
    expect(cursorText()).toContain('A');
    expect(uiState.pendingNote).toBeNull();
    expect(target.querySelectorAll('[data-testid=home-book]')).toHaveLength(2);
  });

  it('j / k move, Enter opens a book (leaves Início), gb goes back to the first row with no open book, g2 opens the second book', () => {
    expect(cursorText()).toContain('A');
    key('j');
    expect(cursorText()).toContain('B');
    key('k');
    key('j');
    key('g');
    key('b');
    expect(cursorText()).toContain('A');
    key('j');
    key('Enter');
    expect(books.activeID).toBe('b');
    expect(books.homeOpen).toBe(false);
    books.homeOpen = true;
    key('g');
    key('2');
    expect(books.activeID).toBe('b');
  });

  it('vim motions like the explorer: counts, gg / G', () => {
    key('G');
    expect(cursorText()).toContain('B');
    key('g');
    key('g');
    expect(cursorText()).toContain('A');
    key('1');
    key('j');
    expect(cursorText()).toContain('B');
  });

  it('/ shows books and recent notes (indented rows); Enter keeps it, o splits, Esc clears', async () => {
    key('/');
    await settle();
    const input = target.querySelector<HTMLInputElement>('.filter-input')!;
    expect(input).not.toBeNull();
    input.value = 'mapa';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(target.querySelectorAll('[data-testid=home-book]')).toHaveLength(0);
    const rec = [...target.querySelectorAll('[data-testid=home-recent]')];
    expect(rec).toHaveLength(1);
    expect(rec[0].textContent).toContain('Mapa');
    expect(rec[0].textContent).toContain('B');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    key('o');
    expect(uiState.pendingNote).toEqual({ vault: 'v-b', note: 'mapa', split: true });
    key('Escape');
    await settle();
    expect(target.querySelectorAll('[data-testid=home-recent]')).toHaveLength(0);
    expect(target.querySelectorAll('[data-testid=home-book]')).toHaveLength(2);
  });

  it('o on another book’s note keeps the current book: a cross-book pane beside it (SPEC-PARTE2 §3.1)', async () => {
    books.activeID = 'a';
    key('/');
    await settle();
    const input = target.querySelector<HTMLInputElement>('.filter-input')!;
    input.value = 'mapa';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    key('o');
    expect(uiState.pendingNote).toEqual({ vault: 'v-a', beside: { vault: 'v-b', note: 'mapa' } });
    expect(books.activeID).toBe('a');
    key('Enter');
    expect(uiState.pendingNote).toEqual({ vault: 'v-b', note: 'mapa' });
    expect(books.activeID).toBe('b');
  });

  it('English: switches live (title, status, ways out) and back to pt-BR', async () => {
    try {
      await setLocale('en');
      await settle();
      expect(target.querySelector('h1')?.textContent).toBe('Home');
      expect(target.querySelector('[data-testid=home-status]')?.textContent).toContain('2 tasks today');
      expect(target.querySelector('[data-testid=home-manage]')?.textContent).toBe('Manage books');
      expect(target.querySelector('.q-keys')?.textContent).toMatch(/explorer.*commands.*search.*shortcuts/);
      expect(target.querySelector('[data-testid=home-actions]')?.textContent).toMatch(/New book.*Link a book from a server.*Accounts and servers/);
      expect(target.textContent ?? '').not.toMatch(/Recentes|Livros|Gerenciar/);
    } finally {
      await setLocale('pt-BR');
    }
    await settle();
    expect(target.querySelector('h1')?.textContent).toBe('Início');
  });

  it('m opens the row menu; Esc closes it and the row keeps focus; ⇧F10 reopens', async () => {
    key('j');
    key('m');
    await until(() => !!document.querySelector('[data-testid=item-menu]'));
    const menu = document.querySelector('[data-testid=item-menu]')!;
    expect([...menu.querySelectorAll('[role=menuitem]')].map((b) => b.textContent ?? '').join(' ')).toContain('Abrir o livro');
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector('[data-testid=item-menu]')).toBeNull();
    expect((document.activeElement as HTMLElement)?.dataset.nav).toBe('1');
    key('F10', { shiftKey: true });
    await settle();
    expect(document.querySelector('[data-testid=item-menu]')).not.toBeNull();
  });

  it('f starts hint mode over Início', async () => {
    // jsdom has no layout: give every element a box on screen.
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 10, y: 10, left: 10, top: 10, right: 60, bottom: 30, width: 50, height: 20, toJSON: () => ({}) } as DOMRect);
    try {
      await import('../components/HintOverlay.svelte');
      key('f');
      await settle();
      const overlay = target.querySelector('[data-testid=hint-overlay]');
      expect(overlay).not.toBeNull();
      expect(overlay!.children.length).toBeGreaterThan(4);
    } finally {
      spy.mockRestore();
    }
  });

  it('Esc with nothing to clear goes back to the open book; without one Início stays', () => {
    key('Escape');
    expect(books.homeOpen).toBe(true);
    books.activeID = 'a';
    key('Escape');
    expect(books.homeOpen).toBe(false);
  });

  it('the cursor is remembered: coming back lands on the same row', async () => {
    key('j');
    expect(cursorText()).toContain('B');
    if (cmp) unmount(cmp);
    cmp = mount(HomeView, { target });
    await settle();
    expect(cursorText()).toContain('B');
  });
});

it('A-116: J held moves the book under the cursor once, j goes on', async () => {
  const move = vi.spyOn(books, 'moveBook').mockReturnValue(true);
  key('J');
  for (let i = 0; i < 6; i++) key('J', { repeat: true });
  expect(move).toHaveBeenCalledTimes(1);
  key('K', { repeat: true });
  key('Enter', { repeat: true });
  expect(move).toHaveBeenCalledTimes(1);
  const before = cursorText();
  key('j', { repeat: true });
  await settle();
  expect(cursorText()).not.toBe(before);
  move.mockRestore();
});
