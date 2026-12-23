// @vitest-environment jsdom
//
// The press on a canvas captures the pointer, so browsers send the click and
// the double-click after it to the canvas itself, not to what is under it: a
// double-click on a block made a new block on top, and a click on a link in a
// block never reached the link.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import CanvasView from './canvas/CanvasView.svelte';
import { memoryLiveText } from '../lib/live-text.ts';

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  delete (document as unknown as { elementFromPoint?: unknown }).elementFromPoint;
});
async function open(): Promise<HTMLElement> {
  target = document.createElement('div');
  document.body.append(target);
  const doc = memoryLiveText(JSON.stringify({ nodes: [{ id: 'c', type: 'text', text: 'Um [link](https://example.com)', x: 0, y: 0, width: 200, height: 100 }], edges: [] }), true);
  cmp = mount(CanvasView, { target, props: { doc, mode: 'edit', onmode: () => {}, autofocus: false } });
  for (let i = 0; i < 4; i++) await tick();
  flushSync();
  return target.querySelector<HTMLElement>('[data-testid="canvas-view"]')!;
}

describe('a captured pointer on the canvas', () => {
  it('a double-click on a block edits it, also when the event names the canvas', async () => {
    const root = await open();
    const block = root.querySelector('[data-node-id="c"] .cv-body')!;
    (document as unknown as { elementFromPoint: unknown }).elementFromPoint = () => block;
    root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 5, clientY: 5 }));
    flushSync();
    expect(root.querySelector('.cv-text-edit')?.closest<HTMLElement>('[data-node-id]')?.dataset.nodeId).toBe('c');
    expect(root.querySelectorAll('.cv-node')).toHaveLength(1);
  });
  it('a press on a link lets the pointer go, so the click reaches the link', async () => {
    const root = await open();
    root.setPointerCapture = vi.fn();
    root.releasePointerCapture = vi.fn();
    root.querySelector('a[href]')!.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, button: 0 }), { pointerId: 7 }));
    expect(root.releasePointerCapture).toHaveBeenCalledWith(7);
  });
});
