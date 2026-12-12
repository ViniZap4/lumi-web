// spec/vectors/home/books-order.cases.json (SPEC-PARTE2 §2.1, LUMI-292):
// Início's manual order, grouped by account, and J/K within the group.
// Skips without the spec submodule.
import { describe, it, expect } from 'vitest';
import { moveInGroup, type OrderBook } from './books-order.ts';
import { sortBooks } from '../books-model.ts';
import { homeSections } from './home-groups.ts';

interface VBook { id: string; account: string; sort: number; last_opened_at?: string | null }
interface Case { id: string; books: VBook[]; filtering?: boolean; move?: { id: string; dir: 'up' | 'down' }; expect: { order: string[]; moved?: boolean } }

const a = import.meta.glob('/spec/vectors/home/books-order.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const b = import.meta.glob('../../../../spec/vectors/home/books-order.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;

type B = OrderBook & { name: string; last_opened_at: string | null };
const toBook = (v: VBook): B => {
  const [user, host] = v.account ? v.account.split('@') : ['', ''];
  return { id: v.id, name: v.id, sort: v.sort, account: user, server_url: host ? 'https://' + host : '', last_opened_at: v.last_opened_at ?? null };
};
const labels = { thisDevice: 'Este aparelho', personal: 'Pessoais', org: 'Organização', server: (u: string) => u };

describe.skipIf(!doc)('home books order vectors', () => {
  for (const c of doc?.cases ?? []) {
    it(c.id, () => {
      let list = c.books.map(toBook);
      const before = new Map(list.map((x) => [x.id, x.last_opened_at]));
      if (c.move) {
        const next = moveInGroup(list, c.move.id, c.move.dir, !!c.filtering);
        if (c.expect.moved !== undefined) expect(next !== null).toBe(c.expect.moved);
        if (next) list = next;
      }
      for (const x of list) expect(x.last_opened_at).toBe(before.get(x.id));
      const order = homeSections(sortBooks(list), () => null, labels).flatMap((s) => s.books.map((x) => x.id));
      expect(order).toEqual(c.expect.order);
    });
  }
});
