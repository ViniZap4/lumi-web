// "Desfazer": what came back, what did not, and when it can be tried again.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from './types.ts';

const revert = vi.hoisted(() => vi.fn());
vi.mock('./api.ts', async (orig) => ({ ...(await orig<object>()), revertChangeset: revert }));
const { undoChangeset } = await import('./headless-undo.ts');
const { toasts } = await import('./toasts.svelte.ts');

const back = vi.fn();
const ok = { ok: true, op: 'changeset.revert' };
const bad = { ok: false, op: 'changeset.revert', error: { code: 'stale_address', message_pt: 'A nota mudou.' } };
const busy = (s: number) => Object.assign(new ApiError(429, { error: 'rate_limited' } as never), { retryAfter: s });
beforeEach(() => {
  vi.useFakeTimers();
  revert.mockReset();
  back.mockClear();
  toasts.clear();
});
afterEach(() => void vi.useRealTimers());

it('all of it: true', async () => {
  revert.mockResolvedValue({ results: [ok, ok], partial: false });
  expect(await undoChangeset('v', 'cs', back)).toBe(true);
  expect(back).toHaveBeenCalledOnce();
  expect(toasts.list).toEqual([]);
});
it('part of it: false, says how much, and the caller still reads what came back', async () => {
  revert.mockResolvedValue({ results: [ok, bad, ok], partial: true });
  expect(await undoChangeset('v', 'cs', back)).toBe(false);
  expect(back).toHaveBeenCalledOnce();
  expect(toasts.list.map((x) => x.text)).toEqual(['Desfeito só em parte: 2 de 3 notas voltaram. A nota mudou.']);
  // The server takes one revert of a changeset: a second try cannot work.
  expect(toasts.list[0].action).toBeUndefined();
});
it('a short pause is waited for, once', async () => {
  revert.mockRejectedValueOnce(busy(4)).mockResolvedValue({ results: [ok], partial: false });
  const r = undoChangeset('v', 'cs', back);
  await vi.advanceTimersByTimeAsync(4000);
  expect(await r).toBe(true);
  expect(revert).toHaveBeenCalledTimes(2);
});
it('a long one: says when, and "Desfazer" stays until after that', async () => {
  revert.mockRejectedValueOnce(busy(50));
  expect(await undoChangeset('v', 'cs', back)).toBe(false);
  expect(toasts.list[0].text).toBe('Muitas operações seguidas. Tente de novo em 50 segundos.');
  await vi.advanceTimersByTimeAsync(52_000);
  revert.mockResolvedValue({ results: [ok], partial: false });
  toasts.list[0].action!.run();
  await vi.advanceTimersByTimeAsync(0);
  expect(back).toHaveBeenCalledOnce();
});
it('no answer: "Desfazer" stays; if it had been undone, that is what it says', async () => {
  revert.mockRejectedValueOnce(new ApiError(0, { error: 'network_error' } as never));
  expect(await undoChangeset('v', 'cs', back)).toBe(false);
  revert.mockRejectedValueOnce(new ApiError(409, { error: 'conflict', details: { reason: 'already reverted' } } as never));
  toasts.list[0].action!.run();
  await vi.advanceTimersByTimeAsync(0);
  expect(back).toHaveBeenCalledOnce();
  expect(toasts.list.at(-1)!.text).toBe('Já estava desfeito.');
});
it('the note changed since: says so, with nothing to try again', async () => {
  revert.mockRejectedValueOnce(new ApiError(409, { error: 'stale_address' } as never));
  expect(await undoChangeset('v', 'cs', back)).toBe(false);
  expect(toasts.list[0].action).toBeUndefined();
  expect(back).not.toHaveBeenCalled();
});
