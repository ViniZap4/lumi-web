// @vitest-environment jsdom
// B1: a Pendente comment goes out only through the account that wrote it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { vault: string; body: unknown }[] = [];
let holder: Record<string, string | null> = {};
vi.mock('../api.ts', () => ({
  isNetworkError: (e: unknown) => (e as Error)?.message === 'offline',
  ops: vi.fn(async (vault: string, list: { args: unknown }[]) => {
    sent.push({ vault, body: list[0].args });
    return { changeset_id: 'cs', results: [{ ok: true, result: {} }] };
  }),
}));
vi.mock('../offline.svelte.ts', () => ({ offline: { scopeForVault: (v: string) => holder[v] ?? null } }));

import { flushPendingComments, pendingFor } from './comments-client.ts';
import { addPending, wipeConvScope } from '../conv-local.ts';

const A = 'https%3A%2F%2Fs|ana';
const B = 'https%3A%2F%2Fs|bia';

describe('Pendente comments and accounts', () => {
  beforeEach(() => {
    localStorage.clear();
    sent.length = 0;
  });
  it("user A's Pendente is never sent while the book belongs to user B", async () => {
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'de A' }, at: 1 });
    holder = { v1: B };
    expect(pendingFor('v1', 'n1')).toEqual([]);
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toEqual([]);
    holder = { v1: A };
    expect(await flushPendingComments('v1')).toBe(1);
    expect(sent).toEqual([{ vault: 'v1', body: { body: 'de A' } }]);
  });
  it('signing A out wipes its Pendente: nothing is left to send', async () => {
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'de A' }, at: 1 });
    wipeConvScope(A);
    holder = { v1: A };
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toEqual([]);
  });
  it('the first-wave global queue is never sent', async () => {
    localStorage.setItem('lumi.comments.pending', JSON.stringify([{ key: 'old', vault: 'v1', note: 'n1', op: 'comment.add', args: { body: 'x' } }]));
    holder = { v1: A };
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toEqual([]);
  });
});
