// @vitest-environment jsdom
// B1: a Pendente comment goes out only through the account that wrote it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sent: { vault: string; body: unknown }[] = [];
let answer: (key: string, signal?: AbortSignal) => unknown = () => null;
let listed: () => unknown = () => ({ ok: true, result: { threads: [] } });
let holder: Record<string, string | null> = {};
/** The id the server gives a comment it takes. */
let posted: (args: unknown) => string | undefined = () => undefined;
vi.mock('../api.ts', async (orig) => ({
  ...(await orig<object>()),
  isNetworkError: (e: unknown) => (e as Error)?.message === 'offline',
  ops: vi.fn(async (vault: string, list: { op: string; args: unknown }[], o: { key: string; signal?: AbortSignal }) => {
    if (list[0].op === 'comment.list') return { results: [listed()] };
    const a = answer(o.key, o.signal);
    if (a instanceof Promise) await a;
    else if (a) throw a;
    sent.push({ vault, body: list[0].args });
    return { changeset_id: 'cs', results: [{ ok: true, result: { id: posted(list[0].args) } }] };
  }),
}));
/** The book's settings, as its server answers them (null: it does not). */
let zone: string | null = 'UTC';
const settings = vi.hoisted(() => ({ prefs: {} as Record<string, { tz: string }>, load: async (_v: string) => {} }));
settings.load = async (v) => {
  if (zone != null) settings.prefs = { ...settings.prefs, [v]: { tz: zone } };
};
vi.mock('../books.svelte.ts', () => ({ books: { usernameFor: (v: string) => (holder[v]?.endsWith('bia') ? 'bia' : 'ana'), isGone: () => false, bookForVault: () => null } }));
vi.mock('../task-statuses.svelte.ts', () => ({ taskStatuses: settings }));
vi.mock('../offline.svelte.ts', () => ({ offline: { scopeForVault: (v: string) => holder[v] ?? null } }));

import { commentOp, flushAccountComments, flushPendingComments, pendingFor, retryPendingComment, unverifiedIn } from './comments-client.ts';
import { addPending, dropPending, wipeConv } from '../conv-local.ts';
import { idsOf } from '../conv-ids.ts';
import { ANSWER_MS } from '../api.ts';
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
    posted = () => undefined;
    zone = 'UTC';
    toasts.list = [];
  });
  afterEach(() => vi.restoreAllMocks());
  /** The clock, that much later. */
  const later = (ms: number) => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now + ms);
  };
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
  it('names the comments whose author the server does not confirm; none when it does not answer', async () => {
    holder = { v1: A };
    listed = () => ({ ok: true, result: { threads: [{ comments: [{ id: 'c1', verified: true }, { id: 'c2', verified: false }] }, { comments: [{ id: 'c3' }] }, {}] } });
    expect([...(await unverifiedIn('v1', 'n1'))]).toEqual(['c2']);
    listed = () => ({ ok: false, error: { code: 'not_found' } });
    expect((await unverifiedIn('v1', 'n1')).size).toBe(0);
  });
  it('signing A out wipes its Pendente: nothing is left to send', async () => {
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'de A' }, at: Date.now() });
    wipeConv(A);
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

  it('N1: the book passes to another account while the comment is on its way: kept under its author with its key, never sent as the other', async () => {
    holder = { v1: A };
    answer = () => ((holder = { v1: B }), new Error('offline'));
    const r = await commentOp('v1', 'n1', 'comment.add', { body: 'de A' }, 'k8');
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('outra conta') });
    expect(r).not.toHaveProperty('pending');
    answer = () => null;
    expect(pendingFor('v1', 'n1')).toEqual([]);
    expect(await flushPendingComments('v1')).toBe(0);
    expect(sent).toEqual([]);
    // Its author has the book again: the same request, with the same key.
    holder = { v1: A };
    let went = '';
    answer = (k) => ((went = k), null);
    expect(await flushPendingComments('v1')).toBe(1);
    expect(went).toBe('k8');
    // The same account still there: kept, with the key it went out with.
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
  let made = 0; // an id known in this tab stays known
  const inNote = (at: number, o: object = {}, id = 'n' + ++made) => (listed = () => ({ ok: true, result: { threads: [{ root: { id, author: 'ana', agent: false, at: wall(at), body: 'ok', ...o }, replies: [] }] } }));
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
    ])('not there (%s): it may have been edited or deleted since, so its author is asked', async (_n, o) => {
      old();
      if (Object.keys(o).length) inNote(at, o);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(sent).toEqual([]);
      expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ maybe: true, error: expect.stringContaining('editado ou apagado') })]);
      expect(toasts.list.map((x) => x.text).join()).toContain('pode já ter sido enviado');
      expect(await retryPendingComment('v1', 'n1', 'k1')).toBe(1);
      expect(bodies()).toEqual(['ok']);
    });
    it('one that never left this device goes at any age, and nobody is asked', async () => {
      vi.stubGlobal('navigator', { onLine: false });
      answer = () => new Error('offline');
      expect(await commentOp('v1', 'n1', 'comment.add', { body: 'ok' }, 'k1')).toMatchObject({ pending: true });
      expect(await flushPendingComments('v1')).toBe(0); // tried again without a network
      vi.unstubAllGlobals();
      // Turned away before it ran: it did not arrive either.
      answer = () => new ApiError(401, { error: 'token_expired' });
      expect(await flushPendingComments('v1')).toBe(0);
      expect(pendingFor('v1', 'n1')[0].out).toBe(0);
      answer = () => null;
      later(3 * DAY);
      expect(await flushPendingComments('v1')).toBe(1);
      expect(bodies()).toEqual(['ok']);
    });
    it.each([401, 429])('turned away the first time (%s): it never arrived, so it goes days later without asking', async (status) => {
      answer = () => new ApiError(status, { error: status === 401 ? 'token_expired' : 'rate_limited' });
      expect(await commentOp('v1', 'n1', 'comment.add', { body: 'ok' }, 'k1')).toMatchObject({ pending: true });
      answer = () => null;
      later(3 * DAY);
      expect(await flushPendingComments('v1')).toBe(1);
      expect(bodies()).toEqual(['ok']);
    });
    it('the key of a new comment is known for another request: not a refusal, the text stays and its author is asked', async () => {
      answer = () => new ApiError(422, { error: 'idempotency_mismatch' });
      expect(await commentOp('v1', 'n1', 'comment.add', { body: 'ok' }, 'k1')).toMatchObject({ pending: true });
      expect(await flushPendingComments('v1')).toBe(0);
      expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ args: { body: 'ok' }, maybe: true })]);
    });
    it('the day counts from when it may first have arrived, not from when it was written', async () => {
      addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'ok' }, at, out: 0 });
      answer = () => new ApiError(500, { error: 'internal' });
      await flushPendingComments('v1');
      expect(Date.now() - pendingFor('v1', 'n1')[0].out!).toBeLessThan(5000);
      answer = () => null;
      later(DAY / 2);
      expect(await flushPendingComments('v1')).toBe(1);
    });
    it('"tentar de novo" is for that time: its answer lost too, a day later its author is asked again', async () => {
      old();
      await flushPendingComments('v1');
      answer = () => new ApiError(502, { error: 'unknown' });
      expect(await retryPendingComment('v1', 'n1', 'k1')).toBe(0);
      expect(pendingFor('v1', 'n1')[0].error).toBeUndefined();
      answer = () => null;
      later(DAY);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(sent).toEqual([]);
      expect(pendingFor('v1', 'n1')[0].maybe).toBe(true);
    });
    it.each([['does not say', null, 0], ['says none for', '', 3], ['says another one for', 'Asia/Tokyo', 0]])('the server %s the zone: a match proves nothing, and nothing is deleted', async (_n, z, off) => {
      settings.prefs = { v1: { tz: 'UTC' } }; // what an older answer said
      old();
      inNote(at - off * 3600_000); // 3: a match in the default zone
      zone = z;
      expect(await flushPendingComments('v1')).toBe(0);
      expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ maybe: true })]);
    });
    it('the key was used for another request: its author is asked, it does not loop', async () => {
      addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'ok' }, at: Date.now() });
      answer = () => new ApiError(422, { error: 'idempotency_mismatch' });
      await flushPendingComments('v1');
      expect(pendingFor('v1', 'n1')[0]).toMatchObject({ maybe: true });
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
    // Each test's own note: ids known in this tab stay known.
    const put = (note: string, key: string, when: number, o: object = {}) => addPending(A, 'v1', note, { key, op: 'comment.add', args: { body: '+1' }, at: when, ...o });
    const thread = (...cs: [string, number][]) => (listed = () => ({ ok: true, result: { threads: cs.map(([id, ms]) => ({ root: { id, author: 'ana', agent: false, at: wall(ms), body: '+1' }, replies: [] })) } }));
    const state = (note: string) => pendingFor('v1', note).map((p) => [p.key, !!p.maybe]);

    it('A: the same text twice, one of them there: neither is deleted nor posted, both are asked', async () => {
      put('twice', 'k1', at);
      put('twice', 'k2', at + 20_000);
      thread(['c1', at]);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(sent).toEqual([]);
      expect(state('twice')).toEqual([['k1', true], ['k2', true]]);
    });
    it('A: one waiting and two there: asked', async () => {
      put('two', 'k1', at);
      thread(['c1', at], ['c2', at + 3 * DAY / 2]);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(state('two')).toEqual([['k1', true]]);
    });
    it.each([['ten minutes', 600_000], ['hours', 6 * 3600_000], ['a day and a half', 1.5 * DAY]])('A: "+1" posted on another device %s later: asked, not deleted', async (n, ms) => {
      put('other-' + n, 'k1', at);
      thread(['c1', at + ms]);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(sent).toEqual([]);
      expect(state('other-' + n)).toEqual([['k1', true]]);
    });
    it('A: the one a run just posted does not answer for another entry', async () => {
      // The clock of this device was behind when the second was written.
      put('own', 'k1', at + 1000);
      put('own', 'k0', at, { out: 0 });
      posted = () => 'c1';
      listed = () => ({ ok: true, result: { threads: sent.length ? [{ root: { id: 'c1', author: 'ana', agent: false, at: wall(at), body: '+1' }, replies: [] }] : [] } });
      expect(await flushPendingComments('v1')).toBe(1);
      expect(bodies()).toEqual(['+1']);
      expect(state('own')).toEqual([['k1', true]]);
    });
    it('after a reload too: a comment already posted does not answer for an equal one of the same minute', async () => {
      posted = () => 'c1';
      expect(await commentOp('v1', 'reload', 'comment.add', { body: '+1' }, 'k1')).toMatchObject({ ok: true });
      answer = () => new ApiError(502, { error: 'unknown' });
      const t = Date.now();
      await commentOp('v1', 'reload', 'comment.add', { body: '+1' }, 'k2');
      answer = () => null;
      thread(['c1', t]);
      later(DAY);
      vi.resetModules();
      const fresh = await import('./comments-client.ts');
      expect(await fresh.flushPendingComments('v1')).toBe(0);
      expect(state('reload')).toEqual([['k2', true]]);
    });
    it('the book changes account while it is looked for: found again after, not posted', async () => {
      put('moved', 'k1', at);
      thread(['c1', at]);
      const load = settings.load;
      settings.load = async (v) => (await load(v), void (holder = { v1: B }));
      expect(await flushPendingComments('v1')).toBe(0);
      settings.load = load;
      holder = { v1: A };
      expect(state('moved')).toEqual([['k1', false]]);
      expect(await flushPendingComments('v1')).toBe(1);
      expect(sent).toEqual([]);
      expect(state('moved')).toEqual([]);
    });
    it('whose comment it is, is settled before anything is waited for', async () => {
      const { arrived } = await import('./comment-arrived.ts');
      const load = settings.load;
      settings.load = async (v) => (await load(v), void (holder = { v1: B }));
      const c = { id: 'c1', author: 'ana', at: new Date(at).toISOString().slice(0, 16), body: '+1' };
      const list = { threads: [{ root: c, replies: [] }] } as never;
      const is = await arrived(list, A, 'v1', { note: 'whose', key: 'k1', op: 'comment.add', args: { body: '+1' }, at }).finally(() => (settings.load = load));
      expect(is).toBe('yes');
    });
    it('A: one found in the note answers for one entry only', async () => {
      put('once', 'k1', at);
      thread(['c1', at]);
      expect(await flushPendingComments('v1')).toBe(1);
      expect(sent).toEqual([]);
      put('once', 'k2', at + 1000);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(state('once')).toEqual([['k2', true]]);
    });
    it('A: a refused one tried again after 23 h goes: it never arrived, whatever the note has', async () => {
      put('refused', 'k1', at, { error: 'Sem permissão.', out: 0 });
      thread(['c1', at]);
      expect(await retryPendingComment('v1', 'refused', 'k1')).toBe(1);
      expect(bodies()).toEqual(['+1']);
      expect(state('refused')).toEqual([]);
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
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('não está mais com este livro') });
    wipeConv(A); // the sign-out's own
    expect(localStorage.length).toBe(0);
  });

  it('kept before it goes: a tab that closes on the way costs nothing, and a run meanwhile does not send it twice', async () => {
    holder = { v1: A };
    let done!: () => void;
    let keys = 0;
    answer = () => (keys++, new Promise<void>((r) => (done = r)));
    const op = commentOp('v1', 'n1', 'comment.add', { body: 'ok' }, 'k1');
    expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ key: 'k1', out: expect.any(Number) })]);
    expect(pendingFor('v1', 'n1')[0].out).toBeGreaterThan(0);
    expect(await flushPendingComments('v1')).toBe(0);
    expect(keys).toBe(1);
    done();
    expect(await op).toMatchObject({ ok: true });
    expect(pendingFor('v1', 'n1')).toEqual([]);
  });
  it('signed out while it was on its way: the wipe holds', async () => {
    holder = { v1: A };
    answer = () => (wipeConv(A), new Error('offline'));
    expect(await commentOp('v1', 'n1', 'comment.add', { body: 'x' })).toMatchObject({ ok: false, message: expect.any(String) });
    posted = () => 'c1';
    answer = () => (wipeConv(A), null);
    await commentOp('v1', 'n1', 'comment.add', { body: 'x' });
    expect(localStorage.length).toBe(0);
  });
  it('refused with nobody there to take the text back: it stays, with the reason', async () => {
    holder = { v1: A };
    answer = () => new ApiError(403, { error: 'forbidden', message_pt: 'Não.' });
    await commentOp('v1', 'n1', 'comment.add', { body: 'x' }, 'k1', () => false);
    expect(left()).toEqual([['k1', 'Não.']]);
  });

  it('one the server always fails on goes after the others, and says so', async () => {
    holder = { v1: A };
    three();
    answer = (k) => (k === 'k1' ? new ApiError(500, { error: 'internal' }) : null);
    for (let i = 0; i < 3; i++) {
      expect(toasts.list).toEqual([]);
      expect(await flushPendingComments('v1')).toBe(0);
    }
    expect(toasts.list.map((x) => x.text).join()).toContain('falha com este comentário');
    expect(await flushPendingComments('v1')).toBe(2);
    expect(bodies()).toEqual(['k2', 'k3']);
    expect(left()).toEqual([['k1', undefined]]); // still tried
    answer = () => null;
    expect(await flushPendingComments('v1')).toBe(1);
  });
  it('L1: two the server always fails on take turns', async () => {
    holder = { v1: A };
    const tried: string[] = [];
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'a' }, at: Date.now() - 2, tries: 3 });
    addPending(A, 'v1', 'n1', { key: 'k2', op: 'comment.add', args: { body: 'b' }, at: Date.now() - 1, tries: 3 });
    answer = (k) => (tried.push(k), new ApiError(500, { error: 'internal' }));
    for (let i = 0; i < 4; i++) await flushPendingComments('v1');
    expect(tried).toEqual(['k1', 'k2', 'k1', 'k2']);
    tried.length = 0;
    answer = (k) => (tried.push(k), k === 'k1' ? new ApiError(500, { error: 'internal' }) : null);
    for (let i = 0; i < 2; i++) await flushPendingComments('v1');
    expect(tried).toEqual(['k1', 'k2', 'k1']);
  });
  describe('L2: a refusal that came after a try whose answer was lost', () => {
    const DAY = 24 * 3600_000;
    const replay = (status: number, error: string) => Object.assign(new ApiError(status, { error, message_pt: 'Não.' }), { replay: true });
    it.each([[401, 'token_expired'], [429, 'rate_limited']])('%s: it may have arrived, so its author is asked a day later', async (status, code) => {
      holder = { v1: A };
      answer = () => replay(status, code);
      await commentOp('v1', 'n1', 'comment.add', { body: 'x' }, 'k1');
      expect(pendingFor('v1', 'n1')[0].out).toBeGreaterThan(0);
      answer = () => null;
      later(DAY);
      expect(await flushPendingComments('v1')).toBe(0);
      expect(pendingFor('v1', 'n1')[0].maybe).toBe(true);
    });
    it('404 of a note no longer seen: kept with its key and the reason, not given back as if it had not gone', async () => {
      holder = { v1: A };
      answer = () => replay(404, 'not_found');
      expect(await commentOp('v1', 'n1', 'comment.add', { body: 'x' }, 'k1')).toMatchObject({ ok: false, pending: true, message: 'Não.' });
      expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ key: 'k1', error: 'Não.', out: expect.any(Number) })]);
      let went = '';
      answer = (k) => ((went = k), null);
      expect(await retryPendingComment('v1', 'n1', 'k1')).toBe(1);
      expect(went).toBe('k1');
    });
    it('the same on a later run: "tentar de novo" does not make it one that never left', async () => {
      holder = { v1: A };
      answer = () => new ApiError(502, { error: 'unknown' });
      await commentOp('v1', 'n1', 'comment.add', { body: 'x' }, 'k1');
      answer = () => new ApiError(404, { error: 'not_found', message_pt: 'Não.' });
      await flushPendingComments('v1');
      expect(left()).toEqual([['k1', 'Não.']]);
      answer = () => null;
      later(DAY);
      expect(await retryPendingComment('v1', 'n1', 'k1')).toBe(0);
      expect(pendingFor('v1', 'n1')[0].maybe).toBe(true);
      expect(await retryPendingComment('v1', 'n1', 'k1')).toBe(1); // asked: now it goes
    });
  });
  it('L3: the key was used for another request: "tentar de novo" goes with a new one', async () => {
    holder = { v1: A };
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'x' }, at: Date.now() });
    const keys: string[] = [];
    answer = (k) => (keys.push(k), k === 'k1' ? new ApiError(422, { error: 'idempotency_mismatch' }) : null);
    await flushPendingComments('v1');
    const [p] = pendingFor('v1', 'n1');
    expect(p.maybe).toBe(true);
    expect(await flushPendingComments('v1')).toBe(0); // only when asked
    expect(await retryPendingComment('v1', 'n1', p.key)).toBe(1);
    expect(keys).toHaveLength(2);
    expect(keys[1]).not.toBe('k1');
    expect(left()).toEqual([]);
  });
  it('L6: an answer without any result is not a failure of the server on this comment', async () => {
    holder = { v1: A };
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'x' }, at: Date.now() });
    const { ops } = await import('../api.ts');
    vi.mocked(ops).mockResolvedValueOnce({ results: [] } as never).mockResolvedValueOnce({} as never);
    for (let i = 0; i < 2; i++) expect(await flushPendingComments('v1')).toBe(0);
    expect(pendingFor('v1', 'n1')[0]).toMatchObject({ key: 'k1' });
    expect(pendingFor('v1', 'n1')[0].tries).toBeUndefined();
    expect(left()).toEqual([['k1', undefined]]);
  });
  it('M1: the book passes on while an old one is looked for: the note is not judged with the other account\'s name', async () => {
    holder = { v1: A };
    const old = Date.now() - 2 * 24 * 3600_000;
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'x' }, at: old });
    const wall = new Date(old).toISOString().slice(0, 16).replace('T', ' ');
    listed = () => ((holder = { v1: B }), { ok: true, result: { threads: [{ root: { id: 'c1', author: 'ana', agent: false, at: wall, body: 'x' }, replies: [] }] } });
    expect(await flushPendingComments('v1')).toBe(0);
    expect(idsOf(A, 'v1')).toEqual([]);
    holder = { v1: A };
    expect(left()).toEqual([['k1', undefined]]);
  });
  it('L8: the note cannot be read to look for it: its author is asked, it was not refused', async () => {
    holder = { v1: A };
    addPending(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'x' }, at: Date.now() - 2 * 24 * 3600_000 });
    listed = () => ({ ok: false, error: { code: 'not_found', message_pt: 'Nota não encontrada.' } });
    expect(await flushPendingComments('v1')).toBe(0);
    expect(pendingFor('v1', 'n1')).toEqual([expect.objectContaining({ maybe: true, error: expect.stringContaining('não dá para ler a nota') })]);
  });
  it('a proxy without its server is nobody\'s fault: the order stays', async () => {
    holder = { v1: A };
    three();
    answer = () => new ApiError(502, { error: 'unknown' });
    for (let i = 0; i < 5; i++) await flushPendingComments('v1');
    expect(toasts.list).toEqual([]);
    answer = () => null;
    await flushPendingComments('v1');
    expect(bodies()).toEqual(['k1', 'k2', 'k3']);
  });
  it('the ids of posted comments are kept only while an equal one could ask', async () => {
    holder = { v1: A };
    posted = () => 'c1';
    await commentOp('v1', 'n1', 'comment.add', { body: 'x' });
    expect(idsOf(A, 'v1').map((x) => x.id)).toEqual(['c1']);
    addPending(A, 'v1', 'n1', { key: 'w', op: 'comment.add', args: { body: 'x' }, at: Date.now(), out: Date.now(), error: 'x' });
    later(DAY);
    posted = () => 'c2';
    await commentOp('v1', 'n2', 'comment.add', { body: 'y' });
    expect(idsOf(A, 'v1').map((x) => x.id)).toEqual(['c1', 'c2']);
    dropPending(A, 'v1', 'n1', 'w');
    posted = () => 'c3';
    later(DAY);
    await commentOp('v1', 'n2', 'comment.add', { body: 'y' });
    expect(idsOf(A, 'v1').map((x) => x.id)).toEqual(['c3']);
  });
});
