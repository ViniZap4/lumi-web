// @vitest-environment jsdom
//
// A plain note's properties (SPEC-QUADRO-VIVO §11.1, SPEC-PROPRIEDADES §7,
// §9): the quiet line from the frontmatter; `Space v p` opens the grid in
// its place (the device's `note` context); `d d` is ONE note.meta.set.

import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const sent: unknown[] = [];
vi.mock('../../lib/api.ts', () => ({
  ops: vi.fn(async (_v: string, calls: unknown[]) => {
    sent.push(...calls);
    return { changeset_id: 'cs1', results: [{ ok: true, result: {} }] };
  }),
}));
vi.mock('../../lib/props/sources.ts', () => ({ propSchema: async () => ({}), bookMembers: async () => [] }));
vi.mock('../../lib/headless-undo.ts', () => ({ offerUndo: () => {} }));

import NoteMetaProps from './NoteMetaProps.svelte';
import { propsCommand } from '../../lib/conv-event.ts';
import { noteProps } from '../../lib/props/placement.svelte.ts';

const EP = Element.prototype as any;
(HTMLCanvasElement.prototype as any).getContext = () => null;
(globalThis as any).CSS ??= { escape: (x: string) => x };
EP.animate = () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null });
let cmp: Record<string, any> | null = null;
let leaf: HTMLElement;
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  leaf?.remove();
  noteProps.setOpen('note', false);
});

describe('a plain note with frontmatter', () => {
  it('shows the line; Space v p opens the grid; d d unsets the key', async () => {
    noteProps.setOpen('note', false);
    leaf = document.createElement('div');
    leaf.dataset.leaf = 'l1';
    leaf.className = 'active';
    document.body.appendChild(leaf);
    let changed = 0;
    cmp = mount(NoteMetaProps, { target: leaf, props: { vaultID: 'v1', noteID: 'n1', frontmatter: { id: 'n1', title: 'X', tags: ['ideia'], fonte: 'livro' }, readOnly: false, onchanged: () => changed++ } });
    flushSync();
    expect(leaf.textContent).toContain('#ideia');
    expect(propsCommand()).toBe(true);
    flushSync();
    await tick();
    const rows = [...leaf.querySelectorAll('[data-testid="note-prop"]')].map((r) => r.getAttribute('data-prow-id'));
    expect(rows).toEqual(['tags', 'fonte']); // id / title are not properties
    const grid = leaf.querySelector<HTMLElement>('[data-testid="prop-grid"]')!;
    const key = (k: string) => grid.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    key('j');
    key('d');
    key('d');
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([{ op: 'note.meta.set', note: 'n1', args: { unset: ['fonte'] } }]);
    expect(changed).toBe(1);
    key('Escape');
    flushSync();
    expect(noteProps.isOpen('note')).toBe(false);
  });

  it('A-106: Enter, Enter on a property sends no request', async () => {
    sent.length = 0;
    noteProps.setOpen('note', false);
    leaf = document.createElement('div');
    leaf.dataset.leaf = 'l1';
    leaf.className = 'active';
    document.body.appendChild(leaf);
    cmp = mount(NoteMetaProps, { target: leaf, props: { vaultID: 'v1', noteID: 'n1', frontmatter: { id: 'n1', title: 'X', tags: ['ideia'], fonte: 'livro', due: '2026-12-16' }, readOnly: false, onchanged: () => {} } });
    flushSync();
    propsCommand();
    flushSync();
    await tick();
    const grid = leaf.querySelector<HTMLElement>('[data-testid="prop-grid"]')!;
    const enter = (el: Element) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const n = leaf.querySelectorAll('[data-testid="note-prop"]').length;
    expect(n).toBe(3);
    for (let i = 0; i < n; i++) {
      enter(grid);
      const box = await vi.waitFor(() => {
        const el = document.querySelector<HTMLInputElement>('[data-testid=prop-editor] input');
        expect(el).toBeTruthy();
        return el!;
      });
      enter(box);
      await new Promise((r) => setTimeout(r, 0));
      flushSync();
      expect(document.querySelector('[data-testid=prop-editor]')).toBe(null);
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true, cancelable: true }));
      flushSync();
    }
    expect(sent).toEqual([]);
  });

  it('A-106: a new property opens empty, and Enter there does not write its name as its value', async () => {
    sent.length = 0;
    leaf = document.createElement('div');
    leaf.dataset.leaf = 'l1';
    leaf.className = 'active';
    document.body.appendChild(leaf);
    cmp = mount(NoteMetaProps, { target: leaf, props: { vaultID: 'v1', noteID: 'n1', frontmatter: { id: 'n1', title: 'X', fonte: 'livro' }, readOnly: false, onchanged: () => {} } });
    flushSync();
    propsCommand();
    flushSync();
    await tick();
    const press = (el: Element, k: string) => (el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), flushSync());
    const field = () => document.querySelector<HTMLInputElement>('[data-testid=prop-editor] input');
    press(leaf.querySelector('[data-testid="prop-grid"]')!, 'a');
    await vi.waitFor(() => expect(field()).toBeTruthy());
    const box = field()!;
    box.value = 'cor';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    press(box, 'Enter');
    await tick();
    flushSync();
    expect(field()!.value).toBe('');
    press(field()!, 'Enter');
    await new Promise((r) => setTimeout(r, 0));
    expect(sent).toEqual([]);
  });

  it('a second click on the same value opens its editor afresh, with the keyboard', async () => {
    leaf = document.createElement('div');
    leaf.dataset.leaf = 'l1';
    leaf.className = 'active';
    document.body.appendChild(leaf);
    cmp = mount(NoteMetaProps, { target: leaf, props: { vaultID: 'v1', noteID: 'n1', frontmatter: { id: 'n1', title: 'X', fonte: 'livro' }, readOnly: false, onchanged: () => {} } });
    flushSync();
    propsCommand();
    flushSync();
    await tick();
    const value = leaf.querySelector<HTMLElement>('[data-prow-id="fonte"] .pv')!;
    const editors = () => document.querySelectorAll('[data-testid=prop-editor]');
    value.click();
    await vi.waitFor(() => expect(editors()).toHaveLength(1));
    const first = editors()[0];
    value.focus(); // the browser, on the press
    value.click();
    await vi.waitFor(() => expect(editors()[0]).not.toBe(first));
    await vi.waitFor(() => expect(editors()[0]!.contains(document.activeElement)).toBe(true));
    expect(editors()).toHaveLength(1);
  });
});
