// A list page that never answers ends as a network error, so nothing that
// waits for the list (`notes.idle`) waits for ever.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { ApiClient, ANSWER_MS, isAbortError, isNetworkError } from './api.ts';

const hung = (_u: unknown, init?: RequestInit) =>
  new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
const client = () => new ApiClient({ serverUrl: 'https://lumi.test', getToken: () => 'tk', fetch: hung as typeof fetch });

afterEach(() => vi.useRealTimers());

describe('listNotes', () => {
  it('ends after ANSWER_MS as a network error', async () => {
    vi.useFakeTimers();
    const p = client().listNotes('v1').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(ANSWER_MS);
    expect(isNetworkError(await p)).toBe(true);
  });

  it("the caller's own abort stays an abort", async () => {
    const stop = new AbortController();
    const p = client().listNotes('v1', { signal: stop.signal }).catch((e: unknown) => e);
    stop.abort();
    expect(isAbortError(await p)).toBe(true);
  });
});
