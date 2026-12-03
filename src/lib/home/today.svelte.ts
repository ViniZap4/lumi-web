// Início → Hoje, reactive (HOME.md). One `agenda.read` per book, at
// most TODAY_CONCURRENCY in flight, answers cached in memory per book
// and reused while the book's feed head has not moved (today.ts
// cacheFresh). The first paint uses whatever the cache holds (even
// stale), then books fill in as they answer. Books that cannot be read
// now (sign-in needed, revoked, offline) keep their cached rows and are
// not asked.
//
// The cache lives for the tab (module scope): going back to Início from
// a book repaints at once and asks only the books that changed.

import { cacheFresh, mergeToday, runPool, todayQuery, TODAY_CONCURRENCY, type CacheEntry, type TodayRow } from './today.ts';
import type { AgendaItem, AgendaResult } from '../ops/dates-ops.ts';

export interface TodayBook {
  vault: string;
  name: string;
  order: number;
  /** Feed head of the book (0 = unknown). */
  head: number;
  /** false: do not ask the server now (needs sign-in, revoked, offline). */
  readable: boolean;
}

export type BookState = 'idle' | 'loading' | 'ok' | 'error' | 'skipped';

export type AgendaReader = (vault: string, args: ReturnType<typeof todayQuery>, signal?: AbortSignal) => Promise<AgendaResult>;

const cache = new Map<string, CacheEntry>();

/** Tests and sign-out: forget every cached answer. */
export function clearTodayCache(vault?: string): void {
  if (vault) cache.delete(vault);
  else cache.clear();
}

export class TodayAggregator {
  /** vault → load state. */
  states = $state<Record<string, BookState>>({});
  /** vault → items (cached or fresh). */
  private items = $state.raw<Record<string, AgendaItem[]>>({});
  private books = $state.raw<TodayBook[]>([]);
  today = $state('');
  /** The merged rows, all of them (the view caps what it shows). */
  readonly rows: TodayRow[] = $derived(
    mergeToday(
      this.books.filter((b) => this.items[b.vault]).map((b) => ({ vault: b.vault, book: b.name, bookOrder: b.order, items: this.items[b.vault] })),
      this.today,
    ),
  );
  /** Some book is still being read (and has nothing cached to show). */
  readonly pending = $derived(this.books.some((b) => this.states[b.vault] === 'loading' && !this.items[b.vault]));
  /** Books that failed to answer (their names, for one calm line). */
  readonly failed = $derived(this.books.filter((b) => this.states[b.vault] === 'error').map((b) => b.name));

  /** Vaults with a read in flight (a second load never asks twice). */
  private inflight = new Set<string>();
  private ctl = new AbortController();
  private dead = false;

  constructor(
    private read: AgendaReader,
    private now: () => number = Date.now,
    private limit = TODAY_CONCURRENCY,
  ) {}

  /** Paint from the cache, then read the books whose answer is stale.
   *  `force` re-reads every readable book (the `r` key); `only` limits
   *  the reads to one book (after a toggle in it). */
  async load(books: readonly TodayBook[], today: string, opts: { force?: boolean; only?: string } = {}): Promise<void> {
    if (this.dead) return;
    this.books = [...books];
    this.today = today;
    const items: Record<string, AgendaItem[]> = {};
    const states: Record<string, BookState> = {};
    const want: TodayBook[] = [];
    const t = this.now();
    for (const b of books) {
      const c = cache.get(b.vault);
      if (c && c.today === today) items[b.vault] = c.items;
      const has = !!items[b.vault];
      if (this.inflight.has(b.vault)) {
        states[b.vault] = 'loading';
        continue;
      }
      const stale = opts.only ? opts.only === b.vault : opts.force || !cacheFresh(c, today, b.head, t);
      if (!b.readable) states[b.vault] = has ? 'ok' : 'skipped';
      else if (!stale) states[b.vault] = has ? 'ok' : (this.states[b.vault] ?? 'idle');
      else {
        states[b.vault] = 'loading';
        want.push(b);
      }
    }
    this.items = items;
    this.states = states;
    if (want.length === 0) return;
    for (const b of want) this.inflight.add(b.vault);
    await runPool(
      want,
      this.limit,
      (b) => this.read(b.vault, todayQuery(today), this.ctl.signal),
      (b, r) => {
        this.inflight.delete(b.vault);
        if (this.dead) return;
        if (r.status === 'fulfilled') {
          const its = r.value.items ?? [];
          cache.set(b.vault, { today, head: b.head, at: this.now(), items: its });
          if (today === this.today) this.items = { ...this.items, [b.vault]: its };
          this.states = { ...this.states, [b.vault]: 'ok' };
        } else {
          // A failed refresh keeps the cached rows on screen.
          this.states = { ...this.states, [b.vault]: this.items[b.vault] ? 'ok' : 'error' };
        }
      },
    );
  }

  /** Optimistic: the item disappears from Hoje (done) until the next read. */
  markDone(vault: string, it: AgendaItem, done: boolean): void {
    const list = this.items[vault];
    if (!list) return;
    const next = list.map((x) => (x === it ? { ...x, done } : x));
    this.items = { ...this.items, [vault]: next };
    const c = cache.get(vault);
    if (c) cache.set(vault, { ...c, items: next, at: 0 });
  }

  destroy(): void {
    this.dead = true;
    this.ctl.abort();
  }
}
