// @vitest-environment jsdom
//
// LGPD: a book's stored row leaves the device with it, also the `id@fixed`
// copy a fixed-server build wrote on the same device (LUMI-365). Another
// account's row under the same id is not touched.

import { expect, it, vi } from 'vitest';
import { AccountRegistry } from './accounts.svelte.ts';
import { BooksStore } from './books.svelte.ts';
import { MemoryStore } from './storage.ts';
import type { Book } from './books-model.ts';

// The rest of what is kept has its own test (forget-book.test.ts).
vi.mock('./forget-book.ts', () => ({ forgetAccount: async () => {}, forgetBooks: async () => {} }));

const S = 'https://a.example';
const T = 'https://b.example';
const at = '2026-01-01T00:00:00Z';
const meta = (server_url: string, username: string) => ({ server_url, username, user_id: 'u-' + username, display_name: username, added_at: at, expires_at: null, remember: true });
const row = (id: string, server_url: string, account: string): Book => ({ id, name: id, kind: 'bound', server_url, account, vault_id: id, sort: 10, added_at: at, last_opened_at: null });

async function device(rows: Record<string, Book>) {
  const durable = new MemoryStore();
  for (const [k, b] of Object.entries(rows)) await durable.put('books', k, b);
  const accounts = new AccountRegistry({ durable, tab: null, legacy: null });
  await accounts.init();
  await accounts.add(meta(S, 'ana'), 'tk');
  await accounts.add(meta(T, 'eva'), 'tk');
  const books = new BooksStore({ accounts, durable, tab: null, local: null, offline: null });
  await books.init();
  const has = async (k: string) => !!(await durable.get('books', k));
  return { books, has, durable, accounts };
}

it('removing an account deletes its rows under both keys', async () => {
  const { books, has } = await device({ x: row('x', S, 'ana'), 'x@fixed': row('x', S, 'ana'), 'y@fixed': row('y', S, 'ana') });
  books.removeAccount(`${S}#ana`);
  await vi.waitFor(async () => expect([await has('x'), await has('x@fixed'), await has('y@fixed')]).toEqual([false, false, false]));
});

it('also when the list shows that id through another account, whose row stays', async () => {
  const { books, has } = await device({ x: row('x', T, 'eva'), 'x@fixed': row('x', S, 'ana') });
  expect(books.list.map((b) => b.account)).toEqual(['eva']);
  books.removeAccount(`${S}#ana`);
  await vi.waitFor(async () => expect(await has('x@fixed')).toBe(false));
  expect(await has('x')).toBe(true);
});

it('"Remover da lista" deletes both of its rows and never another account\'s', async () => {
  const { books, has } = await device({ x: row('x', S, 'ana'), 'x@fixed': row('x', S, 'ana'), z: row('z', S, 'ana'), 'z@fixed': row('z', T, 'eva') });
  books.removeFromList('x');
  books.removeFromList('z');
  await vi.waitFor(async () => expect([await has('x'), await has('x@fixed'), await has('z')]).toEqual([false, false, false]));
  expect(await has('z@fixed')).toBe(true);
});

it('an account signed out in another tab: its books are not written back', async () => {
  const { books, has, durable } = await device({ x: row('x', S, 'ana'), z: row('z', T, 'eva') });
  // The other tab: the account's row goes, then its books'.
  await durable.delete('accounts', `${S}#ana`);
  await durable.delete('books', 'x');
  const put = vi.spyOn(durable, 'put');
  books.setActive('z');
  books.setActive('x');
  await vi.waitFor(() => expect(put.mock.calls.filter(([s, k]) => s === 'books' && k === 'z').length).toBeGreaterThan(1));
  await new Promise((r) => setTimeout(r, 20));
  expect(put.mock.calls.some(([, k]) => k === 'x')).toBe(false);
  expect([await has('x'), await has('z')]).toEqual([false, true]);
});

it('signed out over there while this tab was writing them: they go again', async () => {
  const { books, has, durable } = await device({ x: row('x', S, 'ana'), z: row('z', T, 'eva') });
  const real = durable.put.bind(durable);
  let left = false;
  vi.spyOn(durable, 'put').mockImplementation(async (s, k, v) => {
    if (s === 'books' && k === 'x' && !left) {
      left = true;
      await durable.delete('accounts', `${S}#ana`);
      await durable.delete('books', 'x');
    }
    await real(s, k, v);
  });
  books.setActive('x');
  await vi.waitFor(() => expect(left).toBe(true));
  await vi.waitFor(async () => expect(await has('x')).toBe(false));
  await new Promise((r) => setTimeout(r, 20));
  expect([await has('x'), await has('z')]).toEqual([false, true]);
});
