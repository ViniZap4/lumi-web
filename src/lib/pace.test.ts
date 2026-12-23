import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { paced } from './pace.ts';

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

it('one change is read at once; people who keep writing never hold it back', () => {
  const fn = vi.fn();
  const p = paced(fn, 150, 2000);
  p.ask();
  vi.advanceTimersByTime(150);
  expect(fn).toHaveBeenCalledTimes(1);
  // A change every 100 ms for 10 s: a debounce of 500 ms would read none.
  for (let i = 0; i < 100; i++) {
    p.ask();
    vi.advanceTimersByTime(100);
  }
  expect(fn.mock.calls.length).toBeGreaterThanOrEqual(5);
  expect(fn.mock.calls.length).toBeLessThanOrEqual(7);
  p.stop();
  const n = fn.mock.calls.length;
  vi.advanceTimersByTime(5000);
  expect(fn).toHaveBeenCalledTimes(n);
});
