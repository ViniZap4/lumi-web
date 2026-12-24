// @vitest-environment jsdom
//
// Writes a person waits for: a server that never answers gives the page back
// after ANSWER_MS, and is never reported as "not done".

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answered, ANSWER_MS, createClient, isNoAnswer, setClientResolver } from './api.ts';
import { errorMessage } from './error-message.ts';
import { AISettings } from './ai/settings.svelte.ts';
import { setLocale } from './i18n/core.svelte.ts';
import { ApiError } from './types.ts';

/** Never answers, but gives up when it is told to, as fetch does. */
const silent = (signal?: AbortSignal | null) => new Promise<never>((_, no) => signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => void vi.useFakeTimers());
afterEach(async () => {
  vi.useRealTimers();
  await setLocale('pt-BR');
});

it('no answer in time: its own error, in words that do not say it failed', async () => {
  const p = answered((s) => silent(s)).catch((e) => e);
  await vi.advanceTimersByTimeAsync(ANSWER_MS - 1);
  let done = false;
  void p.then(() => (done = true));
  await Promise.resolve();
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  const e = await p;
  expect(isNoAnswer(e)).toBe(true);
  expect(errorMessage(e)).toBe('Sem resposta do servidor. Confira a lista antes de repetir.');
  await setLocale('en');
  expect(errorMessage(e)).toBe('No answer from the server. Check the list before you try again.');
});

it('an answer whose body never ends is no answer either; a refusal in time stays what it is', async () => {
  const stuck = (_: unknown, init?: RequestInit) => Promise.resolve(new Response(new ReadableStream({ start: (c) => init!.signal!.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) }), { status: 200, headers: { 'content-type': 'application/json' } }));
  const c = createClient('https://lumi.example', () => 't', { fetch: stuck as typeof fetch });
  const p = answered((signal) => c.request('/api/x', { method: 'DELETE', signal })).catch((e) => e);
  await vi.advanceTimersByTimeAsync(ANSWER_MS);
  expect(isNoAnswer(await p)).toBe(true);
  const no = new ApiError(409, { error: 'conflict' });
  expect(await answered(() => Promise.reject(no)).catch((e) => e)).toBe(no);
});

it.each([
  ['a token', (s: AISettings) => (s.confirmRevoke = 't1', s.revoke('t1'))],
  ['a consent', (s: AISettings) => s.revokeConsent('c1')],
  ['every consent', (s: AISettings) => (s.confirmErase = true, s.eraseAll())],
] as const)('IA, %s: the question closes, both lists are read again, and the page can send again', async (_n, run) => {
  const token = { id: 't1', active: true, scope: ['read'], revoked_at: null };
  let tokens: unknown[] = [token];
  const seen: string[] = [];
  const f = async (url: string, init: RequestInit = {}) => {
    const line = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    seen.push(line);
    if (init.method === 'DELETE') return silent(init.signal);
    return json(line.endsWith('consents') ? { ai_consents: [{ id: 'c1' }] } : { agent_tokens: tokens });
  };
  const client = createClient('https://lumi.example', () => 't', { fetch: f as unknown as typeof fetch });
  setClientResolver({ forVault: () => client, forAccount: () => client, active: () => client } as never);
  const s = new AISettings({ client: () => client });
  await s.open('a');
  seen.length = 0;
  tokens = [{ ...token, active: false }]; // it was done, only the answer is missing
  const p = run(s);
  await run(s); // locked meanwhile
  expect(seen).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(ANSWER_MS);
  await p;
  await vi.advanceTimersByTimeAsync(0);
  expect([s.sending, s.confirmRevoke, s.confirmErase]).toEqual([false, null, false]);
  expect(s.error).toBe('Sem resposta do servidor. Confira a lista antes de repetir.');
  expect(seen.slice(1).sort()).toEqual(['GET /api/agent-tokens', 'GET /api/ai/consents']);
  expect(s.tokens[0]!.active).toBe(false);
});
