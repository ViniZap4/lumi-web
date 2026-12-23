// @vitest-environment jsdom
//
// "Organizar por data" (B-56): it used to put every block of the canvas into
// one column, for everybody, without a way back on screen.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import * as Y from 'yjs';
import CanvasView from './canvas/CanvasView.svelte';
import { yLiveText } from '../lib/live-text-y.ts';
import { toasts } from '../lib/toasts.svelte.ts';

type N = { id: string; x: number; y: number };
const text = (id: string, t: string, x: number, y: number): object => ({ id, type: 'text', text: t, x, y, width: 200, height: 100 });
const DATED = [text('a', 'Um 📅 2026-12-10', 900, 700), text('b', 'Dois 📅 2026-12-02', 100, 750), text('c', 'Sem data', 1200, 800), text('d', 'Também sem', -300, 20)];

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
  toasts.list = [];
});
async function open(nodes: object[]) {
  target = document.createElement('div');
  document.body.append(target);
  const ydoc = new Y.Doc();
  const ytext = ydoc.getText('content');
  ytext.insert(0, JSON.stringify({ nodes, edges: [] }, null, 2));
  let updates = 0;
  ydoc.on('update', () => updates++);
  cmp = mount(CanvasView, { target, props: { doc: yLiveText(ytext, { undoManager: new Y.UndoManager(ytext) }), mode: 'edit', onmode: () => {}, autofocus: false } });
  for (let i = 0; i < 4; i++) await tick();
  flushSync();
  const at = (): Record<string, string> => Object.fromEntries((JSON.parse(ytext.toString()).nodes as N[]).map((n) => [n.id, `${n.x},${n.y}`]));
  const root = target.querySelector<HTMLElement>('[data-testid="canvas-view"]')!;
  return {
    at,
    updates: () => updates,
    press: () => { root.querySelector<HTMLElement>('[data-testid="canvas-arrange"]')!.click(); flushSync(); },
    /** Somebody else moves a block. */
    other: (id: string, x: number) => {
      const t = ytext.toString();
      const i = t.indexOf('"x": ', t.indexOf(`"id": "${id}"`)) + 5;
      ydoc.transact(() => { ytext.delete(i, t.indexOf(',', i) - i); ytext.insert(i, String(x)); }, 'ws');
      flushSync();
    },
    key: (k: string) => { root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); flushSync(); },
    undo: () => { toasts.list.at(-1)!.action!.run(); flushSync(); },
  };
}
const said = (): string[] => toasts.list.map((t) => t.text);

describe('Organizar por data', () => {
  it('no block with a date: nothing moves, nothing is written, and it says why', async () => {
    const c = await open(DATED.slice(2));
    const was = c.at();
    c.press();
    expect([c.at(), c.updates(), said()]).toEqual([was, 0, ['Nenhum nó com data.']]);
  });
  it('one block with a date: the same', async () => {
    const c = await open(DATED.slice(1));
    c.press();
    expect([c.updates(), said()]).toEqual([0, ['Só um nó com data.']]);
  });
  it('blocks without a date never move', async () => {
    const c = await open(DATED);
    c.press();
    const now = c.at();
    expect([now.c, now.d]).toEqual(['1200,800', '-300,20']);
    expect(Number(now.b!.split(',')[0])).toBeLessThan(Number(now.a!.split(',')[0]));
    expect(said()).toEqual(['2 nós organizados por data']);
    expect(c.updates()).toBe(1);
  });
  it('a block in a group never leaves it', async () => {
    const group = { id: 'g', type: 'group', label: 'G', x: 800, y: 600, width: 400, height: 400 };
    const c = await open([group, ...DATED, text('e', 'Três 📅 2026-12-20', 0, 0)]);
    c.press();
    expect([c.at().a, c.at().g]).toEqual(['900,700', '800,600']);
    const only = await (async () => { void unmount(cmp!); target.remove(); toasts.list = []; return open([group, ...DATED]); })();
    only.press();
    expect([only.updates(), said()]).toEqual([0, ['Nós com data dentro de grupos ficam onde estão.']]);
  });
  it('Desfazer puts back what it moved, and not what somebody moved since', async () => {
    const c = await open(DATED);
    const was = c.at();
    c.press();
    c.other('b', 5000);
    c.other('c', 7000);
    c.undo();
    expect(c.at()).toEqual({ ...was, b: `5000,${c.at().b!.split(',')[1]}`, c: '7000,800' });
    expect(said().at(-1)).toBe('1 nó ficou onde está: mudou depois.');
  });
  it('Desfazer alone gives the exact canvas back', async () => {
    const c = await open(DATED);
    const was = c.at();
    c.press();
    expect(c.at()).not.toEqual(was);
    c.undo();
    expect(c.at()).toEqual(was);
  });
  it('one step for u', async () => {
    const c = await open(DATED);
    const was = c.at();
    c.press();
    c.key('u');
    expect(c.at()).toEqual(was);
  });
  it('a closed canvas takes its toast with it', async () => {
    const c = await open(DATED);
    c.press();
    void unmount(cmp!);
    cmp = null;
    await tick();
    expect(said()).toEqual([]);
  });
});
