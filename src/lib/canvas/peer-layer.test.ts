// @vitest-environment jsdom
//
// A member's numbers may be anything up to the parser's limit: what is drawn
// from them stays small.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PeerLayer } from './peer-layer.ts';
import type { CanvasAt } from '../live-presence.ts';
import { setMotionLevel } from '../motion.ts';

const BLOCK = new Map([['a', { x: 0, y: 0, width: 200, height: 100 }], ['wide', { x: 0, y: 0, width: 30_000, height: 100 }]]);
function layer(): { send: (at: Omit<CanvasAt, 'v'>) => void; line: () => string | null | undefined; size: () => string[] } {
  const el = (): HTMLElement => document.createElement('div');
  const boxes = el();
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const hands = el();
  document.body.append(hands); // springs run on what is in the page
  const l = new PeerLayer(boxes, hands, lines, el(), { someone: '?', you: 'me', editing: (n) => n });
  return {
    send: (at) => l.update([{ id: 7, name: 'P', color: '#7aa2f7', own: false, at: { v: 'canvas', ...at } }], BLOCK, BLOCK, 0),
    line: () => lines.querySelector('.cp-line')?.getAttribute('d'),
    size: () => [...boxes.querySelectorAll<HTMLElement>('.cp-ghost')].flatMap((g) => [g.style.width, g.style.height]),
  };
}
const link = { from: 'a', side: 'right' as const };
afterEach(() => {
  document.body.replaceChildren();
  setMotionLevel('full');
  vi.useRealTimers();
});

describe('PeerLayer', () => {
  it('TestPeerLayer_FarPointDrawsNoLine', () => {
    setMotionLevel('reduced');
    const l = layer();
    for (const [x, y] of [[1e7, 0], [-1e7, 1e7], [0, 20_100]]) {
      l.send({ x, y, link });
      expect(l.line()).toBe('');
    }
    l.send({ x: 400, y: 50, link });
    expect(l.line()).toMatch(/^M/);
  });
  it('TestPeerLayer_FarPointDrawsNoLine: gliding back from far, every step', async () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', 'Date'] });
    setMotionLevel('full');
    const l = layer();
    l.send({ x: 1e7, y: 50, link });
    l.send({ x: 400, y: 50, link });
    const seen = new Set<boolean>();
    for (let i = 0; i < 120; i++) {
      await vi.advanceTimersByTimeAsync(16);
      const d = l.line()!;
      seen.add(d === '');
      for (const n of d.match(/-?[\d.]+(e[+-]?\d+)?/g) ?? []) expect(Math.abs(Number(n))).toBeLessThan(50_000);
    }
    expect(seen).toEqual(new Set([true, false]));
    expect(l.line()).toMatch(/^M/);
  });
  it('TestPeerLayer_HugeResizeIsCapped', () => {
    setMotionLevel('reduced');
    const l = layer();
    l.send({ drag: { ids: ['a'], dx: 0, dy: 0, dw: 1e7, dh: 1e7 } });
    expect(l.size()).toEqual(['20000px', '20000px']);
    l.send({ drag: { ids: ['a'], dx: 0, dy: 0, dw: 100, dh: 20 } });
    expect(l.size()).toEqual(['300px', '120px']);
    // One that is larger already keeps its own size.
    l.send({ drag: { ids: ['wide'], dx: 0, dy: 0, dw: 1e7, dh: 10 } });
    expect(l.size()).toEqual(['30000px', '110px']);
  });
});
