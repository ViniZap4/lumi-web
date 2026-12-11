import { describe, expect, it } from 'vitest';
import { dropSide, dropZone, noteIdOfKey } from './pane-drop.ts';

const r = { left: 100, top: 50, width: 400, height: 200 };

describe('dropZone (pane drop of a lumi link)', () => {
  it('edges split on that side', () => {
    expect(dropZone(r, 110, 150)).toEqual({ side: 'left', dir: 'row', before: true });
    expect(dropZone(r, 490, 150)).toEqual({ side: 'right', dir: 'row', before: false });
    expect(dropZone(r, 300, 55)).toEqual({ side: 'top', dir: 'col', before: true });
    expect(dropZone(r, 300, 245)).toEqual({ side: 'bottom', dir: 'col', before: false });
  });
  it('the middle opens in the pane', () => {
    expect(dropZone(r, 300, 150)).toEqual({ side: 'center', dir: null, before: false });
  });
  it('outside the pane is nothing', () => {
    expect(dropZone(r, 90, 150)).toBeNull();
    expect(dropZone(r, 300, 260)).toBeNull();
    expect(dropZone({ left: 0, top: 0, width: 0, height: 10 }, 0, 5)).toBeNull();
  });
  it('center: false keeps the edges only (the pane the drag came from)', () => {
    expect(dropZone(r, 300, 150, { center: false })).toBeNull();
    expect(dropZone(r, 110, 150, { center: false })?.side).toBe('left');
  });
  it('agrees with dropSide on the edges', () => {
    for (const [x, y] of [[105, 60], [495, 240], [300, 100], [140, 150]]) {
      const s = dropSide(r, x, y);
      const z = dropZone(r, x, y);
      if (s) expect(z?.side).toBe(s.side);
      else expect(z?.side).toBe('center');
    }
  });
  it('noteIdOfKey reads explorer row keys', () => {
    expect(noteIdOfKey('n:abc')).toBe('abc');
    expect(noteIdOfKey('d:folder')).toBeNull();
  });
});
