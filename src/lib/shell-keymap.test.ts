import { describe, it, expect } from 'vitest';
import { ShellKeymap, CHORD_TIMEOUT_MS, type ShellAction, type ShellContext } from './shell-keymap.ts';

function keymap() {
  let t = 1000;
  const km = new ShellKeymap(() => t);
  const feed = (key: string, ctx: ShellContext = 'explorer', mods: Partial<KeyboardEvent> = {}): ShellAction | null =>
    km.feed({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods } as KeyboardEvent, ctx, false);
  const seq = (keys: string, ctx: ShellContext = 'explorer') => Array.from(keys).map((k) => feed(k, ctx));
  return { km, feed, seq, advance: (ms: number) => (t += ms) };
}

describe('ShellKeymap', () => {
  it('j/k move, counts multiply, 0 only extends a count', () => {
    const { feed, seq, km } = keymap();
    expect(feed('j')).toEqual({ kind: 'move', n: 1 });
    expect(feed('k')).toEqual({ kind: 'move', n: -1 });
    expect(seq('5j').at(-1)).toEqual({ kind: 'move', n: 5 });
    expect(seq('12k').at(-1)).toEqual({ kind: 'move', n: -12 });
    expect(feed('0')).toBeNull();
    feed('1');
    feed('0');
    expect(km.pending).toBe('10');
    expect(feed('ArrowDown')).toEqual({ kind: 'move', n: 10 });
    expect(km.pending).toBeNull();
  });

  it('g/z chords; pending shows the prefix; unknown second key falls through', () => {
    const { feed, km, advance } = keymap();
    expect(feed('g')).toEqual({ kind: 'pending' });
    expect(km.pending).toBe('g');
    expect(km.chord).toBe('g');
    expect(feed('g')).toEqual({ kind: 'top' });
    expect(feed('g')).toEqual({ kind: 'pending' });
    expect(feed('h')).toEqual({ kind: 'home' });
    feed('g');
    expect(feed('3')).toEqual({ kind: 'book', n: 3 });
    feed('g');
    expect(feed('b')).toEqual({ kind: 'picker' });
    feed('z');
    expect(feed('p')).toEqual({ kind: 'togglePreview' });
    feed('z');
    expect(feed('h')).toEqual({ kind: 'home' });
    feed('g');
    expect(feed('j')).toEqual({ kind: 'move', n: 1 });
    feed('g');
    advance(CHORD_TIMEOUT_MS + 1);
    expect(km.pending).toBeNull();
    expect(feed('g')).toEqual({ kind: 'pending' });
  });

  it('explorer file keys', () => {
    const { feed } = keymap();
    const kinds = ['a', 'r', 'd', 'y', 'p', '.', '/', 'n', 'N', 'R', 'H', 'L', '~', '-', '?', ' ', '[', ']', 'i', 'e', 'q', 'G', 'l', 'h', ','].map(
      (k) => feed(k)?.kind,
    );
    expect(kinds).toEqual([
      'create', 'rename', 'delete', 'yank', 'paste', 'toggleHidden', 'filter', 'nextMatch', 'prevMatch', 'refresh',
      'historyBack', 'historyForward', 'home', 'parent', 'help', 'palette', 'prevBook', 'nextBook',
      'edit', 'edit', 'clearOrBack', 'bottom', 'open', 'parent', 'settings',
    ]);
  });

  it('s on an explorer row is folder.style (SPEC-KEYMAP, SPEC-CORES-TIPOS §7.5); free elsewhere', () => {
    const { feed } = keymap();
    expect(feed('s')).toEqual({ kind: 'folderStyle' });
    expect(feed('s', 'reader')).toBeNull();
    expect(feed('s', 'list')).toBeNull();
  });

  it('reader keys: d/u half page, ⌃f/b page, f hints, q closes, r renames, a creates (in the explorer)', () => {
    const { feed } = keymap();
    expect(feed('d', 'reader')).toEqual({ kind: 'halfPage', dir: 1 });
    expect(feed('u', 'reader')).toEqual({ kind: 'halfPage', dir: -1 });
    expect(feed('f', 'reader')).toEqual({ kind: 'hints' });
    expect(feed('f', 'reader', { ctrlKey: true })).toEqual({ kind: 'page', dir: 1 });
    expect(feed('b', 'reader')).toEqual({ kind: 'page', dir: -1 });
    expect(feed('q', 'reader')).toEqual({ kind: 'close' });
    expect(feed('a', 'reader')).toEqual({ kind: 'create' });
    expect(feed('r', 'reader')).toEqual({ kind: 'rename' });
  });

  it('ctrl keys, special keys, and modifiers', () => {
    const { feed, km } = keymap();
    expect(feed('d', 'explorer', { ctrlKey: true })).toEqual({ kind: 'halfPage', dir: 1 });
    expect(feed('u', 'explorer', { ctrlKey: true })).toEqual({ kind: 'halfPage', dir: -1 });
    expect(feed('f', 'explorer', { ctrlKey: true })).toBeNull();
    expect(feed('k', 'explorer', { metaKey: true })).toBeNull();
    expect(feed('Enter')).toEqual({ kind: 'open' });
    expect(feed('Escape')).toEqual({ kind: 'clearOrBack' });
    expect(feed('Backspace')).toEqual({ kind: 'parent' });
    expect(km.feed({ key: '2', ctrlKey: true, metaKey: true, altKey: false } as KeyboardEvent, 'explorer', true)).toEqual({ kind: 'book', n: 2 });
  });
});

describe('part 2 reader keys', () => {
  const k = (key: string) => ({ key, ctrlKey: false, metaKey: false, altKey: false });
  it('- opens the floating explorer in the reader (still "up" in the explorer); K previews; gf follows', () => {
    const m = new ShellKeymap();
    expect(m.feed(k('-'), 'reader')).toEqual({ kind: 'floatExplorer' });
    expect(m.feed(k('-'), 'explorer')).toEqual({ kind: 'parent' });
    expect(m.feed(k('K'), 'reader')).toEqual({ kind: 'hover' });
    expect(m.feed(k('g'), 'reader')).toEqual({ kind: 'pending' });
    expect(m.feed(k('f'), 'reader')).toEqual({ kind: 'follow' });
  });
});

describe('ShellKeymap leader (Modo zen)', () => {
  const key = (k: string) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false });
  it('<leader>z toggles zen, <leader>e opens the explorer', () => {
    const km = new ShellKeymap(() => 0);
    expect(km.feed(key('\\'), 'reader', false)).toEqual({ kind: 'pending' });
    expect(km.pending).toBe('\\');
    expect(km.chord).toBeNull();
    expect(km.feed(key('z'), 'reader', false)).toEqual({ kind: 'zen' });
    km.feed(key('\\'), 'explorer', false);
    expect(km.feed(key('e'), 'explorer', false)).toEqual({ kind: 'floatExplorer' });
  });
  it('follows the configured leader; a leader that is a shell key keeps its meaning', () => {
    const km = new ShellKeymap(() => 0);
    km.leader = ';';
    km.feed(key(';'), 'reader', false);
    expect(km.feed(key('z'), 'reader', false)).toEqual({ kind: 'zen' });
    km.leader = ',';
    expect(km.feed(key(','), 'reader', false)).toEqual({ kind: 'settings' });
    km.leader = ' ';
    expect(km.feed(key(' '), 'reader', false)).toEqual({ kind: 'palette' });
  });

  it("'list' (Início): the explorer's motions, / n N q, other letters left to the view", () => {
    const { feed, seq } = keymap();
    expect(seq('3j', 'list').at(-1)).toEqual({ kind: 'move', n: 3 });
    expect(seq('gg', 'list').at(-1)).toEqual({ kind: 'top' });
    expect(feed('G', 'list')).toEqual({ kind: 'bottom' });
    expect(feed('d', 'list', { ctrlKey: true })).toEqual({ kind: 'halfPage', dir: 1 });
    expect(feed('u', 'list', { ctrlKey: true })).toEqual({ kind: 'halfPage', dir: -1 });
    expect(feed('/', 'list')).toEqual({ kind: 'filter' });
    expect(feed('n', 'list')).toEqual({ kind: 'nextMatch' });
    expect(feed('N', 'list')).toEqual({ kind: 'prevMatch' });
    expect(feed('h', 'list')).toEqual({ kind: 'parent' });
    expect(feed('l', 'list')).toEqual({ kind: 'open' });
    expect(feed('Escape', 'list')).toEqual({ kind: 'clearOrBack' });
    expect(feed('q', 'list')).toEqual({ kind: 'clearOrBack' });
    expect(seq('gb', 'list').at(-1)).toEqual({ kind: 'picker' });
    expect(seq('g2', 'list').at(-1)).toEqual({ kind: 'book', n: 2 });
    for (const k of ['x', 'o', 'b', 'r', 'a', 'd', 'u']) expect(feed(k, 'list')).toBeNull();
  });
});
