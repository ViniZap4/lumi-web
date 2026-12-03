// Início in the books store (HOME.md): homeOpen routing, opening a book
// leaves Início, the books manager returns to Início, and an account
// leaving the device takes its recents with it (LGPD).
import { describe, it, expect, beforeEach } from 'vitest';
import { AccountRegistry } from '../accounts.svelte.ts';
import { BooksStore } from '../books.svelte.ts';
import { MemoryStore } from '../storage.ts';
import { recordRecent, readRecents } from './recents.ts';
import { appRoute } from './route.ts';
import type { Book } from '../books-model.ts';

const book = (id: string, account = 'ana'): Book => ({ id, name: id.toUpperCase(), kind: 'bound', server_url: 'https://a.example', account, vault_id: 'v-' + id, sort: 10, added_at: '2026-01-01T00:00:00Z', last_opened_at: null });

let books: BooksStore;
const route = () => appRoute({ authenticated: true, pickerOpen: books.pickerOpen, homeOpen: books.homeOpen, hasActive: books.active != null });

beforeEach(async () => {
  localStorage.clear();
  const accounts = new AccountRegistry({ durable: new MemoryStore(), tab: null, legacy: null, fetch: (() => Promise.reject(new TypeError('offline'))) as typeof fetch });
  await accounts.init();
  books = new BooksStore({ accounts, durable: new MemoryStore(), tab: null, local: null, offline: null });
  await books.init();
  books.list = [book('a'), book('b')];
});

describe('Início routing in the books store', () => {
  it('openHome shows Início over the active book; opening a book leaves it', () => {
    books.setActive('a');
    expect(route()).toBe('vault');
    books.openHome();
    expect(route()).toBe('home');
    expect(books.activeID).toBe('a');
    books.setActive('b');
    expect(route()).toBe('vault');
    expect(books.homeOpen).toBe(false);
  });

  it('Gerenciar livros from Início returns to Início on close', () => {
    books.openHome();
    books.openPicker();
    expect(route()).toBe('vaults');
    books.closePicker();
    expect(route()).toBe('home');
  });

  it('with no active book the route is Início (never a blank book)', () => {
    expect(route()).toBe('home');
  });

  it('removing an account clears its recents', async () => {
    const key = 'https://a.example#ana';
    recordRecent(key, { vault: 'v-a', note: 'n', title: 'Nota', kind: 'markdown' }, localStorage);
    recordRecent('https://b.example#bia', { vault: 'v-x', note: 'n', title: 'Outra', kind: 'markdown' }, localStorage);
    books.removeAccount(key);
    await new Promise((r) => setTimeout(r, 0));
    await import('./recents.ts');
    await new Promise((r) => setTimeout(r, 0));
    expect(readRecents(key, localStorage)).toEqual([]);
    expect(readRecents('https://b.example#bia', localStorage)).toHaveLength(1);
  });
});
