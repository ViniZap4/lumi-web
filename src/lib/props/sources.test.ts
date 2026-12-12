// Property suggestion sources (SPEC-PROPRIEDADES §3): one request per book,
// failures never cached, forgotten on settings changes and sign-out.

import { describe, expect, it, vi } from 'vitest';
import { cachedRead } from './sources.ts';

describe('cachedRead', () => {
  it('shares one request and keeps a success', async () => {
    const cache = new Map<string, Promise<number>>();
    const load = vi.fn(async () => 7);
    const [a, b] = await Promise.all([cachedRead(cache, 'v', load, 0), cachedRead(cache, 'v', load, 0)]);
    expect([a, b]).toEqual([7, 7]);
    expect(await cachedRead(cache, 'v', load, 0)).toBe(7);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('reads a failure as the fallback and asks again next time', async () => {
    const cache = new Map<string, Promise<number>>();
    const load = vi.fn<() => Promise<number>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(3);
    expect(await cachedRead(cache, 'v', load, 0)).toBe(0);
    expect(cache.has('v')).toBe(false);
    expect(await cachedRead(cache, 'v', load, 0)).toBe(3);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a forgotten entry does not evict its replacement when the old read fails late', async () => {
    const cache = new Map<string, Promise<number>>();
    let fail!: (e: Error) => void;
    const first = cachedRead(cache, 'v', () => new Promise<number>((_, rej) => (fail = rej)), 0);
    cache.delete('v');
    const second = cachedRead(cache, 'v', async () => 5, 0);
    fail(new Error('late'));
    expect(await first).toBe(0);
    expect(await second).toBe(5);
    expect(cache.has('v')).toBe(true);
  });
});
