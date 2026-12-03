// "Todos os livros" in the calendar (calendar redesign): the agenda of
// every book on this device, read like Início's Hoje — one agenda.read
// per book, at most TODAY_CONCURRENCY in flight — and merged, each item
// tagged with its book (tint, chip, `/` filter). Pure but for `read`.

import type { AgendaItem, AgendaResult } from '../ops/dates-ops.ts';
import { runPool, TODAY_CONCURRENCY } from '../home/today.ts';
import type { AgendaArgs } from './agenda.svelte.ts';

export interface BookRef {
  vault: string;
  name: string;
  /** false: not asked now (sign-in needed, revoked, offline). */
  readable: boolean;
}

/** An agenda item that knows its book (client side only, never on the wire). */
export type CalItem = AgendaItem & { vault?: string; book?: string };

export type Reader = (vault: string, args: AgendaArgs, signal?: AbortSignal) => Promise<AgendaResult>;

export function tagItems(items: readonly AgendaItem[], b: { vault: string; name: string }): CalItem[] {
  return items.map((it) => ({ ...it, vault: b.vault, book: b.name }));
}

/** Read `books` with bounded concurrency; failed books are named. */
export async function readBooks(books: readonly BookRef[], args: AgendaArgs, read: Reader, signal?: AbortSignal, limit = TODAY_CONCURRENCY): Promise<{ items: CalItem[]; failed: string[] }> {
  const want = books.filter((b) => b.readable);
  const items: CalItem[] = [];
  const failed: string[] = [];
  await runPool(want, limit, (b) => read(b.vault, args, signal), (b, r) => {
    if (r.status === 'fulfilled') items.push(...tagItems(r.value.items ?? [], b));
    else failed.push(b.name);
  });
  return { items, failed };
}

/** A stable hue per book (the 3 px bar of an item from another book). */
export function bookHue(vault: string): number {
  let h = 7;
  for (let i = 0; i < vault.length; i++) h = (h * 33 + vault.charCodeAt(i)) % 360;
  return h;
}
