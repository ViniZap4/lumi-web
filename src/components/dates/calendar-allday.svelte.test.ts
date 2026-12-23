// @vitest-environment jsdom
//
// The "dia todo" strip of the week never covers the hours: five rows, then "+n".

import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import CalendarView from './CalendarView.svelte';
import type { AgendaItem } from '../../lib/dates/agenda.svelte.ts';

// jsdom has no CSS.escape; the keys here need none but the separator's.
vi.stubGlobal('CSS', { escape: (s: string) => s.replace(/\u0001/g, '\\1 ') });

// jsdom has no layout: a width of 0 would show the phone's list.
Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1000 });

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
});
const task = (n: number, date: string) => ({ kind: 'task', note: 'n', order: n, title: `t${n}`, date, line: n, done: false }) as unknown as AgendaItem;
const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await tick();
    flushSync();
  }
};
async function week(items: AgendaItem[], onmode: (m: string) => void = () => {}): Promise<void> {
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(CalendarView, { target, props: { items, mode: 'week', anchor: '2026-12-21', today: '2026-12-21', onanchor() {}, onmode } as never });
  await settle();
}
const shown = () => target.querySelectorAll('.hg-allday-cell .ev').length;
const more = () => target.querySelector<HTMLElement>('[data-testid="calendar-allday-more"]');

it('five rows with nothing hidden; one more leaves four and "+2"', async () => {
  await week([1, 2, 3, 4, 5].map((n) => task(n, '2026-12-21')));
  expect([shown(), more()]).toEqual([5, null]);
  void unmount(cmp!);
  target.remove();
  await week([1, 2, 3, 4, 5, 6].map((n) => task(n, '2026-12-21')));
  expect([shown(), more()!.textContent]).toEqual([4, '+2']);
  more()!.click();
  await settle();
  expect([shown(), more()]).toEqual([6, null]);
  target.querySelector<HTMLElement>('.less')!.click();
  await settle();
  expect(shown()).toBe(4);
});

it('Tab to an item the strip hides opens it', async () => {
  await week([1, 2, 3, 4, 5, 6].map((n) => task(n, '2026-12-21')));
  const view = target.querySelector<HTMLElement>('[data-testid="calendar-view"]')!;
  for (let i = 0; i < 6; i++) {
    view.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    await settle();
  }
  expect(shown()).toBe(6);
  expect(target.querySelector('.ev.sel')?.textContent).toContain('t6');
});

const bar = (n: number, date: string, end: string) => ({ ...task(n, date), end }) as AgendaItem;
const press = async (el: HTMLElement, key: string) => {
  el.focus();
  // What a browser does with Enter on a button, unless a handler took it.
  if (el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))) el.click();
  await settle();
};

it('a hidden bar always has a "+n": five bars on Monday, a task on Wednesday', async () => {
  await week([...[1, 2, 3, 4, 5].map((n) => bar(n, '2026-12-21', '2026-12-22')), task(6, '2026-12-23')]);
  const cell = (d: string) => target.querySelector<HTMLElement>(`.hg-allday-cell[data-day="${d}"]`)!;
  expect(target.querySelectorAll('[data-testid="calendar-span"]')).toHaveLength(4);
  expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'].map((d) => cell(d).querySelector('.more')?.textContent ?? null)).toEqual(['+1', '+1', null, null]);
  expect(cell('2026-12-23').textContent).toContain('t6');
});

it('Enter on "+n" and on "−" presses them, and the keys stay with the calendar', async () => {
  const onmode = vi.fn();
  await week([1, 2, 3, 4, 5, 6].map((n) => task(n, '2026-12-21')), onmode);
  const view = target.querySelector<HTMLElement>('[data-testid="calendar-view"]')!;
  await press(more()!, 'Enter');
  expect(shown()).toBe(6);
  expect(document.activeElement).toBe(view);
  await press(target.querySelector<HTMLElement>('.less')!, 'Enter');
  expect(shown()).toBe(4);
  expect(document.activeElement).toBe(view);
  expect(onmode).not.toHaveBeenCalled();
});
