// Início → Hoje (HOME.md): today's agenda plus what is overdue, across
// every book of every account on this device. Pure parts: the query,
// the bounded-concurrency runner, the cache policy and the merge. The
// reactive aggregator is today.svelte.ts (lazy, Início chunk).

import type { AgendaItem } from '../ops/dates-ops.ts';

/** Books read at once: the home never fans out to every book together. */
export const TODAY_CONCURRENCY = 3;
/** Items the section shows (the rest is behind "Ver agenda"). */
export const TODAY_SHOWN = 8;
/** Items asked per book (enough to fill the section from one book). */
export const TODAY_PER_BOOK = 20;
/** A cached answer is reused while the book's feed head has not moved,
 *  up to this age (clock changes, items crossing into overdue). */
export const TODAY_MAX_AGE_MS = 10 * 60_000;
/** Without a known head (feed not connected yet) the answer is trusted
 *  this long. */
export const TODAY_NO_HEAD_AGE_MS = 2 * 60_000;

/** `agenda.read` args for the home: today plus overdue, open items only. */
export function todayQuery(today: string): { from: string; to: string; overdue: boolean; done: boolean; limit: number } {
  return { from: today, to: today, overdue: true, done: false, limit: TODAY_PER_BOOK };
}

export interface CacheEntry {
  /** Local day the answer is for. */
  today: string;
  /** Feed head of the book when it was read (0 = unknown). */
  head: number;
  /** epoch ms. */
  at: number;
  items: AgendaItem[];
}

/** Whether a cached answer can stand without a new read. */
export function cacheFresh(c: CacheEntry | null | undefined, today: string, head: number, now: number): boolean {
  if (!c || c.today !== today) return false;
  const age = now - c.at;
  if (age < 0) return false;
  if (head > 0 && c.head === head) return age < TODAY_MAX_AGE_MS;
  return c.head === 0 && head === 0 && age < TODAY_NO_HEAD_AGE_MS;
}

/**
 * Runs `fn` over `items` with at most `limit` calls in flight, in input
 * order of start. `onEach` sees every outcome as it lands (sections fill
 * in as books answer). Never rejects.
 */
export async function runPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (it: T) => Promise<R>,
  onEach?: (it: T, r: PromiseSettledResult<R>) => void,
): Promise<PromiseSettledResult<R>[]> {
  const out: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      let r: PromiseSettledResult<R>;
      try {
        r = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (e) {
        r = { status: 'rejected', reason: e };
      }
      out[i] = r;
      onEach?.(items[i], r);
    }
  };
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

/** An item on the home, with the book it came from. */
export interface TodayRow {
  vault: string;
  book: string;
  /** The book's place in the books order (ties break by it). */
  bookOrder: number;
  item: AgendaItem;
  overdue: boolean;
}

/** Items that belong in Hoje: open, dated today or before. The daily
 *  note itself is the "Nota de hoje" button, not a row. */
export function todayRelevant(it: AgendaItem, today: string): boolean {
  if (it.done || it.kind === 'daily' || !it.date) return false;
  return it.date <= today;
}

/** Overdue first (oldest first), then today (timed first, by time),
 *  then by book order and the book's own order. */
export function mergeToday(books: ReadonlyArray<{ vault: string; book: string; bookOrder: number; items: readonly AgendaItem[] }>, today: string): TodayRow[] {
  const rows: TodayRow[] = [];
  for (const b of books) {
    for (const it of b.items) {
      if (!todayRelevant(it, today)) continue;
      rows.push({ vault: b.vault, book: b.book, bookOrder: b.bookOrder, item: it, overdue: !!it.overdue || (it.date ?? today) < today });
    }
  }
  rows.sort((a, b) => {
    if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
    const da = a.item.date ?? '';
    const db = b.item.date ?? '';
    if (da !== db) return da < db ? -1 : 1;
    const ta = a.item.time ?? '99:99';
    const tb = b.item.time ?? '99:99';
    if (ta !== tb) return ta < tb ? -1 : 1;
    if (a.bookOrder !== b.bookOrder) return a.bookOrder - b.bookOrder;
    return (a.item.order ?? 0) - (b.item.order ?? 0);
  });
  return rows;
}

// ---- header ------------------------------------------------------------------------

const WEEKDAYS_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const MONTHS_LONG = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "Bom dia" (5–12 h), "Boa tarde" (12–18 h), "Boa noite". */
export function greeting(now: Date): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** "quarta-feira, 2 de dezembro de 2026" (pt-BR long form, device zone). */
export function longDate(now: Date): string {
  return `${WEEKDAYS_LONG[now.getDay()]}, ${now.getDate()} de ${MONTHS_LONG[now.getMonth()]} de ${now.getFullYear()}`;
}

/** "agora", "há 5 min", "há 3 h", "ontem", "há 4 dias", "12 nov". */
export function relTime(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return 'ontem';
  if (d < 14) return `há ${d} dias`;
  const dt = new Date(t);
  const base = `${dt.getDate()} ${MONTHS_LONG[dt.getMonth()].slice(0, 3)}`;
  return dt.getFullYear() === new Date(now).getFullYear() ? base : `${base} ${dt.getFullYear()}`;
}

// ---- header: one sync dot per account ---------------------------------------------------

type DotState = 'not_bound' | 'needs_login' | 'error' | 'offline' | 'syncing' | 'read_only' | 'up_to_date';
const DOT_RANK: Record<DotState, number> = { needs_login: 6, error: 5, offline: 4, syncing: 3, up_to_date: 2, read_only: 1, not_bound: 0 };

/** The account's dot: the most urgent state among its books (read-only
 *  books count as up to date); with no books, what the account says. */
export function accountState(bookStates: readonly DotState[], fallback: DotState): DotState {
  let best: DotState | null = null;
  for (const raw of bookStates) {
    const s: DotState = raw === 'read_only' ? 'up_to_date' : raw;
    if (best == null || DOT_RANK[s] > DOT_RANK[best]) best = s;
  }
  return best ?? fallback;
}
