// @vitest-environment jsdom
//
// SPEC-PROPRIEDADES §7–§9: the typed property editor. Combobox: typing
// filters, Tab adds a chip and keeps the editor, Enter commits the chips,
// Backspace on an empty box removes the last chip, Esc cancels without a
// write. Date: the box reads typed dates (§8) and refuses the rest; ↓ moves
// into the grid where h/l/j/k move and Enter picks. Text / number.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import PropEditor from './PropEditor.svelte';
import type { PropDesc } from '../../lib/props/types.ts';

const EP = Element.prototype as any;
EP.scrollIntoView ??= () => {};

let cmp: Record<string, any> | null = null;
let anchor: HTMLElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 5));
  }
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  anchor?.remove();
  document.body.innerHTML = '';
});

async function open(desc: PropDesc, value: unknown, extra: Record<string, unknown> = {}) {
  anchor = document.createElement('button');
  document.body.appendChild(anchor);
  const oncommit = vi.fn();
  const oncancel = vi.fn();
  cmp = mount(PropEditor, { target: document.body, props: { desc, label: 'Campo', value, today: '2026-12-11', anchor, oncommit, oncancel, ...extra } });
  await settle();
  const box = document.querySelector<HTMLElement>('[data-testid=prop-editor]')!;
  const input = box.querySelector<HTMLInputElement>('input')!;
  return { box, input, oncommit, oncancel };
}
function key(el: HTMLElement, k: string, o: KeyboardEventInit = {}): void {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }));
  flushSync();
}
function type(input: HTMLInputElement, v: string): void {
  input.value = v;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

const TAGS = [{ id: 'web', label: 'web' }, { id: 'mac', label: 'mac' }, { id: 'sync', label: 'sync' }];

describe('PropEditor', () => {
  it('tags: Tab adds a chip, Enter commits the list, Backspace removes the last chip', async () => {
    const { input, oncommit } = await open({ type: 'tags', source: 'builtin' }, ['web'], { items: TAGS, allowNew: true });
    expect(document.querySelectorAll('[data-testid=prop-chip]').length).toBe(1);
    type(input, 'ma');
    key(input, 'Tab');
    expect(document.querySelectorAll('[data-testid=prop-chip]').length).toBe(2);
    key(input, 'Backspace');
    expect(document.querySelectorAll('[data-testid=prop-chip]').length).toBe(1);
    type(input, 'nova');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith(['web', 'nova']);
  });

  it('a select picks one value; Esc cancels without a commit', async () => {
    const { input, oncommit, oncancel } = await open({ type: 'select', source: 'schema', options: ['Acme', 'Globex'] }, 'Acme', { items: [{ id: 'Acme', label: 'Acme' }, { id: 'Globex', label: 'Globex' }] });
    key(input, 'Escape');
    expect(oncancel).toHaveBeenCalled();
    expect(oncommit).not.toHaveBeenCalled();
    type(input, 'glo');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith('Globex');
  });

  const TYPES = ['epic', 'story', 'bug'].map((id) => ({ id, label: id }));
  const type_ = { type: 'select', source: 'builtin', options: ['epic', 'story', 'bug'] } as PropDesc;
  const cursor = () => document.querySelector('.pe-opt.sel .pe-l')?.textContent ?? null;

  it('A-106: the list opens on the current value, and Enter there closes it without a write', async () => {
    const { input, oncommit, oncancel } = await open(type_, 'bug', { items: TYPES });
    expect(cursor()).toBe('bug');
    key(input, 'Enter');
    expect(oncommit).not.toHaveBeenCalled();
    expect(oncancel).toHaveBeenCalledTimes(1);
    key(input, 'ArrowUp');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith('story');
  });

  it('A-106: with no value no row is chosen by itself; an arrow or a filter chooses one', async () => {
    const { input, oncommit, oncancel } = await open(type_, null, { items: TYPES });
    expect(cursor()).toBe(null);
    key(input, 'Enter');
    key(input, 'Tab');
    expect(oncommit).not.toHaveBeenCalled();
    expect(oncancel).not.toHaveBeenCalled();
    type(input, 'st');
    expect(cursor()).toBe('story');
    type(input, '');
    await settle();
    expect(cursor()).toBe(null);
    key(input, 'ArrowDown');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith('epic');
  });

  it('A-106: "none" is the current row of an empty value that has one', async () => {
    const { input, oncommit, oncancel } = await open(type_, null, { items: [{ id: '', label: 'nenhum' }, ...TYPES] });
    expect(cursor()).toBe('nenhum');
    key(input, 'Enter');
    expect(oncommit).not.toHaveBeenCalled();
    expect(oncancel).toHaveBeenCalled();
  });

  it('A-106: a current value far down a long list is in it, and people who come late do not lose it', async () => {
    const { input, oncommit } = await open({ type: 'person', source: 'builtin' }, 'p70', { items: Array.from({ length: 90 }, (_, i) => ({ id: 'p' + i, label: 'p' + i })) });
    expect(cursor()).toBe('@p70');
    key(input, 'Enter');
    expect(oncommit).not.toHaveBeenCalled();
  });

  it('A-106: a pointer that lies still under the list chooses nothing', async () => {
    await open(type_, 'bug', { items: TYPES });
    const row = document.querySelector('.pe-opt')!;
    const at = (type: string, x: number) => (row.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { movementX: x, movementY: 0 })), flushSync());
    at('pointerenter', 0);
    at('pointermove', 0);
    expect(cursor()).toBe('bug');
    at('pointermove', 3);
    expect(cursor()).toBe('epic');
  });

  it('A-106: Enter, Enter writes no date and no list that nobody changed', async () => {
    let o = await open({ type: 'date', source: 'builtin' }, null);
    key(o.input, 'Enter');
    expect(o.oncommit).not.toHaveBeenCalled();
    unmount(cmp!);
    o = await open({ type: 'datetime', source: 'known' }, '2026-12-16T09:00:00-03:00');
    key(o.input, 'Enter');
    expect(o.oncommit).not.toHaveBeenCalled();
    expect(o.oncancel).toHaveBeenCalled();
    unmount(cmp!);
    o = await open({ type: 'tags', source: 'builtin' }, ['web'], { items: TAGS, allowNew: true });
    key(o.input, 'Enter');
    expect(o.oncommit).not.toHaveBeenCalled();
    expect(o.oncancel).toHaveBeenCalled();
  });

  /** The editor over props that others change while it is open. */
  async function live(desc: PropDesc, value: unknown, items: { id: string; label: string }[] = []) {
    const oncommit = vi.fn();
    const oncancel = vi.fn();
    const props = $state({ desc, label: 'Campo', value, today: '2026-12-11', anchor: null, items, allowNew: true, oncommit, oncancel });
    cmp = mount(PropEditor, { target: document.body, props });
    await settle();
    return { props, oncommit, oncancel, input: document.querySelector<HTMLInputElement>('[data-testid=prop-editor] input')! };
  }

  it('prop-3: a single choice over a list: Enter without a choice keeps the whole list', async () => {
    const { input, oncommit, oncancel } = await open(type_, ['story', 'bug'], { items: TYPES });
    expect(cursor()).toBe('story');
    key(input, 'Enter');
    expect(oncommit).not.toHaveBeenCalled();
    expect(oncancel).toHaveBeenCalled();
    key(input, 'ArrowUp');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith('epic');
  });

  it('prop-2: a space is no filter: it chooses no row', async () => {
    const { input, oncommit } = await open(type_, null, { items: TYPES });
    type(input, ' ');
    expect(cursor()).toBe(null);
    key(input, 'Enter');
    expect(oncommit).not.toHaveBeenCalled();
    unmount(cmp!);
    const o = await open(type_, 'bug', { items: TYPES });
    type(o.input, ' ');
    expect(cursor()).toBe('bug');
  });

  it('prop-2: the chosen row stays the chosen one when others come above it', async () => {
    const o = await live(type_, 'bug', TYPES);
    key(o.input, 'ArrowUp');
    expect(cursor()).toBe('story');
    o.props.items = [{ id: 'new', label: 'new' }, ...TYPES];
    await settle();
    expect(cursor()).toBe('story');
    o.props.items = TYPES.filter((x) => x.id !== 'story');
    await settle();
    expect(cursor()).toBe(null);
    key(o.input, 'Enter');
    expect(o.oncommit).not.toHaveBeenCalled();
  });

  it("prop-2: Enter without a change never writes the old list or text over somebody else's", async () => {
    let o = await live({ type: 'tags', source: 'builtin' }, ['web'], TAGS);
    o.props.value = ['web', 'mac'];
    await settle();
    key(o.input, 'Enter');
    expect(o.oncommit).not.toHaveBeenCalled();
    expect(o.oncancel).toHaveBeenCalled();
    unmount(cmp!);
    o = await live({ type: 'text', source: 'default' }, 'antes');
    o.props.value = 'depois';
    await settle();
    key(o.input, 'Enter');
    expect(o.oncommit).not.toHaveBeenCalled();
  });

  it("prop-2: a change of the list goes on top of somebody else's", async () => {
    const o = await live({ type: 'tags', source: 'builtin' }, ['web', 'sync'], TAGS);
    key(o.input, 'Backspace');
    type(o.input, 'nova');
    o.props.value = ['web', 'sync', 'mac'];
    await settle();
    key(o.input, 'Enter');
    expect(o.oncommit).toHaveBeenCalledWith(['web', 'mac', 'nova']);
  });

  it('keys never reach the panel behind the popover', async () => {
    const outer = vi.fn();
    document.addEventListener('keydown', outer);
    const { input } = await open({ type: 'text', source: 'default' }, 'x');
    key(input, 'j');
    document.removeEventListener('keydown', outer);
    expect(outer).not.toHaveBeenCalled();
  });

  it('number: refuses what is not a number, reads a comma as a point', async () => {
    const { input, oncommit } = await open({ type: 'number', source: 'inferred' }, 3);
    type(input, 'dez');
    key(input, 'Enter');
    expect(oncommit).not.toHaveBeenCalled();
    expect(document.querySelector('[role=alert]')?.textContent).toBeTruthy();
    type(input, '12,5');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith(12.5);
  });

  it('date: typed words (§8), a refusal, and the grid with hjkl', async () => {
    const { input, oncommit } = await open({ type: 'date', source: 'builtin' }, '2026-12-16');
    type(input, 'seg');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenLastCalledWith('2026-12-14');
    type(input, 'amanhã 14:30');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledTimes(1);
    type(input, '');
    key(input, 'ArrowDown');
    await settle();
    const grid = document.querySelector<HTMLElement>('[data-testid=prop-date-grid]')!;
    key(grid, 'l');
    key(grid, 'j');
    key(grid, 'Enter');
    expect(oncommit).toHaveBeenLastCalledWith('2026-12-24');
  });

  it('datetime: a date word with a time', async () => {
    const { input, oncommit } = await open({ type: 'datetime', source: 'known' }, null);
    type(input, 'sex às 9:00');
    key(input, 'Enter');
    expect(oncommit).toHaveBeenCalledWith('2026-12-18T09:00');
  });
});
