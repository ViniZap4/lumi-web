// LUMI-406: the value that lets one account's windows know each other.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { presenceSelf } from './presence-self.ts';

afterEach(() => vi.unstubAllGlobals());

describe('presenceSelf', () => {
  it('is the recipe of CRDT-CLIENT-PROTOCOL §4.5, the same in every window', async () => {
    const want = '3d0d566327df0052'; // printf 'lumi-presence/1\0u1\0v1\0n1' | shasum -a 256 | cut -c1-16
    expect([await presenceSelf('u1', 'v1', 'n1'), await presenceSelf('u1', 'v1', 'n1')]).toEqual([want, want]);
  });
  it('differs per account, book and note', async () => {
    const all = await Promise.all([presenceSelf('u1', 'v1', 'n1'), presenceSelf('u2', 'v1', 'n1'), presenceSelf('u1', 'v2', 'n1'), presenceSelf('u1', 'v1', 'n2')]);
    expect(new Set(all).size).toBe(4);
  });
  it('no id or no WebCrypto: none', async () => {
    expect(await presenceSelf('', 'v1', 'n1')).toBeNull();
    vi.stubGlobal('crypto', {});
    expect(await presenceSelf('u1', 'v1', 'n1')).toBeNull();
  });
});
