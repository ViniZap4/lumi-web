// Início's book order (SPEC-PARTE2 §2.1, LUMI-292; spec/vectors/home). Pure.
//
// - The list is the device's manual order: `sort`, ties by id (bytewise).
//   Never last opened.
// - `J` / `K` (books.move) trade the book with the next / previous book of
//   the same account group (and server group, when `same` says so); books of
//   other accounts in between do not count, the group's edge is a no-op.
// - The filter disables reordering. `last_opened_at` is never read or written.

import { bookAccountKey, SORT_STEP } from '../books-model.ts';

export interface OrderBook {
  id: string;
  sort: number;
  server_url: string;
  account: string;
}

const byId = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The manual order. */
export function manualOrder<B extends OrderBook>(list: readonly B[]): B[] {
  return [...list].sort((a, b) => a.sort - b.sort || byId(a.id, b.id));
}

/** The list after moving `id` one place within its group, `sort`
 *  renumbered in steps of 10; null when nothing moves. */
export function moveInGroup<B extends OrderBook>(
  list: readonly B[],
  id: string,
  dir: 'up' | 'down',
  filtering = false,
  same: (a: B, b: B) => boolean = () => true,
): B[] | null {
  if (filtering) return null;
  const ord = manualOrder(list);
  const at = ord.findIndex((b) => b.id === id);
  if (at < 0) return null;
  const me = ord[at];
  const d = dir === 'down' ? 1 : -1;
  for (let j = at + d; j >= 0 && j < ord.length; j += d) {
    const o = ord[j];
    if (bookAccountKey(o) !== bookAccountKey(me) || !same(me, o)) continue;
    [ord[at], ord[j]] = [ord[j], ord[at]];
    return ord.map((b, i) => (b.sort === (i + 1) * SORT_STEP ? b : { ...b, sort: (i + 1) * SORT_STEP }));
  }
  return null;
}
