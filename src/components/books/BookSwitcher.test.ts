// @vitest-environment jsdom
//
// The book switcher (SPEC-PARTE2 §2, owner 2026-12-04): a dropdown
// under the book chip. Filter focused and empty, books grouped by
// account, action rows, keys, mouse, hints, the narrow top sheet.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import BookSwitcher from './BookSwitcher.svelte';
import { books } from '../../lib/books.svelte.ts';
import { accounts } from '../../lib/accounts.svelte.ts';
import { setLocale } from '../../lib/i18n/core.svelte.ts';

let target: HTMLElement;
let cmp: Record<string, unknown> | null = null;
let onclose: ReturnType<typeof vi.fn<() => void>>;
let onbook: ReturnType<typeof vi.fn<(id: string) => void>>;
let onsplit: ReturnType<typeof vi.fn<(b: { id: string }) => void>>;
let onaction: ReturnType<typeof vi.fn<(id: string) => void>>;

async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}

async function key(k: string, o: Partial<KeyboardEventInit> = {}): Promise<void> {
  const el = document.activeElement && document.activeElement !== document.body ? document.activeElement : target.querySelector('[data-testid="book-switcher"]')!;
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  await settle();
}

async function type(text: string): Promise<void> {
  const input = filter();
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await settle();
}

const panel = () => target.querySelector<HTMLElement>('[data-testid="book-switcher"]')!;
const filter = () => target.querySelector<HTMLInputElement>('[data-testid="book-switcher-filter"]')!;
const rowNames = () => Array.from(target.querySelectorAll('[data-testid="book-switcher-list"] [role="option"]')).map((e) => e.querySelector('.br-name')?.textContent ?? e.querySelector('.sw-act-label')?.textContent);
const cursorName = () => {
  const e = target.querySelector('[data-testid="book-switcher-list"] [aria-selected="true"]');
  return e?.querySelector('.br-name')?.textContent ?? e?.querySelector('.sw-act-label')?.textContent ?? null;
};

async function open(extra: Record<string, unknown> = {}): Promise<void> {
  cmp = mount(BookSwitcher, { target, props: { onclose, onbook, onsplit, onaction, ...extra } });
  await settle();
}

beforeEach(async () => {
  target = document.createElement('div');
  document.body.appendChild(target);
  onclose = vi.fn();
  onbook = vi.fn();
  onsplit = vi.fn();
  onaction = vi.fn();
  await accounts.add({ server_url: 'https://a.example', username: 'ana', user_id: 'u1', display_name: 'Ana', added_at: '', expires_at: null, remember: false }, 'tk');
  await accounts.add({ server_url: 'https://b.example', username: 'bo', user_id: 'u2', display_name: 'Bo', added_at: '', expires_at: null, remember: false }, 'tk2');
  books.addCreated({ id: 'v1', name: 'Trabalho', slug: 'work', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://a.example#ana');
  books.addCreated({ id: 'v2', name: 'Anotações', slug: 'notes', created_by: 'u1', created_at: '', owner_user_id: 'u1' }, 'https://a.example#ana');
  books.addCreated({ id: 'v3', name: 'Casa', slug: 'home', created_by: 'u2', created_at: '', owner_user_id: 'u2' }, 'https://b.example#bo');
  books.setActive('v2');
});

afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  target.remove();
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
});

describe('book switcher', () => {
  it('opens with the filter focused and empty, books grouped by account, cursor on the open book', async () => {
    await open();
    expect(panel().getAttribute('aria-label')).toBe('Trocar de livro');
    expect(document.activeElement).toBe(filter());
    expect(filter().value).toBe('');
    const heads = Array.from(target.querySelectorAll('.sw-head-name')).map((e) => e.textContent);
    expect(heads).toEqual(['ana@a.example', 'bo@b.example']);
    // Headers are not rows.
    expect(target.querySelectorAll('.sw-head[role="option"]').length).toBe(0);
    expect(rowNames()).toEqual(['Trabalho', 'Anotações', 'Casa', 'Novo livro', 'Ligar livro de um servidor', 'Contas e servidores']);
    expect(cursorName()).toBe('Anotações');
    // The open book says so; the others carry their g-number.
    const open2 = target.querySelector('[aria-current="true"]')!;
    expect(open2.querySelector('.br-badge.open')?.textContent).toBe('aberto');
    expect(Array.from(target.querySelectorAll('.br-kbd')).map((e) => e.textContent)).toEqual(['g1', 'g2', 'g3']);
  });

  it('typing filters (accent-insensitive), the cursor goes to the first match; Enter opens it', async () => {
    await open();
    await type('anotacoes');
    expect(rowNames()).toEqual(['Anotações', 'Novo livro', 'Ligar livro de um servidor', 'Contas e servidores']);
    await type('bo'); // account name
    expect(rowNames()[0]).toBe('Casa');
    expect(cursorName()).toBe('Casa');
    await key('Enter');
    expect(onbook).toHaveBeenCalledWith('v3');
  });

  it('no match: an empty state, the action rows stay', async () => {
    await open();
    await type('zzz');
    expect(target.querySelector('[data-testid="book-switcher-empty"]')?.textContent).toBe('Nenhum livro com esse filtro');
    expect(rowNames()).toEqual(['Novo livro', 'Ligar livro de um servidor', 'Contas e servidores']);
  });

  it('j/k move only with the filter empty; arrows and Ctrl-n/Ctrl-p always', async () => {
    await open();
    await key('k');
    expect(cursorName()).toBe('Trabalho');
    await key('j');
    await key('j');
    expect(cursorName()).toBe('Casa');
    await type('a');
    expect(cursorName()).toBe('Trabalho');
    await key('n', { ctrlKey: true });
    expect(cursorName()).toBe('Anotações');
    await key('ArrowDown');
    expect(cursorName()).toBe('Casa');
    await key('p', { ctrlKey: true });
    expect(cursorName()).toBe('Anotações');
  });

  it('Esc clears the filter (cursor back on the open book), then closes', async () => {
    await open();
    await type('casa');
    await key('Escape');
    expect(filter().value).toBe('');
    expect(cursorName()).toBe('Anotações');
    expect(onclose).not.toHaveBeenCalled();
    await key('Escape');
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('Tab leaves the input: then l opens, o splits, q closes, / and letters go back to the filter', async () => {
    await open();
    await key('Tab');
    expect(panel().getAttribute('data-mode')).toBe('list');
    expect(document.activeElement).toBe(target.querySelector('[data-testid="book-switcher-list"]'));
    await key('j');
    expect(cursorName()).toBe('Casa');
    await key('o');
    expect(onsplit).toHaveBeenCalledWith(expect.objectContaining({ id: 'v3' }));
    await key('l');
    expect(onbook).toHaveBeenCalledWith('v3');
    await key('c'); // a letter types into the filter
    expect(document.activeElement).toBe(filter());
    expect(filter().value).toBe('c');
    await key('Tab');
    await key('q');
    expect(onclose).toHaveBeenCalledTimes(1);
  });

  it('Enter on the open book just closes; g1 and [ ] switch books', async () => {
    await open();
    await key('Enter');
    expect(onclose).toHaveBeenCalledTimes(1);
    expect(onbook).not.toHaveBeenCalled();
    await key('g');
    await key('1');
    expect(onbook).toHaveBeenLastCalledWith('v1');
    await key(']');
    expect(onbook).toHaveBeenLastCalledWith('v3');
    await key('[');
    expect(onbook).toHaveBeenLastCalledWith('v1');
  });

  it('the action rows are reachable with the cursor and run on Enter or click', async () => {
    await open();
    await key('j');
    await key('j');
    expect(cursorName()).toBe('Novo livro');
    await key('j');
    expect(cursorName()).toBe('Ligar livro de um servidor');
    await key('Enter');
    expect(onaction).toHaveBeenCalledWith('link');
    target.querySelector<HTMLElement>('[data-action="accounts"]')!.click();
    expect(onaction).toHaveBeenLastCalledWith('accounts');
    await key('Tab');
    await key('a');
    expect(onaction).toHaveBeenLastCalledWith('new');
  });

  it('a click on a book opens it; a click outside closes', async () => {
    await open();
    const rows = target.querySelectorAll<HTMLElement>('[data-testid="book-switcher-list"] [role="option"]');
    rows[2].click();
    expect(onbook).toHaveBeenCalledWith('v3');
    target.querySelector<HTMLElement>('[data-testid="book-switcher-scrim"]')!.click();
    expect(onclose).toHaveBeenCalled();
  });

  it('hint mode (f in the list) labels every row and the filter; typing a label clicks it', async () => {
    const rect = { x: 10, y: 10, left: 10, top: 10, right: 200, bottom: 30, width: 190, height: 20, toJSON() {} } as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect);
    try {
      await import('../HintOverlay.svelte');
      await open();
      await key('Tab');
      await key('f');
      await settle();
      await settle();
      const labels = Array.from(document.querySelectorAll('[data-testid="hint-label"], .hint'));
      // 3 books + 3 actions + the filter input.
      expect(labels.length).toBe(7);
      // Find Casa's label by order (filter first, then rows).
      const casaIdx = 1 + 2;
      const lbl = labels[casaIdx].textContent!.trim();
      for (const ch of lbl) window.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true, cancelable: true }));
      await settle();
      expect(onbook).toHaveBeenCalledWith('v3');
    } finally {
      spy.mockRestore();
    }
  });

  it('narrow screens: a top sheet with touch-sized rows', async () => {
    await open({ narrow: true });
    expect(panel().classList.contains('sheet')).toBe(true);
    expect(target.querySelector('.br.tall')).not.toBeNull();
  });

  it('hangs under its anchor', async () => {
    const anchor = document.createElement('button');
    anchor.getBoundingClientRect = () => ({ x: 40, y: 0, left: 40, top: 4, right: 200, bottom: 32, width: 160, height: 28, toJSON() {} }) as DOMRect;
    await open({ anchor });
    expect(panel().style.left).toBe('40px');
    expect(panel().style.top).toBe('38px');
  });
});

describe('book switcher in English (i18n)', () => {
  afterEach(async () => {
    await setLocale('pt-BR');
  });

  it('labels, groups, actions, footer and the live count follow the language', async () => {
    await setLocale('en');
    await open();
    expect(panel().getAttribute('aria-label')).toBe('Switch book');
    expect(filter().placeholder).toBe('Filter books and accounts');
    expect(rowNames().slice(-3)).toEqual(['New book', 'Link a book from a server', 'Accounts and servers']);
    expect(Array.from(target.querySelectorAll('.sw-head-count')).map((e) => e.textContent)).toEqual(['2 books', '1 book']);
    expect(target.querySelector('.br-badge.open')?.textContent).toBe('open');
    expect(target.querySelector('.sw-foot')?.textContent).toContain('beside');
    await type('zzz');
    expect(target.querySelector('[data-testid="book-switcher-empty"]')?.textContent).toBe('No book matches this filter');
    expect(target.querySelector('[aria-live="polite"]')?.textContent).toBe('0 books for “zzz”');
    // Back to pt-BR, live.
    await setLocale('pt-BR');
    await settle();
    expect(panel().getAttribute('aria-label')).toBe('Trocar de livro');
  });
});
