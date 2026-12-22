// @vitest-environment jsdom
// B1: a Pendente comment goes out only through the account that wrote it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { vault: string; body: unknown }[] = [];
let answer: (key: string) => unknown = () => null;
let holder: Record<string, string | null> = {};
vi.mock('../api.ts', () => ({
  isNetworkError: (e: unknown) => (e as Error)?.message === 'offline',
  ops: vi.fn(async (vault: string, list: { args: unknown }[], o: { key: string }) => {
    const a = answer(o.key);
    if (a) throw a;
    sent.push({ vault, body: list[0].args });
    return { changeset_id: 'cs', results: [{ ok: true, result: {} }] };
  }),
}));
vi.mock('../offline.svelte.ts', () => ({ offline: { scopeForVault: (v: string) => holder[v] ?? null } }));

import { commentOp, flushPendingComments, pendingFor, retryPendingComment } from './comments-client.ts';
import { addPending, dropPending, wipeConvScope } from '../conv-local.ts';
import { ApiError } from '../types.ts';
import { toasts } from '../toasts.svelte.ts';

const A = 'https%3A%2F%2Fs|ana';
const B = 'https%3A%2F%2Fs|bia';

describe('Pendente comments and accounts', () => {
  beforeEach(() => {
    localStorage.clear();
    sent.length = 0;
    answer = () => null;
    toasts.list = [];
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

  const three = () => ['k1', 'k2', 'k3'].forEach((key, i) => addPending(A, 'v1', 'n1', { key, op: 'comment.add', args: { body: key }, at: i }));
  const left = () => pendingFor('v1', 'n1').map((p) => [p.key, p.error]);
  it.each([
    ['401', new ApiError(401, { error: 'token_expired' })],
    ['429', new ApiError(429, { error: 'rate_limited' })],
    ['500', new ApiError(500, { error: 'internal' })],
    ['502 of a proxy', new ApiError(502, { error: 'unknown' })],
    ['no connection', new Error('offline')],
    ['an answer that is not the server (200, not JSON)', new ApiError(200, { error: 'bad_response' })],
    ['the same request still running', new ApiError(409, { error: 'conflict', details: { reason: 'a request with this idempotency_key is still running' } })],
  ])('H1: %s stops the flush and keeps all three; later they go once, in order', async (_n, e) => {
    holder = { v1: A };
    three();
    let tries = 0;
    answer = () => (tries++, e);
    expect(await flushPendingComments('v1')).toBe(0);
    expect(tries).toBe(1); // the others were not even tried
    expect(left()).toEqual([['k1', undefined], ['k2', undefined], ['k3', undefined]]);
    answer = () => null;
    expect(await flushPendingComments('v1')).toBe(3);
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent.map((s) => (s.body as { body: string }).body)).toEqual(['k1', 'k2', 'k3']);
    expect(left()).toEqual([]);
  });

  it('H1: a refused comment stays with the reason, the others go; it goes again only when asked', async () => {
    holder = { v1: A };
    three();
    answer = (k) => (k === 'k2' ? new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' }) : null);
    expect(await flushPendingComments('v1')).toBe(2);
    expect(left()).toEqual([['k2', 'Sem permissão.']]);
    expect(toasts.list.map((t) => t.text).join()).toContain('não foi aceito');
    answer = () => null;
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toHaveLength(2);
    expect(await retryPendingComment('v1', 'n1', 'k2')).toBe(1);
    expect(left()).toEqual([]);
  });

  it('N1: the book passes to another account while the comment is on its way: not kept, not sent as that account', async () => {
    holder = { v1: A };
    answer = () => ((holder = { v1: B }), new Error('offline'));
    const r = await commentOp('v1', 'n1', 'comment.add', { body: 'de A' });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('outra conta') });
    expect(r).not.toHaveProperty('pending');
    expect(localStorage.length).toBe(0); // under neither account
    answer = () => null;
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toEqual([]);
    // The same account still there: kept, with the key it went out with.
    holder = { v1: A };
    answer = () => new Error('offline');
    expect(await commentOp('v1', 'n1', 'comment.add', { body: 'de A' }, 'k9')).toMatchObject({ pending: true });
    expect(pendingFor('v1', 'n1').map((p) => p.key)).toEqual(['k9']);
  });

  it('H1: what another tab sent or its author discarded meanwhile is not sent', async () => {
    holder = { v1: A };
    three();
    answer = (k) => (k === 'k1' && dropPending(A, 'v1', 'n1', 'k2'), null);
    expect(await flushPendingComments('v1')).toBe(2);
    expect(sent.map((s) => (s.body as { body: string }).body)).toEqual(['k1', 'k3']);
  });
});
