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
import { write } from './p2api.ts';
import { modelOf } from './p2book.ts';
import { addPending, dropPending, loadPending, newPending } from './pending.ts';
import { ProjectsStore2 } from './store.svelte.ts';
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

  it('B: a new capture answered by a page (200) is not reported as created', async () => {
    dropPending(A, 'v1', loadPending(A, 'v1')[0].key);
    net.ops.mockResolvedValue({ results: [] });
    const s = store();
    const r = await s.capture('novo');
    expect(creates()).toHaveLength(1);
    expect(toasts.list.map((x) => x.text).join()).not.toMatch(/criad/i);
    expect(r).toEqual({ ok: false, error: expect.any(String) });
    expect(s.rows).toEqual([]);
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
