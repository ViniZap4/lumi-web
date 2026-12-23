// @vitest-environment jsdom
//
// Two people on one canvas, each with their own document, awareness and
// view: what one does is drawn at the other, and nothing of it is written.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import * as Y from 'yjs';
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from 'y-protocols/awareness';
import CanvasView from './canvas/CanvasView.svelte';
import './canvas/canvas-presence.ts';
import { yLiveText } from '../lib/live-text-y.ts';
import { Ghost, PeerLayer } from '../lib/canvas/peer-layer.ts';
import type { LiveAwareness } from '../lib/live-presence.ts';
import { setMotionLevel } from '../lib/motion.ts';

const TEXT = JSON.stringify({ nodes: [
  { id: 'a', type: 'text', text: 'Alfa', x: 0, y: 0, width: 200, height: 100 },
  { id: 'b', type: 'text', text: 'Beta', x: 400, y: 0, width: 200, height: 100 },
], edges: [] }, null, 2);

interface Person { aw: Awareness; doc: Y.Doc; root: HTMLElement; updates: () => number; close: () => void }
let open: (() => void)[] = [];
/** Holds document updates back, as a slow network would. */
let held: (() => void)[] | null = null;
const room = new Set<{ aw: Awareness; doc: Y.Doc }>();

function socket(user: Record<string, unknown> | null): { aw: Awareness; doc: Y.Doc } {
  const doc = new Y.Doc();
  for (const p of room) Y.applyUpdate(doc, Y.encodeStateAsUpdate(p.doc), 'ws');
  if (!room.size) doc.getText('content').insert(0, TEXT);
  const aw = new Awareness(doc);
  aw.setLocalState(user ? { user } : null);
  const me = { aw, doc };
  for (const p of room) if (p.aw.getLocalState()) applyAwarenessUpdate(aw, encodeAwarenessUpdate(p.aw, [p.aw.clientID]), 'ws');
  room.add(me);
  const others = (): { aw: Awareness; doc: Y.Doc }[] => [...room].filter((p) => p !== me);
  aw.on('update', (_: unknown, origin: unknown) => {
    if (origin === 'ws') return;
    const u = encodeAwarenessUpdate(aw, [aw.clientID]);
    for (const p of others()) applyAwarenessUpdate(p.aw, u, 'ws');
  });
  doc.on('update', (u: Uint8Array, origin: unknown) => {
    if (origin === 'ws') return;
    const send = (): void => others().forEach((p) => Y.applyUpdate(p.doc, u, 'ws'));
    if (held) held.push(send);
    else send();
  });
  if (user) for (const p of others()) applyAwarenessUpdate(p.aw, encodeAwarenessUpdate(aw, [aw.clientID]), 'ws');
  open.push(() => { room.delete(me); aw.destroy(); doc.destroy(); });
  return me;
}

function view(s: { aw: Awareness; doc: Y.Doc }, mode: 'edit' | 'read' = 'edit', editable = true): Person {
  const target = document.createElement('div');
  document.body.append(target);
  const ytext = s.doc.getText('content');
  let n = 0;
  s.doc.on('update', () => n++);
  const cmp = mount(CanvasView, { target, props: { doc: yLiveText(ytext, { undoManager: new Y.UndoManager(ytext), editable: () => editable }), mode, onmode: () => {}, autofocus: false, provider: { awareness: s.aw as unknown as LiveAwareness } } });
  let there = true;
  const close = (): void => {
    if (there) void unmount(cmp);
    there = false;
    target.remove();
  };
  open.unshift(close);
  return { ...s, root: target.querySelector('[data-testid="canvas-view"]')!, updates: () => n, close };
}
async function settle(ms = 120): Promise<void> {
  for (let i = 0; i < 4; i++) await tick();
  await vi.advanceTimersByTimeAsync(ms);
  flushSync();
}
const ptr = (el: Element, type: string, x: number, y: number): void => {
  el.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: type !== 'pointerleave' && type !== 'pointerenter', cancelable: true, clientX: x, clientY: y, button: 0 }), { pointerId: 1 }));
  flushSync();
};
const node = (p: Person, id: string): HTMLElement => p.root.querySelector<HTMLElement>(`.cv-node[data-node-id="${id}"]`)!;
const q = (p: Person, sel: string): HTMLElement[] => [...p.root.querySelectorAll<HTMLElement>(sel)];
const key = (p: Person, k: string): void => {
  p.root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  flushSync();
};
const saved = (p: Person, id: string): { x: number; y: number } => JSON.parse(p.doc.getText('content').toString()).nodes.find((n: { id: string }) => n.id === id);

async function two(): Promise<[Person, Person]> {
  const a = view(socket({ name: 'Ana', color: '#7aa2f7', self: 's1' }));
  const b = view(socket({ name: 'Bia', color: '#9ece6a', self: 's2' }));
  await settle(300);
  return [a, b];
}

beforeEach(async () => {
  await import('./canvas/canvas-presence.ts');
  vi.useFakeTimers({ now: 5_000_000 });
  setMotionLevel('reduced');
});
afterEach(() => {
  for (const f of open) f();
  open = [];
  held = null;
  room.clear();
  setMotionLevel('full');
  vi.useRealTimers();
});

describe('two people on a canvas', () => {
  it('each sees the other in the header and their pointer in canvas coordinates', async () => {
    const [a, b] = await two();
    expect(q(b, '[data-testid=peer-disc]').map((x) => x.title)).toEqual(['Ana está aqui']);
    // Bia looks at another part: the place is the canvas's, not the screen's.
    b.root.dispatchEvent(new WheelEvent('wheel', { deltaX: 300, deltaY: 50, bubbles: true, cancelable: true }));
    a.root.dispatchEvent(new WheelEvent('wheel', { deltaY: -40, ctrlKey: true, bubbles: true, cancelable: true }));
    await settle();
    ptr(a.root, 'pointermove', 90, 60);
    await settle();
    const at = a.aw.getLocalState()!.at as { x: number; y: number };
    expect(at.x).not.toBe(90);
    const [hand] = q(b, '.cp-hand');
    expect(hand.style.transform).toBe(`translate3d(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px, 0)`);
    expect(hand.style.getPropertyValue('--peer')).toBe('#7aa2f7');
    expect(hand.textContent).toBe('Ana');
    expect(hand.closest('.cv-world')).not.toBeNull();
  });

  it('the name goes 1.5 s after the last move, the person dims after 12 s', async () => {
    const [a, b] = await two();
    ptr(a.root, 'pointermove', 90, 60);
    await settle();
    const [hand] = q(b, '.cp-hand');
    expect(hand.classList.contains('named')).toBe(true);
    await settle(1600);
    expect(hand.classList.contains('named')).toBe(false);
    expect(hand.classList.contains('dim')).toBe(false);
    await settle(11_000);
    expect(hand.classList.contains('dim')).toBe(true);
    ptr(a.root, 'pointermove', 95, 60);
    await settle();
    expect(hand.classList.contains('dim')).toBe(false);
  });

  it('the pointer goes 1.5 s after it left the canvas, the selection stays', async () => {
    const [a, b] = await two();
    ptr(node(a, 'a'), 'pointerdown', 20, 20);
    ptr(node(a, 'a'), 'pointerup', 20, 20);
    await settle();
    ptr(a.root, 'pointerleave', 0, 0);
    await settle(1000);
    expect(q(b, '.cp-hand')[0].hidden).toBe(false);
    await settle(800);
    expect(q(b, '.cp-hand')[0].hidden).toBe(true);
    expect(q(b, '.cp-box')).toHaveLength(1);
  });

  it('a drag is a drawing until it is dropped, then the edit takes its place', async () => {
    const [a, b] = await two();
    const before = b.updates();
    ptr(node(a, 'a'), 'pointerdown', 10, 10);
    ptr(a.root, 'pointermove', 110, 50);
    await settle();
    const [moved] = q(b, '.cp-moved');
    expect(moved.style.transform).toBe('translate3d(100.00px, 40.00px, 0)');
    expect(moved.querySelector('.cp-ghost')!.textContent).toContain('Alfa');
    expect(moved.querySelector('[data-node-id]')).toBeNull();
    expect(node(b, 'a').style.left).toBe('0px');
    expect(node(b, 'a').hasAttribute('data-peer-moving')).toBe(true);
    // Nothing was written, at neither side.
    expect([a.updates(), b.updates()]).toEqual([0, before]);
    held = []; // the edit is late: the drawing stays where it was dropped
    ptr(a.root, 'pointerup', 110, 50);
    await settle();
    expect(q(b, '.cp-moved')[0].style.transform).toBe('translate3d(100.00px, 40.00px, 0)');
    held.splice(0).forEach((send) => send());
    held = null;
    flushSync();
    expect(saved(b, 'a')).toMatchObject({ x: 100, y: 40 });
    expect(node(b, 'a').style.left).toBe('100px');
    expect(q(b, '.cp-moved')).toHaveLength(0);
    expect(node(b, 'a').hasAttribute('data-peer-moving')).toBe(false);
    await settle(2500);
    expect((a.aw.getLocalState()!.at as { drag?: unknown }).drag).toBeUndefined();
    expect(q(b, '.cp-moved')).toHaveLength(0);
    expect(b.updates()).toBe(before + 1);
  });

  it('a resize is drawn while it goes', async () => {
    const [a, b] = await two();
    ptr(node(a, 'a'), 'pointerdown', 10, 10);
    ptr(a.root, 'pointerup', 10, 10);
    await settle();
    ptr(node(a, 'a').querySelector('[data-resize]')!, 'pointerdown', 200, 100);
    ptr(a.root, 'pointermove', 260, 140);
    await settle();
    const g = q(b, '.cp-ghost')[0];
    expect([g.style.width, g.style.height]).toEqual(['260px', '140px']);
    expect(node(b, 'a').style.width).toBe('200px');
  });

  it('Esc takes a drag back: no drawing left, nothing written', async () => {
    const [a, b] = await two();
    ptr(node(a, 'a'), 'pointerdown', 10, 10);
    ptr(a.root, 'pointermove', 110, 50);
    await settle();
    expect(q(b, '.cp-moved')).toHaveLength(1);
    key(a, 'Escape');
    ptr(a.root, 'pointermove', 150, 90);
    ptr(a.root, 'pointerup', 150, 90);
    await settle(40);
    expect(q(b, '.cp-moved')).toHaveLength(0);
    expect(node(a, 'a').style.left).toBe('0px');
    expect(a.updates()).toBe(0);
  });

  it('a person who goes in the middle of a drag leaves nothing', async () => {
    const [a, b] = await two();
    ptr(node(a, 'a'), 'pointerdown', 10, 10);
    ptr(a.root, 'pointermove', 110, 50);
    await settle();
    a.aw.setLocalState(null);
    await settle();
    expect(q(b, '.cp-moved, .cp-hand, .cp-box, [data-peer-moving], [data-testid=peer-disc]')).toHaveLength(0);
  });

  it('a closed canvas says so at once', async () => {
    const [a, b] = await two();
    ptr(node(a, 'a'), 'pointerdown', 10, 10);
    ptr(a.root, 'pointermove', 110, 50);
    await settle();
    a.close();
    await tick();
    expect(a.aw.getLocalState()!.at).toBeNull();
    await settle();
    expect(q(b, '.cp-moved, .cp-hand, .cp-box')).toHaveLength(0);
    expect(q(b, '[data-testid=peer-disc]')).toHaveLength(1); // still in the note
  });

  it('two people on one block: both outlines, and nobody loses the focus or the selection', async () => {
    const [a, b] = await two();
    const c = view(socket({ name: 'Caio', color: '#f7768e', self: 's3' }));
    await settle();
    ptr(node(b, 'b'), 'pointerdown', 410, 10);
    ptr(b.root, 'pointerup', 410, 10);
    for (const p of [a, c]) {
      ptr(node(p, 'a'), 'pointerdown', 10, 10);
      ptr(p.root, 'pointerup', 10, 10);
    }
    await settle();
    expect(q(b, '.cp-box').map((x) => [x.style.getPropertyValue('--peer'), x.style.getPropertyValue('--n')]).sort()).toHaveLength(2);
    expect(new Set(q(b, '.cp-box').map((x) => x.style.getPropertyValue('--n')))).toEqual(new Set(['0', '1']));
    expect(node(b, 'b').classList.contains('sel')).toBe(true);
    expect(document.activeElement).toBe(c.root); // where the last of them clicked, nothing took it
  });

  it('who is editing which block', async () => {
    const [a, b] = await two();
    node(a, 'b').dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 410, clientY: 10 }));
    await settle();
    expect(q(b, '.cp-box .cp-tag').map((x) => x.textContent)).toEqual(['Ana está editando']);
    expect(b.updates()).toBe(0);
  });

  it('a connection being drawn', async () => {
    const [a, b] = await two();
    ptr(node(a, 'a'), 'pointerdown', 10, 10);
    ptr(a.root, 'pointerup', 10, 10);
    await settle();
    ptr(node(a, 'a').querySelector('[data-handle=right]')!, 'pointerdown', 200, 50);
    ptr(a.root, 'pointermove', 300, 80);
    await settle();
    expect(b.root.querySelector('.cp-line')!.getAttribute('d')).toMatch(/^M 200 50 C .* 300 80$/);
    ptr(a.root, 'pointerup', 200, 50);
    await settle();
    expect(b.root.querySelector('.cp-line')).toBeNull();
  });

  it('a reader sees the others and says nothing', async () => {
    const [a] = await two();
    const r = view(socket(null), 'read', false);
    await settle();
    ptr(a.root, 'pointermove', 90, 60);
    ptr(r.root, 'pointermove', 50, 50);
    await settle();
    expect(q(r, '.cp-hand:not([hidden])')).toHaveLength(1);
    expect(r.aw.getLocalState()).toBeNull();
    expect(q(a, '.cp-hand')).toHaveLength(1); // Bia only
  });

  it('the own other window says so', async () => {
    const [a] = await two();
    const other = view(socket({ name: 'Ana', color: '#7aa2f7', self: 's1' }));
    await settle();
    ptr(other.root, 'pointermove', 50, 50);
    await settle();
    const mine = q(a, '.cp-hand.own');
    expect(mine.map((x) => x.textContent)).toEqual(['Você, em outro lugar']);
  });

  it('hostile state: text only, no style, no id used as a selector', async () => {
    const [, b] = await two();
    const evil = socket({ name: '<img src=x onerror=alert(1)>', color: 'red;background:url(//x)' });
    evil.aw.setLocalStateField('at', { v: 'canvas', x: 1, y: 2, sel: ['"] , body', 'a', '__proto__'], edit: 'a', drag: { ids: ['"]', 'constructor'], dx: 5, dy: 5 }, link: { from: 'nope', side: 'left' } });
    await settle();
    expect(b.root.querySelector('img')).toBeNull();
    expect(q(b, '.cp-hand').at(-1)!.style.getPropertyValue('--peer')).toMatch(/^#[0-9a-f]{6}$/);
    expect(q(b, '.cp-box')).toHaveLength(1);
    expect(q(b, '.cp-moved')).toHaveLength(0);
    evil.aw.setLocalStateField('at', { v: 'canvas', x: 1e300, y: 'x', sel: 'a', drag: [] });
    await settle();
    expect(q(b, '.cp-hand').at(-1)!.hidden).toBe(true);
  });

  it('a peer that moves renders no block again', async () => {
    const [a, b] = await two();
    ptr(a.root, 'pointermove', 1, 1);
    await settle(1000); // the opening reveal is over
    const seen: MutationRecord[] = [];
    const mo = new MutationObserver((r) => seen.push(...r));
    mo.observe(b.root, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let i = 0; i < 10; i++) {
      ptr(a.root, 'pointermove', 10 + i * 5, 10);
      await settle(60);
    }
    seen.push(...mo.takeRecords());
    mo.disconnect();
    expect(seen.length).toBeGreaterThan(5);
    expect([...new Set(seen.map((r) => `${(r.target as HTMLElement).className} ${r.type} ${r.attributeName}`))]).toEqual(['cp-hand named attributes style']);
  });
});

describe('out of sight', () => {
  it('a mark at the edge on that side, gone when the pointer is in sight or away', () => {
    const el = (): HTMLElement => document.createElement('div');
    const hands = el();
    const l = new PeerLayer(el(), hands, document.createElementNS('http://www.w3.org/2000/svg', 'svg'), el(), { someone: 'Alguém', you: 'Você', editing: (n) => n });
    const mark = (at: { v: 'canvas'; x?: number; y?: number }, x = 0): string | undefined => {
      l.update([{ id: 7, name: 'Ana', color: '#7aa2f7', own: false, at }], new Map(), new Map(), 0);
      l.edges({ x, y: 0, zoom: 2 }, 800, 600, 36);
      const e = hands.querySelector<HTMLElement>('.cp-edge');
      return e ? `${e.textContent} ${e.style.transform}` : undefined;
    };
    expect(mark({ v: 'canvas', x: 100, y: 100 })).toBeUndefined();
    // 2000 × 200 on screen: 15 px from the right side.
    expect(mark({ v: 'canvas', x: 1000, y: 100 })).toBe('A translate3d(392.50px, 100.00px, 0)');
    expect(mark({ v: 'canvas', x: 1000, y: 100 }, -1500)).toBeUndefined();
    expect(mark({ v: 'canvas', x: 100, y: -500 })).toBe('A translate3d(100.00px, 25.50px, 0)');
    expect(mark({ v: 'canvas' })).toBeUndefined();
    l.destroy();
    expect(hands.childElementCount).toBe(0);
  });
});

describe('Ghost', () => {
  const at = (x: number): Map<string, { x: number; y: number; width: number; height: number }> => new Map([['a', { x, y: 0, width: 10, height: 10 }]]);
  const d = (dx: number, done?: true): { ids: string[]; dx: number; dy: number; done?: true } => ({ ids: ['a'], dx, dy: 0, ...(done ? { done } : {}) });
  it('an edit that arrives before the drop is told never moves it twice', () => {
    const g = new Ghost();
    expect(g.step(d(30), at(0), 0)).not.toBeNull();
    expect(g.step(d(30), at(30), 1)).toBeNull();
    expect(g.start!.get('a')!.x).toBe(0);
    expect(g.step(d(30, true), at(30), 2)).toBeNull();
    expect(g.step(d(30, true), at(0), 3)).toBeNull(); // over is over
    expect(g.step(d(5), at(30), 4)).not.toBeNull(); // the next one
    expect(g.start!.get('a')!.x).toBe(30);
  });
  it('a drop without an edit goes after 2 s; one first seen dropped is not drawn', () => {
    const g = new Ghost();
    g.step(d(30), at(0), 0);
    expect(g.step(d(30, true), at(0), 100)).not.toBeNull();
    expect(g.next).toBe(2100);
    expect(g.step(d(30, true), at(0), 2100)).toBeNull();
    expect(new Ghost().step(d(30, true), at(30), 0)).toBeNull();
  });
  it('blocks that are not here are not drawn, one deleted meanwhile ends a drop', () => {
    expect(new Ghost().step({ ids: ['x'], dx: 1, dy: 1 }, at(0), 0)).toBeNull();
    const g = new Ghost();
    g.step(d(30), at(0), 0);
    expect(g.step(d(30, true), new Map(), 1)).toBeNull();
  });
});
