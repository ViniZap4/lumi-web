// Início keyboard pass (owner 2026-12-03): the new keys (f / F hints,
// m and the menu key, gS, e / i), the cursor model (stays on the first
// row until moved, follows its item, Tab wraps through Ações, remembered
// for Space g h) and the row menus.
import { describe, it, expect, beforeEach } from 'vitest';
import { HomeKeymap, type HomeAction } from './home-keymap.ts';
import { HOME_CURSOR_START, cursorAt, cursorIndex, forgetCursor, rememberCursor, rememberedCursor } from './home-cursor.ts';
import { homeMenu } from './home-menu.ts';

const k = (key: string, o: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });

function feed(...keys: (string | ReturnType<typeof k>)[]): HomeAction | null {
  const km = new HomeKeymap(() => 0);
  let a: HomeAction | null = null;
  for (const x of keys) a = km.feed(typeof x === 'string' ? k(x) : x, false);
  return a;
}

describe('HomeKeymap: the keyboard pass keys', () => {
  it('f and F start hint mode', () => {
    expect(feed('f')).toEqual({ kind: 'hints' });
    expect(feed('F')).toEqual({ kind: 'hints', split: true });
  });
  it('m, the menu key and ⇧F10 open the row menu', () => {
    expect(feed('m')).toEqual({ kind: 'menu' });
    expect(feed('ContextMenu')).toEqual({ kind: 'menu' });
    expect(feed(k('F10', { shiftKey: true }))).toEqual({ kind: 'menu' });
  });
  it('t opens the agenda, a creates a book, o splits (HOME3)', () => {
    expect(feed('t')).toEqual({ kind: 'agenda' });
    expect(feed('a')).toEqual({ kind: 'newBook' });
    expect(feed('o')).toEqual({ kind: 'split' });
    expect(feed('g', 'g')).toEqual({ kind: 'top' });
  });
  it('HOME3 dropped Tab, S-Tab, b, x, gS and .', () => {
    for (const key of ['b', 'x', '.', 'S']) expect(feed(key)).toBeNull();
    expect(feed('Tab')).toBeNull();
    expect(feed(k('Tab', { shiftKey: true }))).toBeNull();
    expect(feed('g', 'S')).toBeNull();
  });
  it('LUMI-144: u links a book, s opens accounts and servers', () => {
    expect(feed('u')).toEqual({ kind: 'linkBook' });
    expect(feed('s')).toEqual({ kind: 'accounts' });
  });
  it('e and i open like ⏎ (the explorer’s edit key)', () => {
    expect(feed('e')).toEqual({ kind: 'open' });
    expect(feed('i')).toEqual({ kind: 'open' });
  });
  it('[ and ] are the previous / next book, as everywhere', () => {
    expect(feed('[')).toEqual({ kind: 'prevBook' });
    expect(feed(']')).toEqual({ kind: 'nextBook' });
  });
  it('modified letters pass through', () => {
    expect(feed(k('m', { ctrlKey: true }))).toBeNull();
    expect(feed(k('f', { metaKey: true }))).toBeNull();
  });
});

describe('Início cursor', () => {
  beforeEach(() => forgetCursor());

  it('stays on the first row until moved, even when Hoje fills in above it', () => {
    expect(cursorIndex(['r:1', 'b:1'], HOME_CURSOR_START)).toBe(0);
    expect(cursorIndex(['b:0', 'b:2', 'r:1', 'b:1'], HOME_CURSOR_START)).toBe(0);
  });
  it('once moved, follows its item; a vanished item leaves it on the same row', () => {
    const c = cursorAt(['h:1', 'r:1', 'b:1'], 1);
    expect(c).toEqual({ key: 'r:1', hint: 1, touched: true });
    expect(cursorIndex(['h:0', 'h:1', 'r:1', 'b:1'], c)).toBe(2);
    expect(cursorIndex(['h:1', 'b:1', 'b:2'], c)).toBe(1);
    expect(cursorIndex(['h:1'], c)).toBe(0);
    expect(cursorIndex([], c)).toBe(0);
  });
  it('is remembered for the session (Space g h comes back to it)', () => {
    expect(rememberedCursor()).toEqual(HOME_CURSOR_START);
    rememberCursor({ key: 'r:x', hint: 3, touched: true });
    expect(rememberedCursor()).toEqual({ key: 'r:x', hint: 3, touched: true });
    forgetCursor();
    expect(rememberedCursor().touched).toBe(false);
  });
});

describe('Início row menus', () => {
  it('a book opens; a recent note also opens beside', () => {
    expect(homeMenu('books').map((x) => x.id)).toEqual(['open']);
    expect(homeMenu('recentes').map((x) => x.id)).toEqual(['open', 'split']);
  });
});
