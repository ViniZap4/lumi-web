// @vitest-environment jsdom
//
// `u` on the canvas after somebody else's edit (B-100): the canvas stays
// valid and editable, and a step that cannot be taken says why.
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import * as Y from 'yjs';
import CanvasView from './canvas/CanvasView.svelte';
import { yLiveText } from '../lib/live-text-y.ts';
import { patchNodes } from '../lib/canvas/canvas.ts';
import { planCanvasCommit } from '../lib/canvas/canvas-commit.ts';

const node = (id: string, x: number): object => ({ id, type: 'text', text: id, x, y: 0, width: 200, height: 100 });
const FILE = { nodes: [node('a', 0), node('b', 400)], edges: [] };

let cmp: Record<string, unknown> | null = null;
let target: HTMLElement;
afterEach(() => {
  if (cmp) void unmount(cmp);
  cmp = null;
  target.remove();
});
async function open(src: string) {
  target = document.createElement('div');
  document.body.append(target);
  const [mine, theirs] = [new Y.Doc(), new Y.Doc()];
  mine.getText('content').insert(0, src);
  Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
  let writes = 0;
  mine.on('update', (_u: unknown, origin: unknown) => { if (origin !== 'ws') writes++; });
  const ytext = mine.getText('content');
  const um = new Y.UndoManager(ytext, { trackedOrigins: new Set() });
  cmp = mount(CanvasView, { target, props: { doc: yLiveText(ytext, { undoManager: um }), mode: 'edit', onmode: () => {}, autofocus: false } });
  const settle = async (): Promise<void> => { for (let i = 0; i < 4; i++) await tick(); flushSync(); };
  await settle();
  const root = target.querySelector<HTMLElement>('[data-testid="canvas-view"]')!;
  return {
    writes: () => writes,
    text: () => ytext.toString(),
    at: () => (JSON.parse(ytext.toString()).nodes as { x: number; y: number }[]).map((n) => `${n.x},${n.y}`).join(' '),
    /** This person's own write, made outside the view. */
    own: (t: string) => { yLiveText(ytext, { undoManager: um }).apply([{ from: 0, to: ytext.length, insert: t }]); flushSync(); },
    async other(patch: Record<string, Record<string, unknown>>) {
      Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine));
      const t = theirs.getText('content');
      const lt = yLiveText(t);
      lt.applySeq(planCanvasCommit(lt.read(), patchNodes(patch)).steps);
      Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs), 'ws');
      await settle();
    },
    async press(...keys: string[]) {
      for (const k of keys) root.dispatchEvent(new KeyboardEvent('keydown', { key: k.replace('Shift+', ''), shiftKey: k.startsWith('Shift+'), bubbles: true, cancelable: true }));
      await settle();
    },
  };
}

describe('u on the canvas after somebody else edited', () => {
  it('a file on one line: opening writes nothing, u takes back the own move only', async () => {
    const src = JSON.stringify(FILE);
    const c = await open(src);
    expect([c.writes(), c.text()]).toEqual([0, src]);
    await c.press('Tab', 'Shift+ArrowRight');
    const moved = c.at();
    expect(moved).not.toBe('0,0 400,0');
    expect(c.text()).not.toContain('\n');
    await c.other({ b: { y: 60 } });
    await c.press('u');
    expect(c.at()).toBe('0,0 400,60');
    expect(target.textContent).not.toContain('JSON inválido');
    await c.press('Tab', 'Shift+ArrowRight');
    expect(c.at()).not.toBe('0,0 400,60');
  });
  it('a step that would break the file is not taken, and it says so', async () => {
    const c = await open(JSON.stringify(FILE));
    c.own(JSON.stringify(FILE, null, 2).replace('"x": 0', '"x": 20'));
    await c.other({ b: { y: 60 } });
    const was = c.text();
    await c.press('u');
    expect(c.text()).toBe(was);
    expect(target.textContent).toContain('este passo o deixaria inválido');
    expect(target.textContent).not.toContain('JSON inválido');
  });
});
