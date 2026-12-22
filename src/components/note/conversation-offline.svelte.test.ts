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
import './WaitingComment.svelte';
import { flushPendingComments } from '../../lib/projects2/comments-client.ts';
import '../../lib/forget-book.ts';
import { accounts } from '../../lib/accounts.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { addPending, draftOf, pendingOf, saveDraft } from '../../lib/conv-local.ts';
import '../../lib/editor-boot.ts';
import { sayWaiting } from '../../lib/send-waiting.ts';
import { toasts } from '../../lib/toasts.svelte.ts';
import { offline } from '../../lib/offline.svelte.ts';
import { scopeKey } from '../../lib/offline-store.ts';
import { POLL_MS, SyncCoordinator } from '../../lib/sync.svelte.ts';
import { ApiError } from '../../lib/types.ts';

const EP = Element.prototype as any;
EP.animate = () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve(), onfinish: null });
EP.getAnimations ??= () => [];
EP.scrollIntoView ??= () => {};

const ANA = 'https://a.example#ana';
const SA = scopeKey('https://a.example', 'u-ana');
const SB = scopeKey('https://b.example', 'u-bia');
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

const THREAD = '# Nota\n\n## Comentários\n\n> [!comment] @bia · 2026-12-01 10:00 ^c1\n> oi\n';
let cmp: Record<string, any> | null = null;
let root: HTMLElement;
const q = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
async function open(noteID = 'n1', body = '# Nota'): Promise<void> {
  root = document.body.appendChild(document.createElement('div'));
  cmp = mount(ConversationLine, { target: root, props: { vaultID: 'v1', noteID, body, me: 'ana', readOnly: false } });
  await settle();
}

beforeEach(async () => {
  localStorage.clear();
  net.ops.mockReset();
  // Its server answers, unless a test says otherwise.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { headers: { 'content-type': 'application/json' } })));
  await signIn();
  books.addCreated({ id: 'v1', name: 'L', slug: 'l', created_by: 'ana', created_at: '', owner_user_id: 'u-ana' }, ANA);
  ['um', 'dois', 'três'].forEach((body, at) => addPending(SA, 'v1', 'n1', { key: 'k' + at, op: 'comment.add', args: { body }, at: Date.now() + at }));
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
        addPending(SA, 'v1', 'n1', { key: 'k9', op: 'comment.add', args: { body: 'de novo' }, at: Date.now() });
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

  it('while the server says "not now" they go again by themselves, whatever is on screen', async () => {
    net.ops.mockRejectedValue(new ApiError(429, { error: 'rate_limited' })); // an answer: its health stays good
    vi.useFakeTimers();
    const sync = new SyncCoordinator({ feedFactory: () => ({ start() {}, stop() {}, retryNow() {} }) as never });
    try {
      sync.start();
      await vi.advanceTimersByTimeAsync(POLL_MS);
      expect(bodies().length).toBeGreaterThan(0);
      expect(stored()).toHaveLength(3);
      net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
      await vi.advanceTimersByTimeAsync(POLL_MS);
      expect(bodies()).toEqual(['um', 'dois', 'três']);
      expect(stored()).toEqual([]);
      net.ops.mockClear();
      await vi.advanceTimersByTimeAsync(POLL_MS);
      expect(net.ops).not.toHaveBeenCalled();
    } finally {
      sync.stop();
      accounts.setHooks({});
      vi.useRealTimers();
    }
    root = document.body.appendChild(document.createElement('div'));
  });

  it('signed in again, the answer comes before the books are listed: they go once they are', async () => {
    const sync = new SyncCoordinator({ headless: true, feedFactory: () => ({ start() {}, stop() {}, retryNow() {} }) as never });
    sync.start();
    books.clear();
    net.ops.mockResolvedValue({ results: [{ ok: true, result: {} }] });
    try {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { headers: { 'content-type': 'application/json' } })));
      await accounts.client(ANA).me();
      await settle();
      expect(stored()).toHaveLength(3);
      books.addCreated({ id: 'v1', name: 'L', slug: 'l', created_by: 'ana', created_at: '', owner_user_id: 'u-ana' }, ANA);
      await vi.waitFor(() => expect(stored()).toEqual([]));
    } finally {
      sync.stop();
      accounts.setHooks({});
      vi.unstubAllGlobals();
    }
    root = document.body.appendChild(document.createElement('div'));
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
    expect(q('conv-line')!.textContent).toContain('3 não enviados'); // said before it is opened
    q('conv-line')!.click();
    await settle();
    expect(q('conv-refused')!.textContent).toContain('de outra nota');
    expect(q('conv-refused')!.textContent).toContain('Nota não encontrada.');
  });

  // ---- the composer -----------------------------------------------------------
  const compose = async (text: string) => {
    if (!q('conv-sheet')) q('conv-line')!.click();
    await settle();
    q('conv-sheet')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'C', shiftKey: true, bubbles: true, cancelable: true }));
    await settle();
    type(text);
  };
  const type = (text: string) => {
    const ta = q('conv-composer') as HTMLTextAreaElement;
    ta.value = text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
  };

  it('the book passes to another account with the composer open: the text stays with the first', async () => {
    localStorage.clear();
    await accounts.add({ server_url: 'https://b.example', username: 'bia', user_id: 'u-bia', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
    net.ops.mockResolvedValue({ results: [{ ok: true, result: { threads: [] } }] });
    await open();
    await compose('de Ana');
    const id = books.bookForVault('v1')!.id;
    books.switchServer(id, { server_url: 'https://b.example', account: 'bia', federation_role: null });
    await settle();
    await new Promise((r) => setTimeout(r, 350)); // the draft's own timer
    expect(draftOf(SA, 'v1', 'n1').text).toBe('de Ana');
    expect(draftOf(SB, 'v1', 'n1').text).toBe('');
    expect((q('conv-composer') as HTMLTextAreaElement | null)?.value ?? '').toBe('');
    expect(q('conv-sheet')).not.toBeNull();
    books.switchServer(id, { server_url: 'https://a.example', account: 'ana', federation_role: null });
    await settle();
    await compose('de Ana, mais');
    expect(bodies()).toEqual([]);
  });

  it('the answer comes after the book passed on: the draft of the other account is not touched', async () => {
    localStorage.clear();
    await accounts.add({ server_url: 'https://b.example', username: 'bia', user_id: 'u-bia', display_name: 'Bia', added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false }, 'tk');
    saveDraft(SB, 'v1', 'n1', { text: 'de Bia', re: null });
    let answer!: (r: unknown) => void;
    net.ops.mockImplementation((_v: string, [o]: { op: string }[]) => (o.op === 'comment.list' ? Promise.resolve({ results: [{ ok: true, result: { threads: [] } }] }) : new Promise((r) => (answer = r))));
    await open();
    await compose('de Ana');
    q('conv-send')!.click();
    await settle();
    books.switchServer(books.bookForVault('v1')!.id, { server_url: 'https://b.example', account: 'bia', federation_role: null });
    await settle();
    answer({ results: [{ ok: true, result: { id: 'c1' } }] });
    await settle();
    expect(draftOf(SB, 'v1', 'n1').text).toBe('de Bia');
    expect(draftOf(SA, 'v1', 'n1').text).toBe(''); // sent
  });

  it('typed on while the comment was going: that text stays', async () => {
    localStorage.clear();
    let answer!: (r: unknown) => void;
    net.ops.mockImplementation((_v: string, [o]: { op: string }[]) => (o.op === 'comment.list' ? Promise.resolve({ results: [{ ok: true, result: { threads: [] } }] }) : new Promise((r) => (answer = r))));
    await open();
    await compose('um');
    q('conv-send')!.click();
    await settle();
    type('um e outro');
    answer({ results: [{ ok: true, result: { id: 'c1' } }] });
    await settle();
    expect((q('conv-composer') as HTMLTextAreaElement).value).toBe('um e outro');
    q('conv-send')!.click();
    await settle();
    answer({ results: [{ ok: true, result: { id: 'c2' } }] });
    await settle();
    expect(q('conv-composer')).toBeNull();
    expect(draftOf(SA, 'v1', 'n1').text).toBe('');
    expect(bodies()).toEqual(['um', 'um e outro']);
  });

  // ---- closed or ended on the way ------------------------------------------------
  const slow = () => {
    let answer!: { ok: (r: unknown) => void; no: (e: unknown) => void };
    net.ops.mockImplementation((_v: string, [o]: { op: string }[]) => (o.op === 'comment.list' ? Promise.resolve({ results: [{ ok: true, result: { threads: [] } }] }) : new Promise((ok, no) => (answer = { ok, no }))));
    return () => answer;
  };
  const shut = async () => {
    q('conv-close')!.click();
    await settle();
  };

  it('closed and opened again while the comment is on its way: it shows as being sent, and not as a draft', async () => {
    localStorage.clear();
    const answer = slow();
    await open();
    await compose('indo');
    q('conv-send')!.click();
    await settle();
    await shut();
    expect(q('conv-sheet')).toBeNull();
    expect(draftOf(SA, 'v1', 'n1').text).toBe('');
    await open2();
    expect(q('conv-sheet')!.textContent).toMatch(/indo.*enviando/s);
    await compose('outro');
    window.dispatchEvent(new Event('pagehide')); // stored: the closed sheet must not clear it
    answer().ok({ results: [{ ok: true, result: { id: 'c1' } }] });
    await settle();
    expect(q('conv-sheet')!.textContent).not.toContain('enviando');
    expect((q('conv-composer') as HTMLTextAreaElement).value).toBe('outro');
    expect(draftOf(SA, 'v1', 'n1').text).toBe('outro');
    expect(bodies()).toEqual(['indo']);
  });
  const open2 = async () => {
    q('conv-line')!.click();
    await settle();
  };

  it('refused: with the sheet open the text is the draft again; closed, it waits in the list with the reason', async () => {
    localStorage.clear();
    const answer = slow();
    await open();
    await compose('não vai');
    q('conv-send')!.click();
    await settle();
    answer().no(new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' }));
    await settle();
    expect((q('conv-composer') as HTMLTextAreaElement).value).toBe('não vai');
    expect(draftOf(SA, 'v1', 'n1').text).toBe('não vai');
    expect(stored()).toEqual([]);
    q('conv-send')!.click();
    await settle();
    await shut();
    toasts.list = [];
    answer().no(new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' }));
    await settle();
    expect(toasts.list.map((x) => x.text)).toEqual(['Sem permissão.']);
    await open2();
    expect(q('conv-refused')!.textContent).toMatch(/não vai.*Sem permissão\./s);
    expect(draftOf(SA, 'v1', 'n1').text).toBe('');
  });

  it.each([
    ['the session ended', () => offline.wipeAccount(accounts.get(ANA)!, 'session_ended')],
    ['the book was revoked', () => offline.wipeVault(accounts.get(ANA)!, 'v1', 'removed')],
  ])('%s with the composer open: its draft is not written back, by typing on, leaving or closing', async (_n, wipe) => {
    localStorage.clear();
    net.ops.mockResolvedValue({ results: [{ ok: true, result: { threads: [] } }] });
    await open();
    await compose('segredo');
    books.markRevoked('v1', ANA, 'removed');
    await wipe();
    const kept = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)).join();
    window.dispatchEvent(new Event('pagehide'));
    expect(kept()).not.toContain('segredo');
    type('segredo e mais');
    window.dispatchEvent(new Event('pagehide'));
    q('conv-composer')!.blur();
    unmount(cmp!);
    cmp = null;
    await new Promise((r) => setTimeout(r, 350));
    expect(kept()).not.toContain('segredo');
    offline.rescues = [];
    // The book is back: what is typed there is a draft again.
    books.clearRevoked('v1');
    root.remove();
    await open();
    await compose('de novo');
    window.dispatchEvent(new Event('pagehide'));
    expect(draftOf(SA, 'v1', 'n1').text).toBe('de novo');
  });

  it('L4: on a revoked book, opening the note or its conversations stores no read marker', async () => {
    localStorage.clear();
    net.ops.mockResolvedValue({ results: [{ ok: true, result: { threads: [] } }] });
    books.markRevoked('v1', ANA, 'removed');
    const seen = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!).filter((k) => k.startsWith('lumi.conv.seen:'));
    root = document.body.appendChild(document.createElement('div'));
    const body = '# Nota\n\n<!-- lumi:comments -->\n';
    cmp = mount(ConversationLine, { target: root, props: { vaultID: 'v1', noteID: 'n1', body, me: 'ana', readOnly: false } });
    await settle();
    await (cmp as any).open();
    await settle();
    expect(q('conv-sheet')).not.toBeNull();
    expect(seen()).toEqual([]);
    books.clearRevoked('v1');
    await (cmp as any).close();
    await settle();
    await (cmp as any).open();
    expect(seen()).toHaveLength(1);
  });

  it('L4: nor the first sight of its threads', async () => {
    localStorage.clear();
    books.markRevoked('v1', ANA, 'removed');
    await new Promise((r) => setTimeout(r, 100)); // its own clean-up is over
    root = document.body.appendChild(document.createElement('div'));
    cmp = mount(ConversationLine, { target: root, props: { vaultID: 'v1', noteID: 'n1', body: THREAD, me: 'ana', readOnly: false } });
    await settle();
    expect(q('conv-line')!.textContent).toMatch(/1/); // it does see the thread
    expect(Object.keys(localStorage).concat(Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)!)).filter((k) => k.startsWith('lumi.conv.seen:'))).toEqual([]);
    books.clearRevoked('v1');
  });

  it('the sheet open says it: no notice then, and one still up goes when it opens; "tentar de novo" does answer', async () => {
    localStorage.clear();
    toasts.list = [];
    addPending(SA, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'não vai' }, at: Date.now() });
    net.ops.mockImplementation(async (_v: string, [o]: { op: string }[]) => {
      if (o.op === 'comment.list') return { results: [{ ok: true, result: { threads: [] } }] };
      throw new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' });
    });
    await open();
    await vi.waitFor(() => expect(toasts.list.map((x) => x.text).join()).toContain('não foi aceito'));
    toasts.push('outra coisa');
    await open2();
    expect(toasts.list.map((x) => x.text)).toEqual(['outra coisa']);
    toasts.list = [];
    addPending(SA, 'v1', 'n1', { key: 'k2', op: 'comment.add', args: { body: 'nem este' }, at: Date.now() });
    await flushPendingComments('v1');
    await settle();
    expect(root.querySelectorAll('[data-testid="conv-refused"]')).toHaveLength(2);
    expect(toasts.list).toEqual([]);
    q('conv-retry')!.click();
    await settle();
    expect(toasts.list.map((x) => x.text)).toEqual(['Sem permissão.']);
    // Closed again: it is said.
    toasts.list = [];
    await shut();
    addPending(SA, 'v1', 'n1', { key: 'k3', op: 'comment.add', args: { body: 'e este' }, at: Date.now() });
    await flushPendingComments('v1');
    expect(toasts.list.map((x) => x.text).join()).toContain('não foi aceito');
  });

  it('N1: inside a thread or the raw text the list does not say it: the notice does; "tentar de novo" there says it once', async () => {
    localStorage.clear();
    toasts.list = [];
    net.ops.mockImplementation(async (_v: string, [o]: { op: string }[]) => {
      if (o.op === 'comment.list') return { results: [{ ok: true, result: { threads: [] } }] };
      throw new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' });
    });
    const texts = () => toasts.list.map((x) => x.text);
    const refuse = async (key: string, re?: string) => {
      toasts.list = [];
      addPending(SA, 'v1', 'n1', { key, op: 'comment.add', args: { body: key, ...(re && { re }) }, at: Date.now() });
      await flushPendingComments('v1');
      await settle();
    };
    await open('n1', THREAD);
    await open2();
    await refuse('na lista');
    expect(texts()).toEqual([]);
    sayWaiting('v2', 'de outro livro');
    expect(texts()).toEqual(['de outro livro']);
    const raw = () => [...root.querySelectorAll<HTMLElement>('.cs-h .lk')].find((b) => !b.dataset.testid)!.click();
    raw();
    await settle();
    await refuse('no texto cru');
    expect(texts().join()).toContain('não foi aceito');
    raw();
    await settle();
    q('conv-thread')!.click();
    await settle();
    expect(q('conv-back')).not.toBeNull();
    await refuse('na conversa', 'c1');
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toContain('não foi aceito');
    toasts.list = [];
    q('conv-retry')!.click();
    await settle();
    expect(texts()).toEqual(['Sem permissão.']);
    // Another one refused in the same run is still told.
    toasts.list = [];
    addPending(SA, 'v1', 'n1', { key: 'outro', op: 'comment.add', args: { body: 'outro' }, at: Date.now() });
    q('conv-retry')!.click();
    await settle();
    expect(texts()).toHaveLength(2);
    expect(texts().join()).toMatch(/Um comentário.*não foi aceito.*Sem permissão/);
  });

  it('"tentar de novo" on a key the server knows for another comment: it says so, once', async () => {
    localStorage.clear();
    toasts.list = [];
    addPending(SA, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'x', re: 'c1' }, at: Date.now(), error: 'Sem permissão.' });
    net.ops.mockRejectedValue(new ApiError(409, { error: 'idempotency_mismatch' }));
    await open('n1', THREAD);
    await open2();
    q('conv-thread')!.click();
    await settle();
    q('conv-retry')!.click();
    await settle();
    expect(pendingOf(SA, 'v1', 'n1')[0].key).not.toBe('k');
    expect(toasts.list.map((x) => x.text)).toHaveLength(1);
    expect(toasts.list[0].text).toContain('pode já ter sido enviado');
  });

  it('N2: a sheet on its way out says nothing any more: the notice comes', async () => {
    localStorage.clear();
    toasts.list = [];
    net.ops.mockRejectedValue(new ApiError(403, { error: 'forbidden', message_pt: 'Sem permissão.' }));
    await open();
    await open2();
    const was = EP.animate;
    let end = () => {};
    EP.animate = () => ({ cancel() {}, finished: new Promise<void>((r) => (end = r)) });
    try {
      q('conv-close')!.click();
      await tick();
      expect(q('conv-sheet')).not.toBeNull();
      addPending(SA, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'x' }, at: Date.now() });
      await flushPendingComments('v1');
      expect(toasts.list.map((x) => x.text).join()).toContain('não foi aceito');
    } finally {
      EP.animate = was;
      end();
    }
    await settle();
    expect(q('conv-sheet')).toBeNull();
    // Open again, it counts again.
    toasts.list = [];
    await open2();
    addPending(SA, 'v1', 'n1', { key: 'k2', op: 'comment.add', args: { body: 'y' }, at: Date.now() });
    await flushPendingComments('v1');
    expect(toasts.list).toEqual([]);
  });

  it('N7: in a short pane the sheet takes what is left below the header and the properties, no more', async () => {
    const size = (el: Element, k: string, v: number) => Object.defineProperty(el, k, { configurable: true, value: v });
    await open();
    size(root, 'clientHeight', 369);
    size(root, 'clientWidth', 1280);
    root.style.cssText = 'overflow-y: auto; padding-top: 12px';
    const add = (tag: string, cls: string, h: number) => size(root.insertBefore(Object.assign(document.createElement(tag), { className: cls }), root.firstChild), 'offsetHeight', h);
    add('div', 'ef-props', 40);
    add('header', '', 36);
    await open2();
    expect(q('conv-sheet')!.style.height).toBe('293px');
    // The reader: its scroller's padding, or the header that sits in it.
    for (const [head, want] of [[0, 357], [45, 324]]) {
      unmount(cmp!);
      root.textContent = '';
      if (head) add('header', 'reading-head', head);
      cmp = mount(ConversationLine, { target: root, props: { vaultID: 'v1', noteID: 'n1', body: '# Nota', me: 'ana', readOnly: false, sticky: true } });
      await settle();
      await open2();
      expect(q('conv-sheet')!.style.height).toBe(want + 'px');
    }
  });

  it('one the server fails on says so in the sheet, with something to do about it', async () => {
    localStorage.clear();
    addPending(SA, 'v1', 'n1', { key: 'k', op: 'comment.add', args: { body: 'teimoso' }, at: Date.now(), tries: 3 });
    net.ops.mockRejectedValue(new ApiError(429, { error: 'rate_limited' }));
    await open();
    await open2();
    expect(q('conv-refused')!.textContent).toMatch(/pendente.*teimoso.*falha com este comentário/s);
    expect(q('conv-discard')).not.toBeNull();
  });

  it('M3: with the storage full it says to keep the tab, and closing the tab asks', async () => {
    localStorage.clear();
    const close = () => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    };
    net.ops.mockRejectedValue(new ApiError(503, { error: 'unknown' }));
    await open();
    await compose('sem espaço');
    expect(close()).toBe(false);
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    q('conv-send')!.click();
    await settle();
    set.mockRestore();
    expect(toasts.list.map((t) => t.text).join()).toContain('só nesta aba');
    expect(stored()).toEqual(['sem espaço']);
    expect(close()).toBe(true);
    net.ops.mockReset().mockResolvedValue({ results: [{ ok: true, result: {} }] });
    offline.sendWaiting(accounts.get(ANA)!);
    await vi.waitFor(() => expect(stored()).toEqual([]));
    expect(close()).toBe(false);
  });
});
