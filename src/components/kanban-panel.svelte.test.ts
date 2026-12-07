// @vitest-environment jsdom
//
// SPEC-NAVEGACAO §4: a Kanban card in the floating side panel. The board
// is the panel's source (focus makes it so), the panel follows the
// cursor, and edits go through the board's card ops on its own text.

import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';
import KanbanBoard from './kanban/KanbanBoard.svelte';
import { memoryLiveText } from '../lib/live-text.ts';
import { panel } from '../lib/panel.svelte.ts';

const BOARD = '## Todo\n\n- [ ] alpha\n- [ ] beta\n\n## Done\n\n- [x] gamma\n\n%% kanban:settings\n```\n{"kanban-plugin":"board"}\n```\n%%';

const EP = Element.prototype as any;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0, effect: null });

let cmp: Record<string, any> | null = null;
let target: HTMLElement;
async function settle(): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
afterEach(() => {
  if (cmp) unmount(cmp);
  cmp = null;
  target?.remove();
  panel.item = null;
  panel.source = null;
});

async function mountBoard() {
  target = document.createElement('div');
  document.body.appendChild(target);
  const doc = memoryLiveText(BOARD);
  cmp = mount(KanbanBoard, { target, props: { doc } });
  await settle();
  const root = target.querySelector<HTMLElement>('[data-testid="kanban-board"]')!;
  root.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  return { doc, root };
}
const key = (el: Element, k: string) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flushSync();
};

describe('card in the side panel', () => {
  it('toggle shows the card under the cursor and follows it', async () => {
    const { root } = await mountBoard();
    panel.toggle();
    expect(panel.item?.title).toBe('alpha');
    expect(panel.item?.card?.props()?.lane).toBe('Todo');
    key(root, 'j');
    await settle();
    expect(panel.item?.title).toBe('beta');
  });

  it('edits through the board: one card op on its text', async () => {
    const { doc } = await mountBoard();
    panel.toggle();
    const p = panel.item!.card!.props()!;
    (p.onedit as (t: string) => void)('alpha renamed');
    await settle();
    expect(doc.read()).toContain('- [ ] alpha renamed\n- [ ] beta');
    expect(panel.item?.card?.props()?.text).toContain('alpha renamed');
  });

  it('closes when its card is gone and when the board leaves', async () => {
    const { doc } = await mountBoard();
    panel.toggle();
    (panel.item!.card!.props()!.ondelete as () => void)();
    await settle();
    expect(doc.read()).not.toContain('alpha');
    expect(panel.item).toBeNull();
    panel.toggle();
    expect(panel.item?.title).toBe('beta');
    unmount(cmp!);
    cmp = null;
    expect(panel.item).toBeNull();
  });
});
