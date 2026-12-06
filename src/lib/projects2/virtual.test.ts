import { describe, expect, it } from 'vitest';
import { scrollFor, windowOf } from './virtual.ts';

describe('windowOf', () => {
  it('renders the viewport plus an overscan, never past the ends', () => {
    expect(windowOf(0, 320, 5000, 32)).toEqual({ start: 0, end: 18 });
    expect(windowOf(32 * 1000, 320, 5000, 32)).toEqual({ start: 992, end: 1018 });
    expect(windowOf(32 * 4999, 320, 5000, 32).end).toBe(5000);
    expect(windowOf(0, 320, 0, 32)).toEqual({ start: 0, end: 0 });
  });
  it('a 5 000 row list keeps the DOM small', () => {
    const w = windowOf(40_000, 800, 5000, 32);
    expect(w.end - w.start).toBeLessThan(50);
  });
});

describe('scrollFor', () => {
  it('scrolls only when the row is out of view', () => {
    expect(scrollFor(5, 0, 320, 32)).toBeNull();
    expect(scrollFor(20, 0, 320, 32)).toBe(21 * 32 - 320);
    expect(scrollFor(1, 320, 320, 32)).toBe(32);
  });
});
