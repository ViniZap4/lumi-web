// The book switcher's pure model and key grammar (SPEC-PARTE2 §2).

import { describe, it, expect } from 'vitest';
import { switcherModel, groupLabel, rowOf, SwitcherKeys, type SwitcherKeyState } from './book-switcher.ts';
import type { Book } from './books-model.ts';

const book = (id: string, name: string, server_url: string, account: string, sort: number): Book => ({
  id,
  name,
  kind: 'bound',
  server_url,
  account,
  vault_id: id,
  sort,
  added_at: '',
  last_opened_at: null,
});

const LIST = [
  book('v1', 'Trabalho', 'https://a.example', 'ana', 10),
  book('v2', 'Anotações', 'https://a.example', 'ana', 20),
  book('v3', 'Casa', 'https://b.example', 'bo', 30),
];

const names = (q = '') => switcherModel(LIST, q).rows.map((r) => (r.kind === 'book' ? r.book.name : r.label));

describe('switcher model', () => {
  it('groups books under account headers, then the three action rows', () => {
    const m = switcherModel(LIST, '');
    expect(m.groups.map(groupLabel)).toEqual(['ana@a.example', 'bo@b.example']);
    expect(names()).toEqual(['Trabalho', 'Anotações', 'Casa', 'Novo livro', 'Ligar livro de um servidor', 'Contas e servidores']);
    expect(m.bookCount).toBe(3);
    expect(m.rows.filter((r) => r.kind === 'book').map((r) => (r.kind === 'book' ? r.n : null))).toEqual([1, 2, 3]);
  });

  it('local books group under "Este aparelho"', () => {
    expect(groupLabel({ server_url: '', account: '' })).toBe('Este aparelho');
  });

  it('filters by book or account name, case- and accent-insensitive; empty groups drop', () => {
    expect(names('ANOTACOES')).toEqual(['Anotações', 'Novo livro', 'Ligar livro de um servidor', 'Contas e servidores']);
    expect(names('bo')).toEqual(['Casa', 'Novo livro', 'Ligar livro de um servidor', 'Contas e servidores']);
    expect(switcherModel(LIST, 'bo').groups.map(groupLabel)).toEqual(['bo@b.example']);
    expect(switcherModel(LIST, 'zzz').bookCount).toBe(0);
    // g-numbers keep the selector order under a filter.
    const r = switcherModel(LIST, 'casa').rows[0];
    expect(r.kind === 'book' && r.n).toBe(3);
  });

  it('the cursor starts on the open book', () => {
    expect(rowOf(switcherModel(LIST, ''), 'v3')).toBe(2);
    expect(rowOf(switcherModel(LIST, ''), 'nope')).toBe(0);
  });
});

describe('switcher keys', () => {
  let t = 0;
  const k = () => new SwitcherKeys(() => t);
  const ev = (key: string, o: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  const input = (filter = ''): SwitcherKeyState => ({ inInput: true, filter });
  const list: SwitcherKeyState = { inInput: false, filter: '' };

  it('in the input: arrows and Ctrl-n/Ctrl-p always move; j/k only with the filter empty', () => {
    const s = k();
    expect(s.feed(ev('ArrowDown'), input('x'))).toEqual({ kind: 'move', n: 1 });
    expect(s.feed(ev('ArrowUp'), input('x'))).toEqual({ kind: 'move', n: -1 });
    expect(s.feed(ev('n', { ctrlKey: true }), input('x'))).toEqual({ kind: 'move', n: 1 });
    expect(s.feed(ev('p', { ctrlKey: true }), input('x'))).toEqual({ kind: 'move', n: -1 });
    expect(s.feed(ev('j'), input())).toEqual({ kind: 'move', n: 1 });
    expect(s.feed(ev('k'), input())).toEqual({ kind: 'move', n: -1 });
    // With text, j / k type.
    expect(s.feed(ev('j'), input('a'))).toBeNull();
    // Other letters always type.
    expect(s.feed(ev('q'), input())).toBeNull();
    expect(s.feed(ev('l'), input())).toBeNull();
  });

  it('in the input: Enter opens, Tab leaves for the list, Esc clears then closes', () => {
    const s = k();
    expect(s.feed(ev('Enter'), input('ca'))).toEqual({ kind: 'open' });
    expect(s.feed(ev('Tab'), input())).toEqual({ kind: 'leave' });
    expect(s.feed(ev('Tab', { shiftKey: true }), input())).toBeNull();
    expect(s.feed(ev('Escape'), input('ca'))).toEqual({ kind: 'clear' });
    expect(s.feed(ev('Escape'), input())).toEqual({ kind: 'close' });
  });

  it('in the input, filter empty: g1–g9, gg and [ ] still work; g + a letter types both', () => {
    const s = k();
    expect(s.feed(ev('g'), input())).toEqual({ kind: 'pending' });
    expect(s.pending).toBe('g');
    expect(s.feed(ev('2'), input())).toEqual({ kind: 'book', n: 2 });
    s.feed(ev('g'), input());
    expect(s.feed(ev('g'), input())).toEqual({ kind: 'top' });
    s.feed(ev('g'), input());
    expect(s.feed(ev('a'), input())).toEqual({ kind: 'type', text: 'ga' });
    expect(s.feed(ev('['), input())).toEqual({ kind: 'prevBook' });
    expect(s.feed(ev(']'), input())).toEqual({ kind: 'nextBook' });
    // An expired g does not chord.
    s.feed(ev('g'), input());
    t += 5000;
    expect(s.feed(ev('2'), input())).toBeNull();
  });

  it('in the list: j/k (counts), l/Enter open, o beside, q closes, f hints, / back to the filter, letters type', () => {
    const s = k();
    expect(s.feed(ev('j'), list)).toEqual({ kind: 'move', n: 1 });
    expect(s.feed(ev('3'), list)).toEqual({ kind: 'pending' });
    expect(s.feed(ev('j'), list)).toEqual({ kind: 'move', n: 3 });
    expect(s.feed(ev('k'), list)).toEqual({ kind: 'move', n: -1 });
    expect(s.feed(ev('l'), list)).toEqual({ kind: 'open' });
    expect(s.feed(ev('Enter'), list)).toEqual({ kind: 'open' });
    expect(s.feed(ev('o'), list)).toEqual({ kind: 'split' });
    expect(s.feed(ev('q'), list)).toEqual({ kind: 'close' });
    expect(s.feed(ev('f'), list)).toEqual({ kind: 'hints' });
    expect(s.feed(ev('F'), list)).toEqual({ kind: 'hints', split: true });
    expect(s.feed(ev('/'), list)).toEqual({ kind: 'focusFilter' });
    expect(s.feed(ev('Tab'), list)).toEqual({ kind: 'focusFilter' });
    expect(s.feed(ev('c'), list)).toEqual({ kind: 'type', text: 'c' });
    expect(s.feed(ev('a'), list)).toEqual({ kind: 'new' });
    // h: nothing above the switcher.
    expect(s.feed(ev('h'), list)).toEqual({ kind: 'none' });
    expect(s.feed(ev('G'), list)).toEqual({ kind: 'bottom' });
    s.feed(ev('g'), list);
    expect(s.feed(ev('g'), list)).toEqual({ kind: 'top' });
    s.feed(ev('g'), list);
    expect(s.feed(ev('4'), list)).toEqual({ kind: 'book', n: 4 });
    expect(s.feed(ev('Escape'), list)).toEqual({ kind: 'close' });
    expect(s.feed(ev('?'), list)).toEqual({ kind: 'app', a: { kind: 'help' } });
  });
});
