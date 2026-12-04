import { describe, it, expect } from 'vitest';
import { accountGroups, plural } from './books-nav.ts';
import type { Book } from './books-model.ts';

const b = (id: string, server: string, account: string, sort: number): Book => ({
  id, name: id.toUpperCase(), kind: 'bound', server_url: server, account, vault_id: id, sort, added_at: '', last_opened_at: null,
});

const BOOKS = [
  b('w1', 'https://work', 'ana', 10),
  b('h1', 'https://home', 'ana', 20),
  b('w2', 'https://work', 'ana', 30),
  b('w3', 'https://work', 'bo', 40),
];

describe('accountGroups', () => {
  it('groups by account in selector order (servers grouped, sort inside)', () => {
    const g = accountGroups(BOOKS);
    expect(g.map((x) => [x.account, x.server_url, x.books.map((y) => y.id)])).toEqual([
      ['ana', 'https://work', ['w1', 'w2']],
      ['bo', 'https://work', ['w3']],
      ['ana', 'https://home', ['h1']],
    ]);
  });
});

describe('plural', () => {
  it('pt-BR plurals', () => {
    expect(plural(1, 'livro', 'livros')).toBe('1 livro');
    expect(plural(0, 'livro', 'livros')).toBe('0 livros');
    expect(plural(3, 'nota', 'notas')).toBe('3 notas');
  });
});
