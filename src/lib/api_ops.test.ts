// The operations executor client (SPEC-OPS §10, §12; server/docs/OPS.md):
// one ULID per user action reused by retries, the flat whole-request
// error envelope, 207 partial results, changeset revert.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as api from './api.ts';
import { ApiError } from './types.ts';
import { ulid } from './ops-wire.ts';
import { neverRan } from './refusal.ts';

const BASE = 'https://lumi.test';
const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: `status ${status}`,
    headers: { get: (k: string) => (k.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => body,
  } as unknown as Response;
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const toggle = { op: 'task.toggle', note: 'inbox', args: { task: { h: '9be1c2d0', n: 0 }, checked: true } };

describe('ulid', () => {
  it('is 26 Crockford base-32 chars with the time first', () => {
    const id = ulid(1_700_000_000_000, () => new Uint8Array(10).fill(255));
    expect(id).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(id.slice(10)).toBe('Z'.repeat(16));
    expect(ulid(1_700_000_000_001) > ulid(1_700_000_000_000, () => new Uint8Array(10).fill(255)).slice(0, 10)).toBe(true);
    expect(ulid()).not.toBe(ulid());
  });
});

describe('POST /api/vaults/:vault/ops', () => {
  it('sends the request of §10.1 and reads a 200', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { changeset_id: 'cs_1', results: [{ ok: true, op: 'task.toggle', note: 'inbox', result: { checked: true } }] }));
    const r = await api.createClient(BASE, () => 'tok').ops('v1', { idempotency_key: 'K1', ops: [toggle] });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/vaults/v1/ops`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ idempotency_key: 'K1', ops: [toggle] });
    expect(init.headers['X-Lumi-Token']).toBe('tok');
    expect(r.changeset_id).toBe('cs_1');
    expect(r.partial).toBe(false);
  });

  it('retries a network failure and a 503 with the same idempotency key', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(503, { error: 'crdt_unavailable', message_pt: 'Sincronização indisponível.' }))
      .mockResolvedValueOnce(jsonResponse(200, { changeset_id: 'cs_2', results: [{ ok: true, op: 'task.toggle' }] }));
    const r = await api.createClient(BASE).ops('v1', { idempotency_key: 'K2', ops: [toggle] }, { backoffMs: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const keys = fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body).idempotency_key);
    expect(keys).toEqual(['K2', 'K2', 'K2']);
    expect(r.changeset_id).toBe('cs_2');
  });

  it('does not retry a request-level error; the flat envelope is the ApiError', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(409, {
        error: 'stale_address',
        message_pt: 'O alvo mudou desde a última leitura. Leia de novo.',
        details: { fresh: { tasks: [] } },
        results: [{ ok: false, op: 'task.toggle', error: { code: 'stale_address', message_pt: 'O alvo mudou desde a última leitura. Leia de novo.' } }],
      }),
    );
    const err = await api.createClient(BASE).ops('v1', { idempotency_key: 'K3', ops: [toggle] }, { backoffMs: 1 }).catch((e) => e);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(409);
    expect(err.code).toBe('stale_address');
    expect(err.detail).toBe('O alvo mudou desde a última leitura. Leia de novo.');
    expect(err.body.details).toEqual({ fresh: { tasks: [] } });
    expect(err.body.results).toHaveLength(1);
  });

  it('429: the pause the server asks for is on the error', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429, headers: { 'content-type': 'application/json', 'Retry-After': '40' } }));
    const err = await api.createClient(BASE).ops('v1', { idempotency_key: 'K4', ops: [toggle] }, { backoffMs: 1 }).catch((e) => e);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(err.retryAfter).toBe(40);
  });

  it('a 207 is partial, with per-op error objects', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(207, {
        changeset_id: 'cs_3',
        results: [
          { ok: true, op: 'task.toggle', note: 'a' },
          { ok: false, op: 'task.toggle', note: 'b', error: { code: 'stale_address', message_pt: 'x', details: { fresh: {} } } },
        ],
      }),
    );
    const r = await api.createClient(BASE).ops('v1', { idempotency_key: 'K4', ops: [toggle, { ...toggle, note: 'b' }] });
    expect(r.partial).toBe(true);
    expect(r.results[1].error?.code).toBe('stale_address');
  });

  it('gives up after the retries and throws the network error', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    const err = await api.createClient(BASE).ops('v1', { idempotency_key: 'K5', ops: [toggle] }, { backoffMs: 1, retries: 2 }).catch((e) => e);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(api.isNetworkError(err)).toBe(true);
  });
});

describe('POST /api/changesets/:id/revert', () => {
  it('reverts a changeset', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { changeset_id: 'cs_9', reverted: 'cs_1', results: [{ ok: true, op: 'task.toggle', note: 'inbox' }] }));
    const r = await api.createClient(BASE).revertChangeset('cs_1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/changesets/cs_1/revert`);
    expect(init.method).toBe('POST');
    expect(r.reverted).toBe('cs_1');
  });
});

describe('L2: an answer that follows a lost one says so', () => {
  const c = (...a: (Response | Error)[]) => new api.ApiClient({ serverUrl: 'https://s', getToken: () => 'tk', fetch: vi.fn(async () => { const x = a.shift()!; if (x instanceof Error) throw x; return x; }) as never });
  const js = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const body = { ops: [] } as never;
  it.each<[string, () => Response | Error]>([
    ['no connection', () => new TypeError('Failed to fetch')],
    ['502', () => js(502, { error: 'unknown' })],
    ['503', () => js(503, { error: 'internal' })],
    ['504', () => js(504, { error: 'unknown' })],
  ])('%s, then a 401 or 404', async (_n, lost) => {
    for (const status of [401, 404]) {
      const e = await c(lost(), js(status, { error: 'not_found' })).ops('v1', body, { backoffMs: 0 }).catch((x) => x);
      expect(e).toMatchObject({ status, replay: true });
      expect(neverRan(e)).toBe(false);
    }
    expect(await c(lost(), js(200, { results: [] })).ops('v1', body, { backoffMs: 0 })).toMatchObject({ replay: true });
  });
  it('the first answer is about this request alone', async () => {
    const e = await c(js(404, { error: 'not_found' })).ops('v1', body, { backoffMs: 0 }).catch((x) => x);
    expect(e.replay).toBeUndefined();
    expect(neverRan(e)).toBe(true);
    expect(await c(js(200, { results: [] })).ops('v1', body)).not.toHaveProperty('replay');
  });
});
