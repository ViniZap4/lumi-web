// @vitest-environment jsdom
// B1: a Pendente comment goes out only through the account that wrote it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { vault: string; body: unknown }[] = [];
let answer: (key: string, signal?: AbortSignal) => unknown = () => null;
let listed: () => unknown = () => ({ ok: true, result: { threads: [] } });
let holder: Record<string, string | null> = {};
vi.mock('../api.ts', () => ({
  isNetworkError: (e: unknown) => (e as Error)?.message === 'offline',
  ops: vi.fn(async (vault: string, list: { op: string; args: unknown }[], o: { key: string; signal?: AbortSignal }) => {
    if (list[0].op === 'comment.list') return { results: [listed()] };
    const a = answer(o.key, o.signal);
    if (a instanceof Promise) await a;
    else if (a) throw a;
    sent.push({ vault, body: list[0].args });
    return { changeset_id: 'cs', results: [{ ok: true, result: {} }] };
  }),
}));
vi.mock('../books.svelte.ts', () => ({ books: { usernameFor: () => 'ana' } }));
vi.mock('../task-statuses.svelte.ts', () => ({ taskStatuses: { prefs: { v1: {}, v2: {} }, zone: () => 'UTC', load: async () => {} } }));
vi.mock('../offline.svelte.ts', () => ({ offline: { scopeForVault: (v: string) => holder[v] ?? null } }));

import { ANSWER_MS, commentOp, flushAccountComments, flushPendingComments, pendingFor, retryPendingComment } from './comments-client.ts';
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
    listed = () => ({ ok: true, result: { threads: [] } });
    toasts.list = [];
  });
  it("user A's Pendente is never sent while the book belongs to user B", async () => {
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'de A' }, at: Date.now() });
    holder = { v1: B };
    expect(pendingFor('v1', 'n1')).toEqual([]);
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toEqual([]);
    holder = { v1: A };
    expect(await flushPendingComments('v1')).toBe(1);
    expect(sent).toEqual([{ vault: 'v1', body: { body: 'de A' } }]);
  });
  it('signing A out wipes its Pendente: nothing is left to send', async () => {
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'de A' }, at: Date.now() });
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

  const three = () => ['k1', 'k2', 'k3'].forEach((key, i) => addPending(A, 'v1', 'n1', { key, op: 'comment.add', args: { body: key }, at: Date.now() + i }));
  const left = () => pendingFor('v1', 'n1').map((p) => [p.key, p.error]);
  it.each([
    ['401', new ApiError(401, { error: 'token_expired' })],
    ['429', new ApiError(429, { error: 'rate_limited' })],
    ['500', new ApiError(500, { error: 'internal' })],
    ['502 of a proxy', new ApiError(502, { error: 'unknown' })],
    ['no connection', new Error('offline')],
    ['an answer that is not the server (200, not JSON)', new ApiError(200, { error: 'bad_response' })],
    ['403 that enrolling a second factor lifts', new ApiError(403, { error: 'mfa_enrolment_required' })],
    ['403 of a proxy, no JSON', new ApiError(403, { error: 'unknown' })],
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

  const DAY = 24 * 3600 * 1000;
  const wall = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  const inNote = (at: number, o: object = {}) => (listed = () => ({ ok: true, result: { threads: [{ root: { id: 'c', author: 'ana', agent: false, at: wall(at), body: 'ok', ...o }, replies: [] }] } }));
  const bodies = () => sent.map((s) => (s.body as { body: string }).body);

  it.each([
    ['500', new ApiError(500, { error: 'internal' })],
    ['502 of a proxy', new ApiError(502, { error: 'unknown' })],
    ['408', new ApiError(408, { error: 'timeout' })],
    ['401', new ApiError(401, { error: 'token_expired' })],
    ['200 that is not JSON', new ApiError(200, { error: 'invalid_json' })],
    ['no connection', new Error('offline')],
  ])('M2: a new comment answered %s may have arrived: kept with the key it went out with', async (_n, e) => {
    holder = { v1: A };
    let key = '';
    answer = (k) => ((key = k), e);
    const before = Date.now();
    expect(await commentOp('v1', 'n1', 'comment.add', { body: 'ok' })).toMatchObject({ ok: false, pending: true });
    const [p] = pendingFor('v1', 'n1');
    expect(p.key).toBe(key);
    expect(p.at).toBeGreaterThanOrEqual(before);
    let again = '';
    answer = (k) => ((again = k), null);
    expect(await flushPendingComments('v1')).toBe(1);
    expect(again).toBe(key); // the server replays the first result
  });
  it('M2: a refusal is not kept: the text stays in the composer; nor is anything but a new comment', async () => {
    holder = { v1: A };
    for (const e of [new ApiError(403, { error: 'forbidden', message_pt: 'Não.' }), new ApiError(413, { error: 'unknown' })]) {
      answer = () => e;
      const r = await commentOp('v1', 'n1', 'comment.add', { body: 'ok' });
      expect(r.ok || r.pending).toBeFalsy();
    }
    answer = () => new ApiError(500, { error: 'internal' });
    expect(await commentOp('v1', 'n1', 'comment.resolve', { id: 'c' })).not.toHaveProperty('pending');
    expect(pendingFor('v1', 'n1')).toEqual([]);
  });

  describe('M2: the server forgot the key (24 h)', () => {
    const at = Date.now() - 2 * DAY;
    const old = (k = 'k1') => addPending(A, 'v1', 'n1', { key: k, op: 'comment.add', args: { body: 'ok' }, at });
    beforeEach(() => {
      holder = { v1: A };
      listed = () => ({ ok: true, result: { threads: [] } });
    });
    it('in the note already: not posted twice', async () => {
      old();
      inNote(at);
      expect(await flushPendingComments('v1')).toBe(1);
      expect(sent).toEqual([]);
      expect(pendingFor('v1', 'n1')).toEqual([]);
    });
    it.each([
      ['nothing like it', {}],
      ['another text', { body: 'ok!' }],
      ["another person's", { author: 'bia' }],
      ['an agent of hers', { agent: true }],
      ['a reply, not a thread', { re: 'c0' }],
    ])('not there (%s): it goes', async (_n, o) => {
      old();
      if (Object.keys(o).length) inNote(at, o);
      expect(await flushPendingComments('v1')).toBe(1);
      expect(bodies()).toEqual(['ok']);
    });
    it('an equal one from before: its author decides, and "tentar de novo" sends it', async () => {
      old();
      inNote(at - 30 * DAY);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(sent).toEqual([]);
      expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ maybe: true, error: expect.stringContaining('igual') })]);
      expect(await flushPendingComments('v1')).toBe(0);
      answer = () => new Error('offline'); // the decision holds through a failure
      expect(await retryPendingComment('v1', 'n1', 'k1')).toBe(0);
      answer = () => null;
      expect(await flushPendingComments('v1')).toBe(1);
      expect(bodies()).toEqual(['ok']);
    });
    it('the note could not be read: it waits', async () => {
      old();
      listed = () => ({ ok: false, error: { code: 'internal' } });
      expect(await flushPendingComments('v1')).toBe(0);
      expect(sent).toEqual([]);
      expect(pendingFor('v1', 'n1')[0].error).toBeUndefined();
    });
    it('a young one is sent without asking', async () => {
      addPending(A, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'ok' }, at: Date.now() - DAY / 2 });
      inNote(Date.now());
      await flushPendingComments('v1');
      expect(bodies()).toEqual(['ok']);
    });
  });

  it('a comment written during a run goes in it; one refused in it and tried again goes after it', async () => {
    holder = { v1: A };
    three();
    let n = 0;
    let retried: Promise<number> | null = null;
    answer = (k) => {
      if (++n === 1) return new ApiError(403, { error: 'forbidden' });
      if (n === 2) {
        retried = retryPendingComment('v1', 'n1', 'k1');
        addPending(A, 'v1', 'n2', { key: 'k4', op: 'comment.add', args: { body: 'k4' }, at: Date.now() + 9 });
      }
      return void k;
    };
    expect(await flushPendingComments('v1')).toBe(3);
    expect(bodies()).toEqual(['k2', 'k3', 'k4']);
    expect(await retried!).toBe(1);
    expect(bodies()).toEqual(['k2', 'k3', 'k4', 'k1']);
    expect(left()).toEqual([]);
  });

  it('a request that hangs is given up, its comment kept, and never holds the other books', async () => {
    vi.useFakeTimers({ now: Date.now() });
    try {
      holder = { v1: A, v2: A };
      const hang = (s?: AbortSignal) => new Promise((_, no) => s?.addEventListener('abort', () => no(s.reason)));
      addPending(A, 'v1', 'n1', { key: 'stuck', op: 'comment.add', args: { body: 'stuck' }, at: Date.now() });
      addPending(A, 'v2', 'n1', { key: 'free', op: 'comment.add', args: { body: 'free' }, at: Date.now() });
      answer = (k, s) => (k === 'stuck' ? hang(s) : null);
      const run = flushAccountComments(A);
      await vi.advanceTimersByTimeAsync(10);
      expect(bodies()).toEqual(['free']);
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      await run;
      expect(left()).toEqual([['stuck', undefined]]);
      answer = () => null;
      expect(await flushPendingComments('v1')).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('nobody holds the book any more (signed out): it does not say another account does', async () => {
    holder = { v1: A };
    answer = () => ((holder = {}), new Error('offline'));
    const r = await commentOp('v1', 'n1', 'comment.add', { body: 'de A' });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('saiu deste navegador') });
    expect(localStorage.length).toBe(0);
  });
});
