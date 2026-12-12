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
});
