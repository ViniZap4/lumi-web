import { describe, expect, it } from 'vitest';
import { homeSections } from './home-groups.ts';
import type { BookGroup } from '../book-access.ts';

const L = { thisDevice: 'Este aparelho', personal: 'Pessoais', org: 'Organização', server: (u: string) => u.replace(/^https?:\/\//, '') };
const bk = (id: string, account: string, server_url = 'https://a.example') => ({ id, name: id, account, server_url });

describe('Início groups (SPEC-PARTE2 §2.1, §2.2)', () => {
  it('one account: no headers', () => {
    const s = homeSections([bk('x', 'ana'), bk('y', 'ana')], () => null, L);
    expect(s.map((x) => [x.header, x.books.map((b) => b.id)])).toEqual([[null, ['x', 'y']]]);
  });
  it('several accounts: headers, most recent group first, order kept', () => {
    const s = homeSections([bk('b1', 'bob', 'https://b.example'), bk('a1', 'ana'), bk('b2', 'bob', 'https://b.example')], () => null, L);
    expect(s.map((x) => [x.header, x.books.map((b) => b.id)])).toEqual([['bob@b.example', []], [null, ['b1', 'b2']], ['ana@a.example', []], [null, ['a1']]]);
  });
  it('server groups: Pessoais, named groups, Organização; filter by header', () => {
    const g: Record<string, BookGroup> = { p: { kind: 'personal', name: '' }, o: { kind: 'org', name: '' }, t: { kind: 'group', name: 'Time' } };
    const books = [bk('o', 'ana'), bk('t', 'ana'), bk('n', 'ana'), bk('p', 'ana')];
    const s = homeSections(books, (b) => g[b.id] ?? null, L);
    expect(s.map((x) => x.header)).toEqual([null, 'Pessoais', 'Time', 'Organização']);
    const f = homeSections(books, (b) => g[b.id] ?? null, L, 'time');
    expect(f.map((x) => [x.header, x.books.map((b) => b.id)])).toEqual([['Time', ['t']]]);
  });
});
