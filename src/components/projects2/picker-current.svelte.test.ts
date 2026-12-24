// @vitest-environment jsdom
//
// A-106: the project view's list (status, type, parent, cycle, release)
// opens on the current value, and choosing what an issue has already
// changes no issue, so no request goes out.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import Picker from './Picker.svelte';
import { asNow, changedBy, commonPick } from '../../lib/pick-current.ts';
import type { Row } from '../../lib/projects2/types.ts';

let cmp: Record<string, unknown> | null = null;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
});
const ITEMS = ['backlog', 'doing', 'review'].map((id) => ({ id, label: id }));
async function open(props: Record<string, unknown>) {
  const onpick = vi.fn();
  cmp = mount(Picker, { target: document.body, props: { title: 'Status', items: ITEMS, onpick, onclose: vi.fn(), ...props } });
  await tick();
  flushSync();
  const input = document.querySelector<HTMLInputElement>('[data-testid=p2-picker] input')!;
  const key = (k: string) => (input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), flushSync());
  const type = (v: string) => ((input.value = v), input.dispatchEvent(new Event('input', { bubbles: true })), flushSync());
  return { onpick, key, type, at: () => document.querySelector('.pk-it.sel .pk-l')?.textContent ?? null };
}

describe('the list of a value', () => {
  it('opens on the current one, and comes back to it when the filter is cleared', async () => {
    const l = await open({ current: 'review' });
    expect(l.at()).toBe('review');
    l.type('back');
    expect(l.at()).toBe('backlog');
    l.type('');
    expect(l.at()).toBe('review');
  });
  it('with no value it chooses no row by itself', async () => {
    const l = await open({ current: null });
    expect(l.at()).toBe(null);
    l.key('Enter');
    expect(l.onpick).not.toHaveBeenCalled();
    l.key('j');
    l.key('Enter');
    expect(l.onpick).toHaveBeenCalledWith('backlog');
  });
  it('a list of things to add, with no idea of a current one, starts on its first row', async () => {
    expect((await open({})).at()).toBe('backlog');
  });
  it('prop-2: a space is no filter: it chooses no row', async () => {
    const l = await open({ current: null });
    l.type(' ');
    expect(l.at()).toBe(null);
    l.key('Enter');
    expect(l.onpick).not.toHaveBeenCalled();
  });
  it('prop-2: the chosen row stays the chosen one when others come above it', async () => {
    const props = $state({ title: 'Status', items: ITEMS, current: 'review', onpick: vi.fn(), onclose: vi.fn() });
    cmp = mount(Picker, { target: document.body, props });
    await tick();
    const input = document.querySelector<HTMLInputElement>('[data-testid=p2-picker] input')!;
    const press = (k: string) => (input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), flushSync());
    press('k');
    props.items = [{ id: 'new', label: 'new' }, ...ITEMS];
    flushSync();
    press('Enter');
    expect(props.onpick).toHaveBeenCalledWith('doing');
  });
  it('several values: on the first one that is ticked', async () => {
    expect((await open({ multi: true, checked: ['review', 'doing'] })).at()).toBe('doing');
  });
});

describe('what a choice changes', () => {
  const entry = (id: string, name: string) => ({ id, name });
  const find = (l: { id: string; name: string }[]) => (v: string) => l.find((x) => x.id === v || x.name === v) as never;
  const reg = { status: find([entry('review', 'Revisão'), entry('done', 'Pronto')]), type: find([entry('bug', 'Bug'), entry('epic', 'Épico')]) };
  const row = (o: Partial<Row>): Row => ({ path: 'I/a.md', key: 'A-1', title: 'a', type: 'bug', status: 'review', category: 'started', rank: 'K', projects: [], ...o });

  it('the value it has already: no issue, so no request goes out', () => {
    const r = [row({ parent: 'I/e.md', cycle: 'C/1.md' })];
    const all = [...r, row({ path: 'I/e.md', key: 'A-9', type: 'epic' })];
    for (const [f, id] of [['status', 'review'], ['type', 'bug'], ['parent', 'A-9'], ['cycle', 'C/1.md'], ['release', '']] as const) {
      expect(commonPick(r, f, reg, all), f).toBe(id);
      expect(changedBy(r, f, id, reg, all), f).toEqual([]);
    }
    expect(changedBy([row({ status: 'Revisão' })], 'status', 'review', reg, [])).toEqual([]);
  });
  it('prop-3: somebody gave it that value while the list was open: no request goes out', () => {
    const opened = [row({ status: 'review' })];
    const rows = [row({ status: 'done' })];
    expect(changedBy(asNow(opened, rows), 'status', 'done', reg, rows)).toEqual([]);
    expect(commonPick(asNow(opened, rows), 'status', reg, rows)).toBe('done');
    // And the other way: back to the value it had when the list opened is a change.
    expect(changedBy(asNow(opened, rows), 'status', 'review', reg, rows)).toEqual(rows);
    expect(asNow(opened, [])).toEqual([]); // taken away meanwhile
  });
  it('several issues: only those that differ change, and different values have no current one', () => {
    const [a, b] = [row({}), row({ path: 'I/b.md', key: 'A-2', status: 'done' })];
    expect(commonPick([a, b], 'status', reg, [])).toBe(null);
    expect(changedBy([a, b], 'status', 'done', reg, [])).toEqual([a]);
  });
});
