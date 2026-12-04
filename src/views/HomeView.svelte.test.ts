// @vitest-environment jsdom
//
// Início (HOME.md): renders the three sections from every account,
// fills Hoje as books answer, and the keyboard model opens what the
// cursor is on (j/k, Tab between sections, Enter, x, gb, g1).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const agenda = vi.hoisted(() => ({
  reads: [] as string[],
  toggles: [] as string[],
  ops: [] as { vault: string; op: string; args: Record<string, unknown> }[],
  moves: [] as string[],
  undos: [] as string[],
}));
vi.mock('../lib/status-picker.ts', () => ({
  openStatusPicker: async () => ({ symbol: '/' }),
}));
vi.mock('../lib/dates/agenda.svelte.ts', () => ({
  readAgenda: async (vault: string) => {
    agenda.reads.push(vault);
    const today = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    const t = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
    return {
      from: t, to: t, today: t,
      items: vault === 'v-a'
        ? [{ kind: 'task', note: 'plano.md', note_id: 'plano', order: 1, title: 'Revisar plano', date: t, done: false, addr: { h: 'x', n: 0 }, linked_note: 'Projetos/Revisar plano.md', linked_note_id: 'plano-nota' }]
        : [{ kind: 'card', note: 'quadro.md', note_id: 'quadro', order: 1, title: 'Pagar conta', date: '2020-01-01', overdue: true, done: false, addr: { card: 'c' } }],
    };
  },
  toggleItem: async (vault: string, it: { title: string }) => {
    agenda.toggles.push(vault + ':' + it.title);
    return { ok: true, undo: async () => (agenda.undos.push('toggle:' + it.title), true) };
  },
  rescheduleItem: async (vault: string, it: { title: string }, date: string) => {
    agenda.moves.push(`${vault}:${it.title}:${date}`);
    return { ok: true };
  },
  runItemOp: async (vault: string, it: { title: string }, op: string, args: Record<string, unknown>) => {
    agenda.ops.push({ vault, op, args });
    return { ok: true, undo: async () => (agenda.undos.push(op + ':' + it.title), true) };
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
  agenda.toggles.length = 0;
  agenda.ops.length = 0;
  agenda.moves.length = 0;
  agenda.undos.length = 0;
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

describe('Início', () => {
  it('greets, and lists Hoje across accounts (overdue first), recents and books', () => {
    expect(target.querySelector('h1')?.textContent).toMatch(/^Bo(m dia|a tarde|a noite)$/);
    expect(agenda.reads.sort()).toEqual(['v-a', 'v-b']);
    const today = [...target.querySelectorAll('[data-testid=home-today-item]')].map((e) => e.querySelector('.row-title')?.textContent);
    expect(today).toEqual(['Pagar conta', 'Revisar plano']);
    const rec = [...target.querySelectorAll('[data-testid=home-recent]')].map((e) => e.textContent ?? '');
    expect(rec[0]).toContain('Mapa');
    expect(rec[1]).toContain('Ideias');
    expect(target.querySelectorAll('[data-testid=home-book]')).toHaveLength(2);
    expect(target.querySelector('[data-testid=home-books]')?.textContent).toContain('bia@b.example');
  });

  it('j / k move, Tab jumps sections, Enter on a book opens it (leaves Início)', () => {
    expect(cursorText()).toContain('Pagar conta');
    key('j');
    expect(cursorText()).toContain('Revisar plano');
    key('Tab');
    expect(cursorText()).toContain('Mapa');
    key('Tab');
    expect(cursorText()).toContain('A');
    key('Tab', { shiftKey: true });
    expect(cursorText()).toContain('Mapa');
    key('Enter');
    expect(uiState.pendingNote).toEqual({ vault: 'v-b', note: 'mapa' });
    expect(books.activeID).toBe('b');
    expect(books.homeOpen).toBe(false);
  });

  it('x concludes the Hoje item under the cursor (optimistic)', async () => {
    key('x');
    await settle();
    expect(agenda.toggles).toEqual(['v-b:Pagar conta']);
    const today = [...target.querySelectorAll('[data-testid=home-today-item]')].map((e) => e.querySelector('.row-title')?.textContent);
    expect(today).toEqual(['Revisar plano']);
  });

  it('u undoes the last write (x, status); . repeats it on the cursor’s Hoje item', async () => {
    // gS on Revisar plano (the picker answers `/`), then . on Pagar conta.
    key('j');
    expect(cursorText()).toContain('Revisar plano');
    key('g');
    key('S');
    await until(() => agenda.ops.length === 1);
    expect(agenda.ops[0]).toMatchObject({ op: 'task.setStatus', args: { symbol: '/' } });
    key('k');
    expect(cursorText()).toContain('Pagar conta');
    key('.');
    await until(() => agenda.ops.length === 2);
    expect(agenda.ops[1]).toMatchObject({ vault: 'v-b', op: 'card.setStatus', args: { symbol: '/' } });
    key('u');
    await until(() => agenda.undos.length === 1);
    expect(agenda.undos).toEqual(['card.setStatus:Pagar conta']);
    key('u');
    await until(() => agenda.undos.length === 2);
    expect(agenda.undos[1]).toBe('task.setStatus:Revisar plano');
    // Nothing left: a quiet warning, no call.
    key('u');
    await settle();
    expect(agenda.undos).toHaveLength(2);
    // x then . concludes the next row too; u reopens the last one.
    key('x');
    await settle();
    expect(agenda.toggles).toEqual(['v-b:Pagar conta']);
    expect(cursorText()).toContain('Revisar plano');
    key('.');
    await settle();
    expect(agenda.toggles).toEqual(['v-b:Pagar conta', 'v-a:Revisar plano']);
    key('u');
    await until(() => agenda.undos.length === 3);
    expect(agenda.undos[2]).toBe('toggle:Revisar plano');
  });

  it('gb jumps to Livros; g2 opens the second book', () => {
    key('g');
    key('b');
    expect(target.querySelector('.book-row.cursor')?.textContent).toContain('A');
    key('g');
    key('2');
    expect(books.activeID).toBe('b');
  });

  it('"Nota de hoje" asks the default book for its daily note', () => {
    (target.querySelector('[data-testid=home-daily]') as HTMLButtonElement).click();
    flushSync();
    expect(uiState.pendingDates).toEqual({ vault: 'v-b', what: 'today' });
  });

  it('vim motions like the explorer: counts, gg / G, Ctrl-d / Ctrl-u', () => {
    key('3');
    key('j');
    expect(cursorText()).toContain('Ideias');
    // G: the last stop is Ações (Hoje → Recentes → Livros → Ações).
    key('G');
    expect(cursorText()).toContain('Filtrar');
    key('g');
    key('g');
    expect(cursorText()).toContain('Pagar conta');
    key('d', { ctrlKey: true });
    expect(cursorText()).not.toContain('Pagar conta');
    key('u', { ctrlKey: true });
    expect(cursorText()).toContain('Pagar conta');
  });

  it('/ filters every section; Enter keeps it, n / N walk, Esc (or h) clears', async () => {
    key('/');
    await settle();
    const input = target.querySelector<HTMLInputElement>('[data-testid=home-filter] input')!;
    expect(document.activeElement).toBe(input);
    input.value = 'conta';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const titles = () => [...target.querySelectorAll('[data-nav]')].map((e) => e.textContent ?? '');
    // Ações sit out a filter.
    expect(titles()).toHaveLength(1);
    expect(titles()[0]).toContain('Pagar conta');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await settle();
    key('h');
    await settle();
    expect(target.querySelector('[data-testid=home-filter]')).toBeNull();
    expect(titles()).toHaveLength(12);
    // The last query still drives n / N.
    key('G');
    key('n');
    expect(cursorText()).toContain('Pagar conta');
  });

  it('b narrows Recentes to one book and back; Livros shows the focused book large with its recents', async () => {
    const recentTitles = () => [...target.querySelectorAll('[data-testid=home-recent]')].map((e) => e.querySelector('.row-title')?.textContent);
    expect(recentTitles()).toEqual(['Mapa', 'Ideias']);
    key('b');
    await settle();
    expect(target.querySelector('[data-testid=home-recents-filter]')?.textContent).toContain('A');
    expect(recentTitles()).toEqual(['Ideias']);
    key('b');
    await settle();
    expect(recentTitles()).toEqual(['Mapa']);
    key('b');
    await settle();
    expect(recentTitles()).toEqual(['Mapa', 'Ideias']);
    key('b');
    await settle();
    key('Escape');
    await settle();
    expect(recentTitles()).toEqual(['Mapa', 'Ideias']);
    // Livros: the book under the cursor is the big one, with its recents.
    key('g');
    key('b');
    key('j');
    await settle();
    const focus = target.querySelector('[data-testid=home-books] [data-testid=book-focus]')!;
    expect(focus.querySelector('.bf-title')?.textContent).toBe('B');
    expect(focus.textContent).toContain('Mapa');
    expect(focus.textContent).toContain('bia@b.example');
  });

  it('o opens a note in a split beside the book’s own opening; on a book it just opens', () => {
    key('Tab');
    expect(cursorText()).toContain('Mapa');
    key('o');
    expect(uiState.pendingNote).toEqual({ vault: 'v-b', note: 'mapa', split: true });
    expect(books.activeID).toBe('b');
  });

  it('o on another book’s note keeps the current book: a cross-book pane beside it (SPEC-PARTE2 §3.1)', () => {
    books.activeID = 'a';
    key('Tab');
    expect(cursorText()).toContain('Mapa');
    key('o');
    expect(uiState.pendingNote).toEqual({ vault: 'v-a', beside: { vault: 'v-b', note: 'mapa' } });
    expect(books.activeID).toBe('a');
    expect(books.homeOpen).toBe(false);
  });

  it('Enter on another book’s note still opens that book', () => {
    books.activeID = 'a';
    key('Tab');
    key('Enter');
    expect(uiState.pendingNote).toEqual({ vault: 'v-b', note: 'mapa' });
    expect(books.activeID).toBe('b');
  });

  it('a task standing for a promoted note offers "abrir nota" (linked_note)', () => {
    const links = [...target.querySelectorAll<HTMLButtonElement>('[data-testid=home-today-linked]')];
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toContain('abrir nota');
    links[0].click();
    flushSync();
    expect(uiState.pendingNote).toEqual({ vault: 'v-a', note: 'plano-nota' });
  });

  it('pt-BR throughout: relative times, legend, section names', () => {
    const txt = target.textContent ?? '';
    expect(txt).not.toMatch(/\b(ago|just now|Recent|explorer|books|keys)\b/);
    expect(txt).toMatch(/Recentes/);
  });

  it('English: switches live (headings, actions, greeting, legend, back to pt-BR)', async () => {
    try {
      await setLocale('en');
      await settle();
      const heads = [...target.querySelectorAll('.sec-head h2')].map((e) => e.textContent);
      expect(heads).toEqual(['Today', 'Recent', 'Books']);
      expect(target.querySelector('h1')?.textContent).toMatch(/^Good (morning|afternoon|evening)$/);
      expect([...target.querySelectorAll('[data-testid=home-action]')].map((e) => e.firstChild?.textContent?.trim())).toEqual(['New note', 'Agenda', 'Calendar', 'Today', 'Palette', 'Filter']);
      expect(target.querySelector('[data-testid=home-manage]')?.textContent).toBe('Manage books');
      expect(target.querySelector('[data-testid=home-date]')?.textContent).toMatch(/^[A-Z][a-z]+day, [A-Z][a-z]+ \d+, \d{4}$/);
      const txt = target.textContent ?? '';
      expect(txt).not.toMatch(/Recentes|Livros|Nota de hoje|Gerenciar/);
    } finally {
      await setLocale('pt-BR');
    }
    await settle();
    expect([...target.querySelectorAll('.sec-head h2')].map((e) => e.textContent)).toEqual(['Hoje', 'Recentes', 'Livros']);
  });

  // ---- keyboard pass (owner 2026-12-03) --------------------------------------------

  it('Tab reaches Ações after Livros; Enter runs the action under the cursor', async () => {
    key('Tab');
    key('Tab');
    key('Tab');
    expect(target.querySelector('[data-testid=home-action].cursor')?.textContent).toContain('Nova nota');
    expect(target.querySelector('[data-testid=home-actions] h2, [data-testid=home-actions]')?.classList.contains('on')).toBe(true);
    key('5');
    key('j');
    expect(cursorText()).toContain('Filtrar');
    key('Enter');
    await settle();
    expect(target.querySelector('[data-testid=home-filter]')).not.toBeNull();
  });

  it('m opens the row menu; its letters run the action (a = reschedule to tomorrow)', async () => {
    key('m');
    await until(() => !!document.querySelector('[data-testid=item-menu]'));
    const menu = document.querySelector('[data-testid=item-menu]')!;
    expect(menu).not.toBeNull();
    const labels = [...menu.querySelectorAll('[role=menuitem]')].map((b) => b.textContent ?? '');
    expect(labels.some((l) => l.includes('Reagendar para hoje'))).toBe(true); // overdue
    expect(labels.some((l) => l.includes('Mudar status'))).toBe(true);
    expect(labels.some((l) => l.includes('Transformar em nota'))).toBe(true);
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector('[data-testid=item-menu]')).toBeNull();
    expect(agenda.moves).toHaveLength(1);
    expect(agenda.moves[0]).toMatch(/^v-b:Pagar conta:\d{4}-\d\d-\d\d$/);
  });

  it('the menu key and ⇧F10 open the same menu; Esc closes it and the row keeps focus', async () => {
    key('j');
    key('ContextMenu');
    await until(() => !!document.querySelector('[data-testid=item-menu]'));
    expect(document.querySelector('[data-testid=item-menu]')).not.toBeNull();
    (document.activeElement as HTMLElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle();
    expect(document.querySelector('[data-testid=item-menu]')).toBeNull();
    expect((document.activeElement as HTMLElement)?.dataset.nav).toBe('1');
    key('F10', { shiftKey: true });
    await settle();
    expect(document.querySelector('[data-testid=item-menu]')).not.toBeNull();
  });

  it('gS sets a Hoje task’s status through the picker (task.setStatus / card.setStatus)', async () => {
    key('g');
    key('S');
    await until(() => agenda.ops.length > 0);
    expect(agenda.ops).toEqual([{ vault: 'v-b', op: 'card.setStatus', args: { card: { card: 'c' }, symbol: '/' } }]);
  });

  it('f starts hint mode over Início (rows, actions and links get labels)', async () => {
    // jsdom has no layout: give every element a box on screen.
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 10, y: 10, left: 10, top: 10, right: 60, bottom: 30, width: 50, height: 20, toJSON: () => ({}) } as DOMRect);
    try {
      key('f');
      await settle();
      const overlay = target.querySelector('[data-testid=hint-overlay]');
      expect(overlay).not.toBeNull();
      expect(overlay!.children.length).toBeGreaterThan(10);
    } finally {
      spy.mockRestore();
    }
  });

  it('Esc with nothing to clear goes back to the open book; without one Início stays', async () => {
    key('Escape');
    expect(books.homeOpen).toBe(true);
    books.activeID = 'a';
    key('Escape');
    expect(books.homeOpen).toBe(false);
  });

  it('the cursor is remembered: coming back lands on the same row', async () => {
    key('Tab');
    key('j');
    expect(cursorText()).toContain('Ideias');
    if (cmp) unmount(cmp);
    cmp = mount(HomeView, { target });
    await settle();
    expect(cursorText()).toContain('Ideias');
  });

  it('a concluded row leaving Hoje never drops focus to <body>', async () => {
    key('j');
    (target.querySelector('[data-nav="1"]') as HTMLElement).focus();
    key('x');
    await settle();
    await new Promise((r) => setTimeout(r, 40));
    await settle();
    expect(document.activeElement).not.toBe(document.body);
    expect((document.activeElement as HTMLElement)?.hasAttribute('data-nav')).toBe(true);
  });
});
