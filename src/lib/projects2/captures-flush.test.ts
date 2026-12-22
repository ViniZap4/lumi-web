// @vitest-environment jsdom
//
// Captures typed offline, on their way (M1, M3): only a refusal of the
// capture itself marks it; any other answer stops the run and keeps them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const net = vi.hoisted(() => ({ ops: vi.fn() }));
vi.mock('../api.ts', async (orig) => ({ ...(await orig<object>()), ops: net.ops }));
vi.mock('./issue-index.ts', async (orig) => ({ ...(await orig<object>()), syncIssueIndex: vi.fn(async () => []), cachedRows: vi.fn(async () => null) }));

import { accounts } from '../accounts.svelte.ts';
import { books } from '../books.svelte.ts';
import { scopeKey } from '../offline-store.ts';
import { ApiError } from '../types.ts';
import { toasts } from '../toasts.svelte.ts';
import { editorSettings } from '../editor-settings.svelte.ts';
import { ANSWER_MS } from '../send-waiting.ts';
import { write } from './p2api.ts';
import { modelOf } from './p2book.ts';
import { addPending, dropPending, loadPending, newPending } from './pending.ts';
import { ProjectsStore2 } from './store.svelte.ts';
import { commentOp, flushPendingComments } from './comments-client.ts';
import { addPending as addComment, pendingOf } from '../conv-local.ts';
import '../forget-book.ts';

const ANA = 'https://a.example#ana';
const A = scopeKey('https://a.example', 'u-ana');
const ok = { changeset_id: 'c', results: [{ ok: true, result: { path: 'x.md', key: 'X-1' } }] };
const store = () => {
  const s = new ProjectsStore2('v1', 'P/project.md', 'me');
  s.model = modelOf(null, 'v1');
  return s;
};
const lines = () => loadPending(A, 'v1').map((p) => [p.line, p.error]);
const creates = () => net.ops.mock.calls.filter((c) => c[1][0].op === 'issue.create');

beforeEach(async () => {
  localStorage.clear();
  net.ops.mockReset();
  toasts.list = [];
  await accounts.add({ server_url: 'https://a.example', username: 'ana', user_id: 'u-ana', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
  books.addCreated({ id: 'v1', name: 'L', slug: 'l', created_by: 'ana', created_at: '', owner_user_id: 'u-ana' }, ANA);
  for (const l of ['um', 'dois', 'três']) addPending(A, 'v1', newPending(l, { title: l }));
});
afterEach(async () => {
  vi.restoreAllMocks();
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
});

describe('captures on their way', () => {
  it.each([
    ['401', new ApiError(401, { error: 'token_expired' })],
    ['429', new ApiError(429, { error: 'rate_limited' })],
    ['500', new ApiError(500, { error: 'internal' })],
    ['a page of a proxy', new ApiError(403, { error: 'unknown' })],
    ['no connection', new ApiError(0, { error: 'network_error' })],
    ['a 200 that is not JSON: a page of a proxy', { results: [] }],
    ['an error result that is the server\'s', { results: [{ ok: false, error: { code: 'internal', message_pt: '' } }] }],
  ])('%s: the run stops, none is marked, and they go once later', async (_n, a) => {
    if (a instanceof ApiError) net.ops.mockRejectedValue(a);
    else net.ops.mockResolvedValue(a);
    const s = store();
    await s.flush();
    expect(creates()).toHaveLength(1);
    expect(lines()).toEqual([['um', undefined], ['dois', undefined], ['três', undefined]]);
    net.ops.mockReset().mockResolvedValue(ok);
    await s.flush();
    await s.flush();
    expect(creates().map((c) => c[1][0].args.title)).toEqual(['um', 'dois', 'três']);
    expect(lines()).toEqual([]);
  });

  it('a refused one stays with the reason, the others go; "tentar de novo" sends it with its key', async () => {
    net.ops.mockImplementation(async (_v: string, [o]: { args: { title?: string } }[]) => {
      if (o.args.title === 'dois') throw new ApiError(422, { error: 'invalid_args', message_pt: 'Argumentos inválidos.' });
      return ok;
    });
    const s = store();
    await s.flush();
    expect(lines()).toEqual([['dois', 'Argumentos inválidos.']]);
    expect(s.waiting).toBe(false);
    const { key } = loadPending(A, 'v1')[0];
    net.ops.mockReset().mockResolvedValue(ok);
    await s.flush();
    expect(creates()).toEqual([]);
    await s.retryPending(key);
    expect(creates().map((c) => c[2].key)).toEqual([key]);
    expect(lines()).toEqual([]);
  });

  it('one another tab sent, or its author dropped, while the last was on its way is not sent', async () => {
    const [, second] = loadPending(A, 'v1');
    net.ops.mockImplementation(async () => (dropPending(A, 'v1', second.key), ok));
    await store().flush();
    expect(creates().map((c) => c[1][0].args.title)).toEqual(['um', 'três']);
  });

  const DAY = 24 * 3600 * 1000;
  const later = (ms: number) => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => now + ms);
  };
  const none = () => loadPending(A, 'v1').forEach((p) => dropPending(A, 'v1', p.key));

  it.each([
    ['500', new ApiError(500, { error: 'internal' })],
    ['502 of a proxy', new ApiError(502, { error: 'unknown' })],
    ['429', new ApiError(429, { error: 'rate_limited' })],
    ['no connection', new ApiError(0, { error: 'network_error' })],
  ])('C: a new capture answered %s stays, and goes again as the same request', async (_n, e) => {
    none();
    const link = editorSettings.value.linkFormat;
    net.ops.mockRejectedValue(e);
    const s = store();
    expect(await s.capture('novo')).toEqual({ ok: true });
    expect(s.pending.map((p) => p.line)).toEqual(['novo']);
    const [first] = creates();
    editorSettings.value.linkFormat = link === 'wiki' ? 'markdown' : 'wiki';
    net.ops.mockReset().mockResolvedValue(ok);
    await s.flush();
    editorSettings.value.linkFormat = link;
    const [again] = creates();
    expect(again[1]).toEqual(first[1]);
    expect(again[2]).toMatchObject({ key: first[2].key, linkStyle: first[2].linkStyle });
    expect(lines()).toEqual([]);
  });

  it('C: a refused new one goes back to the capture line; with its view gone it stays, with the reason', async () => {
    none();
    net.ops.mockRejectedValue(new ApiError(422, { error: 'invalid_args', message_pt: 'Argumentos inválidos.' }));
    expect(await store().capture('novo')).toEqual({ ok: false, error: 'Argumentos inválidos.' });
    expect(lines()).toEqual([]);
    const s = store();
    const op = s.capture('novo');
    s.destroy();
    await op;
    expect(lines()).toEqual([['novo', 'Argumentos inválidos.']]);
  });

  it('C: kept before it goes, not shown nor sent twice meanwhile', async () => {
    none();
    let done!: (r: unknown) => void;
    net.ops.mockImplementation(() => new Promise((r) => (done = r)));
    const s = store();
    const op = s.capture('novo');
    expect(lines()).toEqual([['novo', undefined]]);
    expect(s.pending).toEqual([]);
    await s.flush();
    await vi.waitFor(() => expect(creates()).toHaveLength(1));
    net.ops.mockResolvedValue({ results: [] });
    done(ok);
    expect(await op).toMatchObject({ ok: true, path: 'x.md' });
    expect(lines()).toEqual([]);
  });

  it('C: 23 h after its answer was lost it is not created again: its author decides', async () => {
    none();
    const s = store();
    net.ops.mockRejectedValue(new ApiError(502, { error: 'unknown' }));
    await s.capture('novo');
    net.ops.mockReset().mockResolvedValue(ok);
    later(DAY);
    await s.flush();
    expect(creates()).toEqual([]);
    expect(s.pending).toEqual([expect.objectContaining({ maybe: true, error: expect.stringContaining('pode já ter sido criada') })]);
    await s.flush();
    expect(creates()).toEqual([]);
    await s.retryPending(s.pending[0].key);
    expect(creates()).toHaveLength(1);
    expect(lines()).toEqual([]);
  });

  it('C: one that never left this device is created at any age', async () => {
    none();
    vi.stubGlobal('navigator', { onLine: false });
    net.ops.mockRejectedValue(new ApiError(0, { error: 'network_error' }));
    const s = store();
    await s.capture('novo');
    vi.unstubAllGlobals();
    net.ops.mockReset().mockResolvedValue(ok);
    later(3 * DAY);
    await s.flush();
    expect(creates()).toHaveLength(1);
    expect(lines()).toEqual([]);
  });

  it('D: a capture that hangs is given up after 30 s, kept, and the rest goes later', async () => {
    vi.useFakeTimers({ now: Date.now() });
    try {
      net.ops.mockImplementation((_v: string, _c: unknown, o: { signal: AbortSignal }) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason))));
      const s = store();
      const run = s.flush();
      await vi.advanceTimersByTimeAsync(ANSWER_MS);
      await run;
      expect(creates()).toHaveLength(1);
      expect(lines()).toHaveLength(3);
      net.ops.mockReset().mockResolvedValue(ok);
      await s.flush();
      expect(lines()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('D: one the server always fails on goes after the others', async () => {
    net.ops.mockImplementation(async (_v: string, [o]: { args: { title?: string } }[]) => {
      if (o.args.title === 'um') throw new ApiError(500, { error: 'internal' });
      return ok;
    });
    const s = store();
    for (let i = 0; i < 3; i++) await s.flush();
    expect(lines()).toHaveLength(3);
    expect(toasts.list.map((x) => x.text).join()).toContain('falha com esta captura');
    await s.flush();
    expect(lines()).toEqual([['um', undefined]]);
  });

  it('L2: a refusal after a lost answer keeps the capture, its key and the reason', async () => {
    none();
    net.ops.mockRejectedValue(Object.assign(new ApiError(404, { error: 'not_found', message_pt: 'Não.' }), { replay: true }));
    const s = store();
    expect(await s.capture('novo')).toEqual({ ok: true });
    expect(s.pending).toEqual([expect.objectContaining({ line: 'novo', error: expect.any(String), out: expect.any(Number) })]);
    expect(s.pending[0].out).toBeGreaterThan(0);
    expect(toasts.list).toHaveLength(1);
    none();
    // The same when the refusal is of the operation, in an accepted request.
    net.ops.mockReset().mockResolvedValue({ replay: true, results: [{ ok: false, error: { code: 'not_found', message_pt: 'Não.' } }] });
    expect(await s.capture('novo')).toEqual({ ok: true });
    expect(s.pending[0].out).toBeGreaterThan(0);
    none();
    net.ops.mockReset().mockResolvedValue({ replay: true, results: [{ ok: false, error: { code: 'not_found', message_pt: 'Não.' } }] });
    expect(await commentOp('v1', 'n1', 'comment.add', { body: 'x' }, 'k1')).toMatchObject({ pending: true });
    expect(pendingOf(A, 'v1', 'n1')[0].out).toBeGreaterThan(0);
  });

  it.each(['revoked', 'ended'])('L4: the book is gone (%s): a capture typed there is not stored', async (how) => {
    none();
    localStorage.clear();
    if (how === 'revoked') books.markRevoked('v1', ANA, 'removed');
    else books.endAccount(ANA);
    net.ops.mockRejectedValue(new ApiError(0, { error: 'network_error' }));
    expect(await store().capture('segredo')).toMatchObject({ ok: false, error: expect.any(String) });
    expect(Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join()).not.toContain('segredo');
    books.clearRevoked('v1');
  });

  describe('L7: the server was out of reach already', () => {
    const server = (up: boolean) => vi.stubGlobal('fetch', vi.fn(async () => { if (!up) throw new TypeError('Failed to fetch'); return new Response('{}', { headers: { 'content-type': 'application/json' } }); }));
    afterEach(() => void vi.unstubAllGlobals());
    it('nothing is sent until it answers a read; days later all go, and nobody is asked', async () => {
      none();
      net.ops.mockResolvedValue(ok);
      server(false);
      await accounts.client(ANA).me().catch(() => {});
      const s = store();
      expect(await s.capture('novo')).toEqual({ ok: true });
      expect(await commentOp('v1', 'n1', 'comment.add', { body: 'x' }, 'k1')).toMatchObject({ pending: true });
      await s.flush();
      await flushPendingComments('v1');
      expect(net.ops.mock.calls.filter((c) => /create|add/.test(c[1][0].op))).toEqual([]);
      expect([loadPending(A, 'v1')[0].out, pendingOf(A, 'v1', 'n1')[0].out]).toEqual([0, 0]);
      later(3 * DAY);
      server(true);
      await s.flush();
      await flushPendingComments('v1');
      expect(lines()).toEqual([]);
      expect(pendingOf(A, 'v1', 'n1')).toEqual([]);
    });
    it.each(['first comment', 'waiting comment', 'first capture', 'waiting capture'])('M1: the book passes to another account while the server is asked (%s): nothing goes, it stays with its author', async (what) => {
      none();
      net.ops.mockResolvedValue(ok);
      const BIA = 'https://b.example#bia';
      await accounts.add({ server_url: 'https://b.example', username: 'bia', user_id: 'u-bia', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
      accounts.silent.add(ANA);
      let yes!: (up: boolean) => void;
      const asked = vi.spyOn(accounts, 'answers').mockImplementation(() => new Promise((r) => (yes = r)));
      if (what === 'waiting comment') addComment(A, 'v1', 'n1', { key: 'k1', op: 'comment.add', args: { body: 'de A' }, at: Date.now(), out: 0 });
      if (what === 'waiting capture') addPending(A, 'v1', { ...newPending('de A', {}), out: 0 });
      const s = store();
      const run = {
        'first comment': () => commentOp('v1', 'n1', 'comment.add', { body: 'de A' }, 'k1'),
        'waiting comment': () => flushPendingComments('v1'),
        'first capture': () => s.capture('de A'),
        'waiting capture': () => s.flush(),
      }[what]!();
      await vi.waitFor(() => expect(asked).toHaveBeenCalled());
      books.switchServer(books.bookForVault('v1')!.id, { server_url: 'https://b.example', account: 'bia', federation_role: null });
      expect(books.accountKeyOf(books.bookForVault('v1')!)).toBe(BIA);
      yes(true);
      await run;
      expect(net.ops.mock.calls.filter((c) => /create|add/.test(c[1][0].op))).toEqual([]);
      expect([...loadPending(A, 'v1').map((p) => [p.line, p.out]), ...pendingOf(A, 'v1', 'n1').map((p) => [p.args.body, p.out])]).toEqual([['de A', 0]]);
      const B = scopeKey('https://b.example', 'u-bia');
      expect([...loadPending(B, 'v1'), ...pendingOf(B, 'v1', 'n1')]).toEqual([]);
    });
    it('it went down with the request on its way: that one may have arrived', async () => {
      none();
      net.ops.mockRejectedValue(new ApiError(0, { error: 'network_error' }));
      await store().capture('novo');
      expect(loadPending(A, 'v1')[0].out).toBeGreaterThan(0);
    });
    it('no account for the book: nothing left', async () => {
      none();
      net.ops.mockRejectedValue(new ApiError(0, { error: 'no_account' }));
      await store().capture('novo');
      expect(loadPending(A, 'v1')[0].out).toBe(0);
    });
    it('kept by an older version, without a date of leaving: still asked', async () => {
      none();
      addPending(A, 'v1', { key: 'old', line: 'velha', args: {}, at: Date.now() - 2 * DAY } as never);
      net.ops.mockResolvedValue(ok);
      await store().flush();
      expect(creates()).toEqual([]);
      expect(loadPending(A, 'v1')[0].maybe).toBe(true);
    });
  });

  it('B: a new capture answered by a page (200) is not reported as created', async () => {
    none();
    net.ops.mockResolvedValue({ results: [] });
    const s = store();
    const r = await s.capture('novo');
    expect(creates()).toHaveLength(1);
    expect(toasts.list.map((x) => x.text).join()).not.toMatch(/criad/i);
    expect(r).toEqual({ ok: true });
    expect(s.rows).toEqual([]);
    expect(lines()).toEqual([['novo', undefined]]);
  });

  it('B: a request of two ops needs two answers', async () => {
    net.ops.mockResolvedValue(ok);
    const call = { op: 'issue.create', args: {} };
    await expect(write('v1', [call, call])).rejects.toMatchObject({ code: 'empty', refused: false });
    await expect(write('v1', [call])).resolves.toMatchObject({ changeset: 'c' });
  });

  it('they wait for someone signed in', () => {
    const s = store();
    expect(s.waiting).toBe(true);
    accounts.markNeedsLogin(ANA, 'expirou');
    expect(s.waiting).toBe(false);
  });
});
