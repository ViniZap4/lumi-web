// Books grouped by account (SPEC-PARTE2 §2): the book switcher under
// the book chip lists every book under its account's header (headers
// are not rows). Pure.

import { bookAccountKey, selectorOrder, type Book } from './books-model.ts';

export interface AccountGroup {
  /** accountKey(server_url, account). */
  key: string;
  server_url: string;
  account: string;
  books: Book[];
}

/** Accounts in selector order (each account where its first book
 *  appears), books in selector order inside — so the g1–g9 numbers
 *  shown on rows are the ones that open them. */
export function accountGroups(books: readonly Book[]): AccountGroup[] {
  const out: AccountGroup[] = [];
  for (const b of selectorOrder(books)) {
    const key = bookAccountKey(b);
    let g = out.find((x) => x.key === key);
    if (!g) out.push((g = { key, server_url: b.server_url, account: b.account, books: [] }));
    g.books.push(b);
  }
  return out;
}

/** pt-BR count: 1 livro, 2 livros, 0 livros. */
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
