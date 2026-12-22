// @vitest-environment jsdom
//
// A tab older than the deploy: the second chunk that does not load offers the
// reload; nothing reloads by itself.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installReloadOffer } from './reload-offer.ts';
import { toasts } from './toasts.svelte.ts';

const reload = vi.fn();
let stop: () => void;
const fail = () => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
beforeEach(() => {
  vi.useFakeTimers();
  stop = installReloadOffer(reload);
});
afterEach(() => {
  stop();
  toasts.clear();
  reload.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('offers after a second failure, stays, and reloads only when pressed', () => {
  for (let i = 0; i < 5; i++) fail(); // the idle preload: one failure
  expect(toasts.list).toEqual([]);
  vi.advanceTimersByTime(5000);
  expect(fail()).toBe(true); // the caller still gets its error
  fail();
  expect(toasts.list.map((t) => t.action?.label)).toEqual(['Recarregar']);
  vi.advanceTimersByTime(600_000);
  expect(toasts.list).toHaveLength(1);
  expect(reload).not.toHaveBeenCalled();
  toasts.list[0].action!.run();
  expect(reload).toHaveBeenCalledOnce();
});

it('is offered again after it was dismissed, and never without a network', () => {
  fail();
  vi.advanceTimersByTime(5000);
  const net = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  fail();
  expect(toasts.list).toEqual([]);
  net.mockReturnValue(true);
  fail();
  toasts.dismiss(toasts.list[0].id);
  fail();
  expect(toasts.list).toHaveLength(1);
});
