// @vitest-environment jsdom
//
// Comments written offline, from the note (H1): a session that ended does
// not cost any of them, they go once after signing in again, and a refused
// one stays in front of its author with something to do about it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const net = vi.hoisted(() => ({ ops: vi.fn() }));
vi.mock('../../lib/api.ts', async (orig) => ({ ...(await orig<object>()), ops: net.ops }));

import ConversationLine from './ConversationLine.svelte';
import './ConversationSheet.svelte';
import '../../lib/projects2/comments-client.ts';
import '../../lib/forget-book.ts';
import { accounts } from '../../lib/accounts.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { addPending, pendingOf } from '../../lib/conv-local.ts';
import { offline } from '../../lib/offline.svelte.ts';
import { scopeKey } from '../../lib/offline-store.ts';
import { SyncCoordinator } from '../../lib/sync.svelte.ts';
import { ApiError } from '../../lib/types.ts';

const EP = Element.prototype as any;
EP.animate = () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null });
EP.getAnimations ??= () => [];
EP.scrollIntoView ??= () => {};

const ANA = 'https://a.example#ana';
const SA = scopeKey('https://a.example', 'u-ana');
const signIn = () => accounts.add({ server_url: 'https://a.example', username: 'ana', user_id: 'u-ana', display_name: 'Ana', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
const stored = () => pendingOf(SA, 'v1', 'n1').map((p) => p.args.body);
const bodies = () => net.ops.mock.calls.map((c) => c[1][0]).filter((o) => o.op !== 'comment.list').map((o) => o.args.body);
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 5));
  }
  flushSync();
}

let cmp: Record<string, any> | null = null;
let root: HTMLElement;
const q = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
async function open(noteID = 'n1'): Promise<void> {
  root = document.body.appendChild(document.createElement('div'));
  cmp = mount(ConversationLine, { target: root, props: { vaultID: 'v1', noteID, body: '# Nota', me: 'ana', readOnly: false } });
  await settle();
}

beforeEach(async () => {
  localStorage.clear();
  net.ops.mockReset();
  await signIn();
  books.addCreated({ id: 'v1', name: 'L', slug: 'l', created_by: 'ana', created_at: '', owner_user_id: 'u-ana' }, ANA);
  ['um', 'dois', 'três'].forEach((body, at) => addPending(SA, 'v1', 'n1', { key: 'k' + at, op: 'comment.add', args: { body }, at }));
});
afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  root.remove();
  books.clear();
  for (const a of [...accounts.list]) await accounts.forget(a.key);
});

describe('comments written offline', () => {
  it('a 401 on the flush leaves all three; after signing in again they go once', async () => {
    net.ops.mockImplementation(async () => {
      accounts.markNeedsLogin(ANA, 'expirou');
      throw new ApiError(401, { error: 'token_expired' });
    });
    await open();
    expect(bodies()).toEqual(['um']);
    expect(stored()).toEqual(['um', 'dois', 'três']);
    expect(q('conv-line')!.textContent).toContain('3 pendentes');
    net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
    await signIn();
    await settle();
    expect(stored()).toEqual([]);
    window.dispatchEvent(new Event('online')); // once: nothing is left to send
    await settle();
    expect(bodies()).toEqual(['um', 'dois', 'três']);
  });

  it('M1: written on one note, it goes on reconnect with another note open, or none', async () => {
    const sync = new SyncCoordinator({ headless: true, feedFactory: () => ({ start() {}, stop() {}, retryNow() {} }) as never });
    sync.start();
    try {
      for (const next of ['n2', null]) {
        net.ops.mockReset().mockRejectedValue(new ApiError(0, { error: 'network_error' }));
        vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
        await accounts.client(ANA).me().catch(() => {});
        await open('n1');
        expect(stored()).toHaveLength(next ? 3 : 1);
        unmount(cmp!);
        cmp = null;
        root.remove();
        if (next) await open(next); // another note in front, then none
        net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
        vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { headers: { 'content-type': 'application/json' } })));
        await accounts.client(ANA).me(); // any answer of its server
        await vi.waitFor(() => expect(stored()).toEqual([]));
        expect(bodies()).toEqual(next ? ['um', 'dois', 'três'] : ['de novo']);
        if (cmp) unmount(cmp);
        cmp = null;
        root.remove();
        addPending(SA, 'v1', 'n1', { key: 'k9', op: 'comment.add', args: { body: 'de novo' }, at: 9 });
      }
    } finally {
      sync.stop();
      accounts.setHooks({}); // the sign-out below would wipe in the next test
      vi.unstubAllGlobals();
    }
  });

  it('M1: the line in front hears that its comments went', async () => {
    net.ops.mockRejectedValue(new ApiError(503, { error: 'unknown' }));
    await open();
    expect(q('conv-line')!.textContent).toContain('3 pendentes');
    net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
    offline.sendWaiting(accounts.get(ANA)!);
    await vi.waitFor(() => expect(q('conv-line')!.textContent).not.toContain('pendente'));
  });

  it('while the server says "not now" it asks again by itself', async () => {
    net.ops.mockRejectedValue(new ApiError(503, { error: 'unknown' }));
    await open();
    expect(stored()).toHaveLength(3);
    unmount(cmp!);
    root.remove();
    vi.useFakeTimers();
    try {
      root = document.body.appendChild(document.createElement('div'));
      cmp = mount(ConversationLine, { target: root, props: { vaultID: 'v1', noteID: 'n1', body: '# Nota', me: 'ana', readOnly: false } });
      await vi.advanceTimersByTimeAsync(100);
      net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
      await vi.advanceTimersByTimeAsync(30_000);
    } finally {
      vi.useRealTimers();
    }
    expect(stored()).toEqual([]);
  });

  it('refused: its author sees why, copies, tries again, discards; the focus stays in the sheet', async () => {
    net.ops.mockRejectedValue(new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' }));
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    try {
      await open();
      expect(stored()).toHaveLength(3);
      expect(q('conv-line')!.textContent).toContain('3 não enviados');
      q('conv-line')!.click();
      await settle();
      const rows = () => [...root.querySelectorAll('[data-testid="conv-refused"]')].map((r) => r.textContent ?? '');
      expect(rows()).toHaveLength(3);
      expect(rows()[0]).toMatch(/um.*Sem permissão\./s);
      q('conv-copy')!.click();
      expect(writeText).toHaveBeenCalledWith('um');
      net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
      const retry = q('conv-retry')!;
      retry.focus();
      // Enter on the button is the button's, not the list's.
      const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
      retry.dispatchEvent(enter);
      expect(enter.defaultPrevented).toBe(false);
      retry.click();
      await settle();
      expect(bodies()).toEqual(['um']);
      expect(stored()).toEqual(['dois', 'três']);
      q('conv-discard')!.focus();
      q('conv-discard')!.click();
      await settle();
      expect(stored()).toEqual(['três']);
      expect(q('conv-sheet')!.contains(document.activeElement)).toBe(true);
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it('refused because its note is gone: listed in the conversations of another note of the book', async () => {
    net.ops.mockRejectedValue(new ApiError(404, { error: 'not_found', message_pt: 'Nota não encontrada.' }));
    await open();
    unmount(cmp!);
    root.remove();
    await open('n2');
    q('conv-line')!.click();
    await settle();
    expect(q('conv-refused')!.textContent).toContain('de outra nota');
    expect(q('conv-refused')!.textContent).toContain('Nota não encontrada.');
  });
});
