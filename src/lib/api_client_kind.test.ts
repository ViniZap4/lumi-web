// Sign-ins declare the client kind (SPEC-OPS §10.5): the server records
// sessions.client and derives `op:web` for ops run with this session.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as api from './api.ts';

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

const session = { token: 't', expires_at: '2026-12-31T00:00:00Z', user: { id: 'u', username: 'ana' } };

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('client kind at sign-in', () => {
  it('login sends client: "web"', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, session));
    await api.createClient(BASE).login('ana', 'pw');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/auth/login`);
    expect(JSON.parse(init.body)).toEqual({ username: 'ana', password: 'pw', client: 'web' });
  });

  it('register sends client: "web" next to the input', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(201, session));
    await api.createClient(BASE).register({ username: 'ana', password: 'pw', display_name: 'Ana' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/api/auth/register`);
    expect(JSON.parse(init.body)).toEqual({ username: 'ana', password: 'pw', display_name: 'Ana', client: 'web' });
  });
});
