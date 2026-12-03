import { describe, expect, it } from 'vitest';
import type { AgendaItem } from '../ops/dates-ops.ts';
import { allOfDay, dayItems, hourRange, isTimed, itemSpan, listDays, timedBlocks, weekSpans, hhmm, snap, minutesOf } from './calendar-layout.ts';
import { isoWeek } from './when.ts';
import { calendarFilter } from './calendar-keys.ts';
import { quickTaskText } from './agenda.svelte.ts';

let n = 0;
const it_ = (p: Partial<AgendaItem>): AgendaItem => ({ kind: 'task', note: 'a.md', order: n++, title: 't' + n, done: false, ...p });
const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];

describe('calendar layout', () => {
  it('spans: start–end and start + later due; not daily, not stale', () => {
    expect(itemSpan(it_({ start: '2026-12-01', end: '2026-12-03', date: '2026-12-01' }))).toEqual({ s: '2026-12-01', e: '2026-12-03' });
    expect(itemSpan(it_({ start: '2026-12-01', due: '2026-12-04', date: '2026-12-04' }))).toEqual({ s: '2026-12-01', e: '2026-12-04' });
    expect(itemSpan(it_({ date: '2026-12-01' }))).toBeNull();
    expect(itemSpan(it_({ start: '2026-01-01', end: '2026-12-01' }))).toBeNull();
    expect(itemSpan(it_({ kind: 'daily', start: '2026-12-01', end: '2026-12-03' }))).toBeNull();
  });

  it('week bars stack and clip at the week edges', () => {
    const a = it_({ start: '2026-11-28', end: '2026-12-02', title: 'a' });
    const b = it_({ start: '2026-12-01', end: '2026-12-08', title: 'b' });
    const c = it_({ start: '2026-12-04', end: '2026-12-05', title: 'c' });
    const { bars, rows } = weekSpans([a, b, c], week);
    expect(rows).toBe(2);
    const by = Object.fromEntries(bars.map((x) => [x.item.title, x]));
    expect(by.a).toMatchObject({ from: 0, to: 2, row: 0, clipStart: true, clipEnd: false });
    expect(by.b).toMatchObject({ from: 1, to: 6, row: 1, clipStart: false, clipEnd: true });
    expect(by.c).toMatchObject({ from: 4, to: 5, row: 0 });
  });

  it('day items: timed first by time, spans excluded; allOfDay adds covering spans', () => {
    const s = it_({ start: '2026-12-01', end: '2026-12-04', title: 'span' });
    const x = it_({ date: '2026-12-03', title: 'b' });
    const y = it_({ date: '2026-12-03', time: '09:30', title: 'z' });
    expect(dayItems([s, x, y], '2026-12-03').map((i) => i.title)).toEqual(['z', 'b']);
    expect(allOfDay([s, x, y], '2026-12-03').map((i) => i.title)).toEqual(['span', 'z', 'b']);
    expect(isTimed(y)).toBe(true);
    expect(isTimed(x)).toBe(false);
  });

  it('timed blocks share overlaps side by side', () => {
    const a = it_({ date: 'd', time: '15:00' });
    const b = it_({ date: 'd', time: '15:15' });
    const c = it_({ date: 'd', time: '16:00' });
    const bl = timedBlocks([a, b, c]);
    expect(bl.map((x) => [x.col, x.cols])).toEqual([[0, 2], [1, 2], [0, 1]]);
    expect(bl[0].end - bl[0].start).toBe(30);
  });

  it('hour range widens to the items; full = 24 h', () => {
    expect(hourRange([])).toEqual([7, 22]);
    expect(hourRange([it_({ date: 'd', time: '06:10' }), it_({ date: 'd', time: '22:45' })])).toEqual([6, 24]);
    expect(hourRange([], true)).toEqual([0, 24]);
  });

  it('time helpers and ISO weeks', () => {
    expect(minutesOf('09:05')).toBe(545);
    expect(minutesOf('nope')).toBeNull();
    expect(hhmm(545)).toBe('09:05');
    expect(snap(547)).toBe(540);
    expect(snap(553)).toBe(555);
    expect(isoWeek('2026-12-03')).toBe(49);
    expect(isoWeek('2027-01-01')).toBe(53);
  });

  it('390 px list days: today and days with items', () => {
    expect(listDays([it_({ date: '2026-12-05' })], week, '2026-12-03')).toEqual(['2026-12-03', '2026-12-05']);
  });

  it('filter keeps daily notes and matches kind, tag, person', () => {
    const items = [it_({ kind: 'daily' }), it_({ kind: 'card', tags: ['x'] }), it_({ kind: 'task', assignees: ['ana'] })];
    expect(calendarFilter(items, { kinds: new Set(['card']), tag: 'x', person: '' }).map((i) => i.kind)).toEqual(['daily', 'card']);
    expect(calendarFilter(items, { kinds: new Set(['task', 'card']), tag: '', person: 'ana' }).map((i) => i.kind)).toEqual(['daily', 'task']);
  });

  it('quick add writes the canonical task line', () => {
    expect(quickTaskText(' Ligar  pro Zé ', '2026-12-04')).toBe('Ligar pro Zé 📅 2026-12-04');
    expect(quickTaskText('Dentista', '2026-12-04', '09:30')).toBe('Dentista 📅 2026-12-04 (@2026-12-04 09:30)');
  });
});
