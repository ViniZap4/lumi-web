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
