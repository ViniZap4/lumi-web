import { describe, it, expect, beforeEach } from 'vitest';
import { accountState, cacheFresh, greeting, longDate, mergeToday, relTime, runPool, todayQuery, TODAY_MAX_AGE_MS, TODAY_NO_HEAD_AGE_MS } from './today.ts';
import { TodayAggregator, clearTodayCache, type TodayBook } from './today.svelte.ts';
import type { AgendaItem } from '../ops/dates-ops.ts';

const T = '2026-12-02';
const item = (title: string, p: Partial<AgendaItem> = {}): AgendaItem => ({ kind: 'task', note: title + '.md', note_id: title, order: 0, title, date: T, done: false, ...p });

describe('runPool', () => {
  it('never runs more than `limit` at once and reports every outcome', async () => {
    let live = 0;
    let peak = 0;
    const seen: number[] = [];
    const out = await runPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5 + (n % 3)));
      live--;
      if (n === 4) throw new Error('boom');
      return n * 2;
    }, (n) => seen.push(n));
    expect(peak).toBe(3);
    expect(seen.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(out[3].status).toBe('rejected');
    expect(out[6]).toEqual({ status: 'fulfilled', value: 14 });
  });
  it('an empty list resolves at once', async () => {
    expect(await runPool([], 3, async () => 1)).toEqual([]);
  });
});

describe('cache policy', () => {
  const c = { today: T, head: 7, at: 1000, items: [] };
  it('same head: fresh up to the max age', () => {
    expect(cacheFresh(c, T, 7, 1000 + TODAY_MAX_AGE_MS - 1)).toBe(true);
    expect(cacheFresh(c, T, 7, 1000 + TODAY_MAX_AGE_MS)).toBe(false);
  });
  it('a moved head, another day or no cache: stale', () => {
    expect(cacheFresh(c, T, 8, 1001)).toBe(false);
    expect(cacheFresh(c, '2026-12-03', 7, 1001)).toBe(false);
    expect(cacheFresh(null, T, 7, 1001)).toBe(false);
  });
  it('unknown head: trusted briefly', () => {
    const z = { ...c, head: 0 };
    expect(cacheFresh(z, T, 0, 1000 + TODAY_NO_HEAD_AGE_MS - 1)).toBe(true);
    expect(cacheFresh(z, T, 0, 1000 + TODAY_NO_HEAD_AGE_MS)).toBe(false);
  });
  it('asks for today plus overdue, open items only', () => {
    expect(todayQuery(T)).toMatchObject({ from: T, to: T, overdue: true, done: false });
  });
});

describe('mergeToday', () => {
  it('overdue first (oldest first), then timed today, then untimed; drops done, daily and future', () => {
    const rows = mergeToday(
      [
        { vault: 'a', book: 'A', bookOrder: 0, items: [item('later-today'), item('done', { done: true }), item('daily', { kind: 'daily' }), item('tomorrow', { date: '2026-12-03' })] },
        { vault: 'b', book: 'B', bookOrder: 1, items: [item('at9', { time: '09:00' }), item('late2', { date: '2026-11-30', overdue: true }), item('late1', { date: '2026-11-20', overdue: true })] },
      ],
      T,
    );
    expect(rows.map((r) => r.item.title)).toEqual(['late1', 'late2', 'at9', 'later-today']);
    expect(rows[0]).toMatchObject({ vault: 'b', book: 'B', overdue: true });
  });
});

describe('header text (pt-BR)', () => {
  it('greets by time of day', () => {
    expect(greeting(new Date(2026, 11, 2, 7))).toBe('Bom dia');
    expect(greeting(new Date(2026, 11, 2, 14))).toBe('Boa tarde');
    expect(greeting(new Date(2026, 11, 2, 22))).toBe('Boa noite');
    expect(greeting(new Date(2026, 11, 2, 3))).toBe('Boa noite');
  });
  it('long date', () => {
    expect(longDate(new Date(2026, 11, 2))).toBe('quarta-feira, 2 de dezembro de 2026');
  });
  it('relative time', () => {
    const now = Date.parse('2026-12-02T12:00:00Z');
    expect(relTime('2026-12-02T11:59:50Z', now)).toBe('agora');
    expect(relTime('2026-12-02T11:55:00Z', now)).toBe('há 5 min');
    expect(relTime('2026-12-02T09:00:00Z', now)).toBe('há 3 h');
    expect(relTime('2026-12-01T12:00:00Z', now)).toBe('ontem');
    expect(relTime('2026-11-28T12:00:00Z', now)).toBe('há 4 dias');
    expect(relTime('bad', now)).toBe('');
  });
  it('account dot: the most urgent book state', () => {
    expect(accountState(['up_to_date', 'offline', 'syncing'], 'up_to_date')).toBe('offline');
    expect(accountState(['read_only'], 'syncing')).toBe('up_to_date');
    expect(accountState([], 'syncing')).toBe('syncing');
  });
});

describe('TodayAggregator', () => {
  beforeEach(() => clearTodayCache());
  const books = (n: number, extra: Partial<TodayBook> = {}): TodayBook[] =>
    Array.from({ length: n }, (_, i) => ({ vault: 'v' + i, name: 'B' + i, order: i, head: 5, readable: true, ...extra }));

  it('reads every book with bounded concurrency and merges the rows', async () => {
    let live = 0;
    let peak = 0;
    const agg = new TodayAggregator(async (v) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 3));
      live--;
      return { from: T, to: T, today: T, items: [item('t-' + v)] };
    }, () => 1000, 3);
    await agg.load(books(8), T);
    expect(peak).toBeLessThanOrEqual(3);
    expect(agg.rows).toHaveLength(8);
    expect(Object.values(agg.states).every((s) => s === 'ok')).toBe(true);
  });

  it('reuses the cache while the head is unchanged; re-reads only the moved book', async () => {
    const calls: string[] = [];
    const read = async (v: string) => (calls.push(v), { from: T, to: T, today: T, items: [item('t-' + v)] });
    const a1 = new TodayAggregator(read, () => 1000);
    await a1.load(books(3), T);
    expect(calls).toEqual(['v0', 'v1', 'v2']);
    // A new Início (back from a book): paints from cache, no reads.
    const a2 = new TodayAggregator(read, () => 2000);
    await a2.load(books(3), T);
    expect(calls).toHaveLength(3);
    expect(a2.rows).toHaveLength(3);
    const moved = books(3);
    moved[1] = { ...moved[1], head: 6 };
    await a2.load(moved, T);
    expect(calls).toEqual(['v0', 'v1', 'v2', 'v1']);
  });

  it('does not ask books that cannot be read now; keeps rows of a failed refresh', async () => {
    const calls: string[] = [];
    let fail = false;
    const read = async (v: string) => {
      calls.push(v);
      if (fail) throw new Error('down');
      return { from: T, to: T, today: T, items: [item('t-' + v)] };
    };
    const agg = new TodayAggregator(read, () => 1000);
    await agg.load([{ vault: 'x', name: 'X', order: 0, head: 1, readable: false }], T);
    expect(calls).toEqual([]);
    expect(agg.states.x).toBe('skipped');
    await agg.load(books(1), T);
    fail = true;
    await agg.load(books(1), T, { force: true });
    expect(agg.states.v0).toBe('ok');
    expect(agg.rows).toHaveLength(1);
    clearTodayCache();
    const fresh = new TodayAggregator(read, () => 1000);
    await fresh.load(books(1), T);
    expect(fresh.states.v0).toBe('error');
    expect(fresh.failed).toEqual(['B0']);
  });

  it('markDone hides the item at once', async () => {
    const agg = new TodayAggregator(async () => ({ from: T, to: T, today: T, items: [item('a'), item('b')] }), () => 1000);
    await agg.load(books(1), T);
    const it = agg.rows[0].item;
    agg.markDone('v0', it, true);
    expect(agg.rows.map((r) => r.item.title)).toEqual(['b']);
  });
});
