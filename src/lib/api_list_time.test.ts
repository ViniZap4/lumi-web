// A list page that never answers ends as a network error, so nothing that
// waits for the list (`notes.idle`) waits for ever.

import { describe, it, expect, vi, afterEach } from 'vitest';
import { ApiClient, ANSWER_MS, PAGE_MS, PAGE_TRIES, isAbortError, isNetworkError } from './api.ts';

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

  /** A body that arrives in `parts`, one every `gap` ms, then hangs if `stall`. */
  const slow = (body: string, parts: number, gap: number, stall = false) => async (_u: unknown, init?: RequestInit) => {
    const bytes = new TextEncoder().encode(body);
    const size = Math.ceil(bytes.length / parts);
    return new Response(new ReadableStream({
      async start(c) {
        init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
        for (let i = 0; i < parts; i++) {
          await new Promise((r) => setTimeout(r, gap));
          if (init?.signal?.aborted) return;
          c.enqueue(bytes.slice(i * size, (i + 1) * size)); // cuts characters in half too
        }
        if (!stall) c.close();
      },
    }), { headers: { 'content-type': 'application/json' } });
  };
  const using = (f: unknown) => new ApiClient({ serverUrl: 'https://lumi.test', getToken: () => 'tk', fetch: f as typeof fetch });
  const BODY = JSON.stringify({ notes: [{ id: 'n1', path: 'ação.md', title: 'Ação é' }], limit: 200, offset: 0 });

  it('a page that keeps arriving is not cut, however long it takes', async () => {
    vi.useFakeTimers();
    const p = using(slow(BODY, 15, ANSWER_MS / 2)).listNotes('v1');
    await vi.advanceTimersByTimeAsync(ANSWER_MS * 8);
    expect((await p).notes[0].title).toBe('Ação é');
  });

  it('a page that stops arriving ends ANSWER_MS after its last byte', async () => {
    vi.useFakeTimers();
    let ended = false;
    const p = using(slow(BODY, 2, 1000, true)).listNotes('v1').catch((e: unknown) => ((ended = true), e));
    await vi.advanceTimersByTimeAsync(ANSWER_MS + 1000);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(isNetworkError(await p)).toBe(true);
  });

  it('only the page that failed is asked for again, a few times; the first page is not', async () => {
    vi.useFakeTimers();
    const asked: string[] = [];
    let fails = 1;
    const c = using(async (u: string) => {
      const offset = new URL(u).searchParams.get('offset') ?? '0';
      asked.push(offset);
      if (offset === '400' && fails-- > 0) throw new TypeError('Failed to fetch');
      return new Response(BODY, { headers: { 'content-type': 'application/json' } });
    });
    const wave = Promise.all([200, 400, 600].map((offset) => c.listNotes('v1', { limit: 200, offset })));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await wave).toHaveLength(3);
    expect(asked).toEqual(['200', '400', '600', '400']);

    for (const [offset, times] of [[400, PAGE_TRIES], [0, 1]]) {
      const down = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
      const p = using(down).listNotes('v1', { offset }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(isNetworkError(await p)).toBe(true);
      expect(down).toHaveBeenCalledTimes(times);
    }
  });

  it('a page that trickles for ever ends after PAGE_MS and is not asked for again', async () => {
    vi.useFakeTimers();
    let ended = false;
    const f = vi.fn(slow('x'.repeat(1000), 1000, 10_000));
    const p = using(f).listNotes('v1', { offset: 200 }).catch((e: unknown) => ((ended = true), e));
    await vi.advanceTimersByTimeAsync(PAGE_MS - 1);
    expect(ended).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(isNetworkError(await p)).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('a page whose caller left is not asked for again', async () => {
    vi.useFakeTimers();
    const stop = new AbortController();
    const f = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const p = using(f).listNotes('v1', { offset: 200, signal: stop.signal }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(100);
    stop.abort();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toBeInstanceOf(Error);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('what a live note asks for', () => {
  const calls: [string, (c: ApiClient) => Promise<unknown>][] = [
    ['snapshot', (c) => c.getNoteSnapshot('v1', 'n1')],
    ['state-vector', (c) => c.getNoteStateVector('v1', 'n1')],
    ['ws-ticket', (c) => c.createNoteWsTicket('v1', 'n1')],
    ['the note', (c) => c.getNote('v1', 'n1')],
    ['me', (c) => c.me()],
  ];

  it.each(calls)('%s: a network error after 15 s without an answer', async (_n, call) => {
    vi.useFakeTimers();
    let e: unknown;
    void call(client()).catch((x: unknown) => (e = x));
    await vi.advanceTimersByTimeAsync(14_900);
    expect(e).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(isNetworkError(e)).toBe(true);
  });

  it('a "not found" whose text never arrives is not an answer', async () => {
    vi.useFakeTimers();
    const f = async (_u: unknown, init?: RequestInit) =>
      new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) }), { status: 404, headers: { 'content-type': 'application/json' } });
    const p = new ApiClient({ serverUrl: 'https://lumi.test', getToken: () => 'tk', fetch: f as typeof fetch }).createNoteWsTicket('v1', 'n1').catch((x: unknown) => x);
    await vi.advanceTimersByTimeAsync(15_100);
    expect(isNetworkError(await p)).toBe(true);
  });

  it('a long note over a slow line is not cut while it arrives', async () => {
    vi.useFakeTimers();
    const bytes = new TextEncoder().encode(JSON.stringify({ text: 'x'.repeat(100) }));
    const f = async () => new Response(new ReadableStream({
      async start(c) {
        for (const b of bytes) {
          await new Promise((r) => setTimeout(r, 1000));
          c.enqueue(new Uint8Array([b]));
        }
        c.close();
      },
    }), { headers: { 'content-type': 'application/json' } });
    const p = new ApiClient({ serverUrl: 'https://lumi.test', getToken: () => 'tk', fetch: f as typeof fetch }).getNoteSnapshot('v1', 'n1');
    await vi.advanceTimersByTimeAsync(bytes.length * 1000 + 100);
    expect((await p).text).toHaveLength(100);
  });
});
