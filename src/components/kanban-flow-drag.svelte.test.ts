// @vitest-environment jsdom
//
// Dragging on a flow board (SPEC-QUADRO-VIVO §2.2): the columns stay where they
// stand while a card is in the hand, also those one over the other, so that it
// lands in the column under it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import KanbanBoard from './kanban/KanbanBoard.svelte';
import { memoryLiveText } from '../lib/live-text.ts';

// The order in the text is not the order of the flow.
const BOARD = '## Fazer\n\n- [ ] alpha\n- [ ] beta\n\n## Revisão\n\n- [ ] gamma\n\n## Reprovado\n\n- [ ] delta\n\n## Fazendo\n\n- [ ] omega\n';
const FLOW = { steps: [['Fazer'], ['Fazendo'], ['Revisão', 'Reprovado']], policy: 'free' };
(globalThis as any).CSS ??= { escape: (s: string) => s.replace(/[^\w-]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `) };
const EP = Element.prototype as any;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null, currentTime: 0, effect: null });

let cmp: Record<string, any>;
let target: HTMLElement;
const settle = async (ms = 60) => {
  await tick();
  await new Promise((r) => setTimeout(r, ms));
  flushSync();
};
const lane = (title: string) => [...target.querySelectorAll<HTMLElement>('[data-lane-index]')].find((l) => l.textContent?.includes(title))!;
const places = () => Object.fromEntries(['Fazer', 'Fazendo', 'Revisão', 'Reprovado'].map((t) => [t, lane(t).getAttribute('style') ?? '']));
const card = (text: string) => [...target.querySelectorAll<HTMLElement>('.kb-card')].find((c) => c.textContent?.includes(text) && !c.closest('.kb-ghost'))!;
const pointer = (el: EventTarget, type: string, x: number, y: number) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y });
  Object.defineProperties(e, { pointerId: { value: 1 }, pointerType: { value: 'mouse' } });
  el.dispatchEvent(e);
  flushSync();
};

/** jsdom has no layout. Columns are 200 px, cells 200 px, cards 40 px; a lane
 *  with no place in the grid stands in one row, in the order of the page. */
function box(el: Element): [number, number, number, number] {
  const l = el.closest<HTMLElement>('.kb-lane');
  if (!l) return [0, 0, 1000, 800];
  const m = /grid-column: (\d+); grid-row: (\d+)/.exec(l.getAttribute('style') ?? '');
  const i = [...l.parentElement!.querySelectorAll('.kb-lane')].indexOf(l);
  const [x, y] = m ? [(Number(m[1]) - 1) * 200, (Number(m[2]) - 1) * 200] : [i * 200, 0];
  const c = el.closest('[data-card-key]');
  return c ? [x, y + [...c.parentElement!.children].indexOf(c) * 40, 200, 40] : [x, y, 200, 200];
}
async function open(flow: unknown) {
  const doc = memoryLiveText(BOARD);
  target = document.createElement('div');
  document.body.appendChild(target);
  cmp = mount(KanbanBoard, { target, props: { doc, flow } as never });
  await vi.waitFor(() => {
    flushSync();
    expect(card('alpha')).toBeTruthy();
    if (flow) expect(places().Reprovado).toContain('grid-row: 2');
  }, 4000);
  await settle();
  return doc;
}
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(...box(this));
  });
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) { return box(this)[0]; });
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return box(this)[1]; });
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) { return box(this)[2]; });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return box(this)[3]; });
});
afterEach(() => {
  unmount(cmp);
  target.remove();
  vi.restoreAllMocks();
});
async function lift(el: Element) {
  const [x, y] = box(el);
  pointer(el, 'pointerdown', x + 5, y + 10);
  pointer(window, 'pointermove', x + 5, y + 20);
  await settle();
  expect(target.querySelector('.kb')!.classList.contains('dragging')).toBe(true);
}
async function dropOn(x: number, y: number) {
  pointer(window, 'pointermove', x, y);
  await settle();
  pointer(window, 'pointerup', x, y);
  await settle(300);
}
const under = (text: string, head: string) => text.split(/^## /m).find((s) => s.startsWith(head))!;
const order = (text: string) => [...text.matchAll(/^## (.*)$/gm)].map((m) => m[1]);

describe('a drag on a flow board', () => {
  it('TestFlowDrag_ColumnsKeepTheirPlace: a card in the hand moves no column, and lands where it is let go', async () => {
    const doc = await open(FLOW);
    const before = places();
    await lift(card('alpha'));
    expect(places()).toEqual(before);
    pointer(window, 'pointermove', 300, 30);
    await settle();
    expect(places()).toEqual(before);
    expect(target.querySelector('.drop-target')).toBe(lane('Fazendo'));
    await dropOn(300, 30);
    expect(under(doc.read(), 'Fazendo')).toContain('- [ ] alpha');
    expect(order(doc.read())).toEqual(['Fazer', 'Revisão', 'Reprovado', 'Fazendo']);
  });

  it('TestFlowDrag_StackedColumns: of two over each other, the one under the pointer', async () => {
    const doc = await open(FLOW);
    await lift(card('alpha'));
    await dropOn(500, 350);
    expect(under(doc.read(), 'Reprovado')).toContain('- [ ] alpha');
    await lift(card('beta'));
    await dropOn(500, 30);
    expect(under(doc.read(), 'Revisão')).toContain('- [ ] beta');
  });

  it.each([['flow', FLOW], ['ordinary', undefined]])('a whole column is still dragged on a board: %s', async (_, flow) => {
    const doc = await open(flow);
    // While it moves, the columns stand in one row, in the order of the text.
    await lift(lane('Fazer').querySelector('.kb-lane-head')!);
    expect(lane('Fazendo').getAttribute('style') ?? '').not.toContain('grid');
    await dropOn(900, 30);
    expect(order(doc.read())).toEqual(['Revisão', 'Reprovado', 'Fazendo', 'Fazer']);
    expect(under(doc.read(), 'Fazer')).toContain('- [ ] alpha\n- [ ] beta');
  });
});
