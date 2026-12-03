// Início keyboard pass (owner 2026-12-03): the new keys (f / F hints,
// m and the menu key, gS, e / i), the cursor model (stays on the first
// row until moved, follows its item, Tab wraps through Ações, remembered
// for Space g h) and the row menus.
import { describe, it, expect, beforeEach } from 'vitest';
import { HomeKeymap, type HomeAction } from './home-keymap.ts';
import { HOME_CURSOR_START, cursorAt, cursorIndex, forgetCursor, rememberCursor, rememberedCursor, sectionJump, type HomeSection } from './home-cursor.ts';
import { homeMenu } from './home-menu.ts';
import type { AgendaItem } from '../dates/agenda.svelte.ts';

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
    expect(feed('F')).toEqual({ kind: 'hints' });
  });
  it('m, the menu key and ⇧F10 open the row menu', () => {
    expect(feed('m')).toEqual({ kind: 'menu' });
    expect(feed('ContextMenu')).toEqual({ kind: 'menu' });
    expect(feed(k('F10', { shiftKey: true }))).toEqual({ kind: 'menu' });
  });
  it('gS is the status picker; g then another key keeps its meaning; gs stays unbound here', () => {
    expect(feed('g', 'S')).toEqual({ kind: 'statusPick' });
    expect(feed('g', 'g')).toEqual({ kind: 'top' });
    expect(feed('S')).toBeNull();
    expect(feed('g', 's')).toBeNull();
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
    expect(cursorIndex(['h:1', 'h:2', 'r:1', 'b:1'], HOME_CURSOR_START)).toBe(0);
  });
  it('once moved, follows its item; a vanished item leaves it on the same row', () => {
    const c = cursorAt(['h:1', 'r:1', 'b:1'], 1);
    expect(c).toEqual({ key: 'r:1', hint: 1, touched: true });
    expect(cursorIndex(['h:0', 'h:1', 'r:1', 'b:1'], c)).toBe(2);
    expect(cursorIndex(['h:1', 'b:1', 'b:2'], c)).toBe(1);
    expect(cursorIndex(['h:1'], c)).toBe(0);
    expect(cursorIndex([], c)).toBe(0);
  });
  it('Tab / Shift-Tab: first row of the next non-empty section, wrapping through Ações', () => {
    const secs: HomeSection[] = ['hoje', 'hoje', 'recentes', 'livros', 'acoes', 'acoes'];
    expect(sectionJump(secs, 0, 1)).toBe(2);
    expect(sectionJump(secs, 3, 1)).toBe(4);
    expect(sectionJump(secs, 5, 1)).toBe(0);
    expect(sectionJump(secs, 0, -1)).toBe(4);
    // Recentes empty: Hoje → Livros.
    expect(sectionJump(['hoje', 'livros', 'acoes'], 0, 1)).toBe(1);
    expect(sectionJump([], 0, 1)).toBeNull();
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
  const task = (o: Partial<AgendaItem> = {}): AgendaItem => ({ kind: 'task', note: 'a.md', order: 1, title: 'T', done: false, addr: { h: 'x', n: 0 }, date: '2026-12-03', ...o });
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

  it('a Hoje task: open, split, conclude, status, reschedule, promote — letters unique', () => {
    const m = homeMenu('hoje', { item: task(), today: '2026-12-03' });
    expect(ids(m)).toEqual(['open', 'split', 'toggle', 'status', 'tomorrow', 'nextWeek', 'promote']);
    const keys = m.map((x) => x.keys);
    expect(new Set(keys).size).toBe(keys.length);
    // j / k / q move and close the menu: never an accelerator.
    expect(keys.some((x) => ['j', 'k', 'q'].includes(x))).toBe(false);
  });
  it('an overdue item also offers "Reagendar para hoje"; a linked one "Abrir nota"', () => {
    const m = homeMenu('hoje', { item: task({ date: '2026-12-01', linked_note: 'n.md' }), today: '2026-12-03' });
    expect(ids(m)).toContain('today');
    expect(ids(m)).toContain('linked');
  });
  it('read-only books disable every write', () => {
    const m = homeMenu('hoje', { item: task(), readOnly: true, today: '2026-12-03' });
    expect(m.filter((x) => x.disabled).map((x) => x.id)).toEqual(['toggle', 'status', 'tomorrow', 'nextWeek', 'promote']);
  });
  it('a canvas node has no status / promote; a daily note is not rescheduled', () => {
    const c = homeMenu('hoje', { item: task({ kind: 'canvas', addr: undefined }) });
    expect(ids(c)).not.toContain('status');
    expect(c.find((x) => x.id === 'promote')?.disabled).toBe(true);
    expect(ids(homeMenu('hoje', { item: task({ kind: 'daily' }) }))).not.toContain('tomorrow');
  });
  it('Recentes and Livros have their own; Ações has none', () => {
    expect(ids(homeMenu('recentes'))).toEqual(['open', 'split', 'recentsBook']);
    expect(ids(homeMenu('livros'))).toEqual(['open', 'recentsBook']);
    expect(homeMenu('acoes')).toEqual([]);
  });
});
