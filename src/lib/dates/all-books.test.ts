import { describe, expect, it } from 'vitest';
import { readBooks, bookHue, tagItems } from './all-books.ts';
import { calendarFilter } from './calendar-keys.ts';
import { timedBlocks } from './calendar-layout.ts';
import { ChangeFlash, changedKeys } from '../change-flash.ts';
import type { AgendaItem } from '../ops/dates-ops.ts';

const item = (p: Partial<AgendaItem>): AgendaItem => ({ kind: 'task', note: 'a.md', order: 0, title: 't', done: false, ...p });

describe('calendar: todos os livros', () => {
  it('reads readable books with bounded concurrency and tags their items', async () => {
    let live = 0;
    let peak = 0;
    const read = async (v: string) => {
      live++;
      peak = Math.max(peak, live);
      await new Promise((r) => setTimeout(r, 5));
      live--;
      if (v === 'bad') throw new Error('x');
      return { from: '', to: '', today: '', items: [item({ title: v })] };
    };
    const books = ['a', 'b', 'c', 'd', 'bad'].map((v) => ({ vault: v, name: v.toUpperCase(), readable: true }));
    books.push({ vault: 'off', name: 'OFF', readable: false });
    const r = await readBooks(books, { from: 'x', to: 'y' }, read, undefined, 2);
    expect(peak).toBeLessThanOrEqual(2);
    expect(r.items.map((i) => `${i.vault}:${i.book}`).sort()).toEqual(['a:A', 'b:B', 'c:C', 'd:D']);
    expect(r.failed).toEqual(['BAD']);
  });

  it('filters by book and tints by a stable hue', () => {
    const items = [...tagItems([item({ title: 'x' })], { vault: 'v1', name: 'Um' }), ...tagItems([item({ title: 'y' })], { vault: 'v2', name: 'Dois' })];
    expect(calendarFilter(items, { kinds: new Set(['task']), tag: '', person: '', book: 'v2' }).map((i) => i.title)).toEqual(['y']);
    expect(bookHue('v2')).toBe(bookHue('v2'));
    expect(bookHue('v1')).not.toBe(bookHue('v2'));
  });

  it('a timed note with a known end spans to it', () => {
    const [b] = timedBlocks([{ ...item({ kind: 'note', date: 'd', time: '14:00' }), endTime: '15:30' } as AgendaItem]);
    expect(b.end - b.start).toBe(90);
  });
});

describe('change flash', () => {
  it('flashes changed and new keys, never on the first read', () => {
    const f = new ChangeFlash();
    expect(f.next([{ k: 'a', v: 1 }], (x) => x.k, (x) => String(x.v)).size).toBe(0);
    expect([...f.next([{ k: 'a', v: 2 }, { k: 'b', v: 1 }], (x) => x.k, (x) => String(x.v))]).toEqual(['a', 'b']);
    expect(changedKeys(null, new Map([['a', '1']])).size).toBe(0);
  });
});
