// @vitest-environment jsdom
//
// Sync coordinator: account isolation, catch-up, degradation
// (SPEC-LIVROS §2.4.4, §3.3, §3.5, §4). Real FeedConnection + ApiClient
// against two in-process fake servers.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AccountRegistry } from './accounts.svelte.ts';
import { BooksStore } from './books.svelte.ts';
import { offline } from './offline.svelte.ts';
import { SyncCoordinator } from './sync.svelte.ts';
import { FeedConnection } from './feed.ts';
import { MemoryStore } from './storage.ts';
import { FakeFeedServer, ManualTimers, flush, json } from '../test/fake-feed-server.ts';
import type { NoteSummary } from './types.ts';

// removeAccount lazy-imports these (LGPD wipes); mocked so the import cannot
// resolve after the test environment is torn down.
const forgetRecents = vi.fn();
vi.mock('./home/recents.ts', () => ({ forgetRecents: (...a: unknown[]) => forgetRecents(...a) }));
vi.mock('./forget-book.ts', () => ({ forgetBooks: async () => {}, forgetAccount: async () => {} }));

const A = 'https://a.example';
const B = 'https://b.example';
const vault = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, name, slug: name, created_by: 'x', created_at: '', owner_user_id: 'x', ...extra });
const note = (id: string, seq = 0): NoteSummary & { change_seq: number } =>
  ({ id, vault_id: 'va', path: `${id}.md`, title: id, created_at: '', updated_at: '', change_seq: seq });

let sa: FakeFeedServer;
let sb: FakeFeedServer;
let timers: ManualTimers;
let accounts: AccountRegistry;
let books: BooksStore;
let sync: SyncCoordinator;
let notesState: { vaultID: string | null; list: NoteSummary[]; refreshes: number; stale?: boolean; served?: () => string[] };

function router(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url.startsWith(A)) return sa.fetch(url, init);
  if (url.startsWith(B)) return sb.fetch(url, init);
  return Promise.reject(new TypeError('Failed to fetch'));
}

const meta = (server_url: string, username: string, added_at: string) => ({
  server_url, username, user_id: `u-${username}`, display_name: username, added_at, expires_at: null, remember: false,
});

beforeEach(async () => {
  sa = new FakeFeedServer(A);
  sb = new FakeFeedServer(B);
  sa.tokens = new Set(['tok-A']);
  sb.tokens = new Set(['tok-B']);
  // A: "va" (own) + "fed" (follower copy). B: "vb" + "fed" (home).
  sa.routes.set('GET /api/vaults', () => json(200, { vaults: [vault('va', 'A-book', { head: 3 }), vault('fed', 'Fed', { federation: { role: 'follower' } })] }));
  sb.routes.set('GET /api/vaults', () => json(200, { vaults: [vault('vb', 'B-book'), vault('fed', 'Fed', { federation: { role: 'home' } })] }));
  timers = new ManualTimers();
  const tab = null;
  accounts = new AccountRegistry({ durable: new MemoryStore(), tab, legacy: null, fetch: router as typeof fetch });
  await accounts.init();
  await accounts.add(meta(A, 'ana', '2026-01-01T00:00:00Z'), 'tok-A');
  await accounts.add(meta(B, 'bia', '2026-02-01T00:00:00Z'), 'tok-B');
  books = new BooksStore({ accounts, durable: new MemoryStore(), tab: null, local: null });
  await books.init();
  await books.refreshAll();
  notesState = { vaultID: null, list: [], refreshes: 0 };
  const notes = {
    get vaultID() { return notesState.vaultID; },
    get list() { return notesState.list; },
    get stale() { return notesState.stale; },
    get served() { return notesState.served; },
    async refresh() { notesState.refreshes++; },
    applyChanges(vaultID: string, changed: NoteSummary[], deleted: Array<{ id: string }>) {
      if (vaultID !== notesState.vaultID) return false;
      const gone = new Set(deleted.map((d) => d.id));
      const m = new Map(notesState.list.map((n) => [n.id, n]));
      for (const n of changed) m.set(n.id, n);
      for (const id of gone) m.delete(id);
      notesState.list = [...m.values()];
      return true;
    },
  };
  sync = new SyncCoordinator({
    accounts, books, notes, headless: true,
    feedFactory: (o) => new FeedConnection({ ...o, fetch: router as typeof fetch, timers, random: () => 0.5 }),
  });
  sync.start();
  // Both feeds connect over several async hops (/api/info, /api/events).
  await vi.waitFor(() => {
    expect(sa.streams.length).toBe(1);
    expect(sb.streams.length).toBe(1);
  });
  await flush();
});

afterEach(() => sync.stop());

const HELLO_A = { protocol: 1, vaults: [{ vault_id: 'va', seq: 3, can_edit: true }, { vault_id: 'fed', seq: 99, can_edit: true }] };
const HELLO_B = { protocol: 1, vaults: [{ vault_id: 'vb', seq: 1, can_edit: true }, { vault_id: 'fed', seq: 7, can_edit: false }] };
const bookOf = (vid: string) => books.bookForVault(vid)!;

describe('setup sanity: dedupe binds the federated book to its home (B)', () => {
  it('fed → B, alternate A', () => {
    expect(bookOf('fed').server_url).toBe(B);
    expect(books.alternates['fed']).toEqual([{ server_url: A, account: 'ana', federation_role: 'follower' }]);
  });
});

describe('account isolation', () => {
  it("each feed carries only its own account's token, to its own server", () => {
    const evA = sa.requests.filter((r) => r.url.endsWith('/api/events'));
    const evB = sb.requests.filter((r) => r.url.endsWith('/api/events'));
    expect(evA.map((r) => r.headers['authorization'])).toEqual(['Bearer tok-A']);
    expect(evB.map((r) => r.headers['authorization'])).toEqual(['Bearer tok-B']);
    expect([...sa.requests, ...sb.requests].every((r) => !r.url.includes('token'))).toBe(true);
  });

  it("A's events never touch B's books (including the federated book bound to B)", async () => {
    sa.last.send('hello', HELLO_A);
    sb.last.send('hello', HELLO_B);
    await vi.waitFor(() => {
      expect(sync.feeds[`${A}#ana`].state).toBe('open');
      expect(sync.feeds[`${B}#bia`].state).toBe('open');
      expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3 });
      expect(sync.catchUp[bookOf('fed').id]?.head).toBe(7);
    });
    await flush();
    // A says "fed" is at 99 and editable; B (bound) says 7 / read-only.
    expect(sync.catchUp[bookOf('fed').id]?.head).toBe(7);
    expect(books.canEdit['fed']).toBe(false);

    sa.last.send('vault.head', { vault_id: 'fed', seq: 500 });
    sa.last.send('vault.revoked', { vault_id: 'fed', reason: 'removed' });
    sa.last.send('vault.revoked', { vault_id: 'vb', reason: 'removed' });
    // Nothing may change: let every event run to its end (a marker event
    // after them, then the usual ticks), then check.
    sa.last.send('vault.head', { vault_id: 'va', seq: 4 });
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]?.head).toBe(4));
    await flush();
    expect(sync.catchUp[bookOf('fed').id]?.head).toBe(7);
    expect(books.revoked).toEqual({});
    expect(sync.statusOf(bookOf('fed')).state).toBe('read_only');
  });

  it('session.ended on A → A "Precisa entrar"; B stays up to date and its feed stays open', async () => {
    sa.last.send('hello', HELLO_A);
    sb.last.send('hello', HELLO_B);
    await vi.waitFor(() => {
      expect(sync.statusOf(bookOf('va')).state).toBe('up_to_date');
      expect(sync.statusOf(bookOf('vb')).state).toBe('up_to_date');
    });
    sa.last.send('session.ended', { reason: 'revoked' });
    await vi.waitFor(() => expect(sync.statusOf(bookOf('va')).state).toBe('needs_login'));
    await flush();
    expect(accounts.get(`${A}#ana`)?.status).toBe('needs_login');
    expect(sync.statusOf(bookOf('va')).state).toBe('needs_login');
    expect(sync.statusOf(bookOf('vb')).state).toBe('up_to_date');
    expect(sync.feeds[`${B}#bia`].state).toBe('open');
    expect(accounts.tokenFor(`${B}#bia`)).toBe('tok-B');
  });

  it('REST health is per account', async () => {
    sb.last.send('hello', HELLO_B);
    await vi.waitFor(() => expect(sync.statusOf(bookOf('vb')).state).toBe('up_to_date'));
    sa.routes.set('GET /api/vaults', () => json(500, { error: 'boom' }));
    for (let i = 0; i < 3; i++) await books.refreshAccount(`${A}#ana`);
    expect(sync.health[`${A}#ana`].nonTransientFailures).toBe(3);
    expect(sync.statusOf(bookOf('va')).state).toBe('error');
    expect(sync.statusOf(bookOf('vb')).state).toBe('up_to_date');
  });
});

describe('reconcile on hello + catch-up', () => {
  it('a bound book missing from hello is revoked; unknown vaults become books', async () => {
    sa.routes.set('GET /api/vaults', () => json(200, { vaults: [vault('new1', 'Novo')] }));
    sa.last.send('hello', { protocol: 1, vaults: [{ vault_id: 'new1', seq: 1 }] });
    // Reconcile refetches the book list: wait for the new book.
    await vi.waitFor(() => {
      expect(books.bookForVault('new1')).toBeTruthy();
      expect(books.revoked[bookOf('va').id]).toBe('removed');
    });
    expect(books.revoked[bookOf('va').id]).toBe('removed');
    expect(sync.statusOf(bookOf('va')).state).toBe('error');
    expect(bookOf('new1').account).toBe('ana');
  });

  it('open book: head > cursor → GET /changes pages until head, applied to the list', async () => {
    notesState.vaultID = 'va';
    sync.onBookOpened(bookOf('va'));
    let calls: number[] = [];
    sa.changes.set('va', (after) => {
      calls.push(after);
      if (after === 0) return json(200, { notes: [note('n1', 1), note('n2', 2)], deleted: [], head: 5, more: true });
      return json(200, { notes: [note('n3', 4)], deleted: [{ id: 'n1', seq: 5 }], head: 5, more: false });
    });
    sa.last.send('hello', { protocol: 1, vaults: [{ vault_id: 'va', seq: 5 }, { vault_id: 'fed', seq: 1 }] });
    sb.last.send('hello', HELLO_B);
    // Paging is several async hops; under CI load one tick is not enough.
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 5, head: 5, state: 'idle' }));
    expect(calls).toEqual([0, 2]);
    expect(notesState.list.map((n) => n.id).sort()).toEqual(['n2', 'n3']);
    expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 5, head: 5, state: 'idle' });
    expect(sync.statusOf(bookOf('va')).state).toBe('up_to_date');

    calls = [];
    sa.changes.set('va', (after) => { calls.push(after); return json(200, { notes: [note('n4', 6)], deleted: [], head: 6, more: false }); });
    sa.last.send('vault.head', { vault_id: 'va', seq: 6 });
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 6, state: 'idle' }));
    expect(calls).toEqual([5]);
    expect(notesState.list.some((n) => n.id === 'n4')).toBe(true);
  });

  it('410 resync_required → full reload, cursor = head from the 410 body', async () => {
    notesState.vaultID = 'va';
    sa.changes.set('va', () => json(410, { error: 'resync_required', head: 40 }));
    sa.last.send('hello', { protocol: 1, vaults: [{ vault_id: 'va', seq: 42 }, { vault_id: 'fed', seq: 1 }] });
    // 410 → full reload → another round: several hops.
    await vi.waitFor(() => {
      expect(notesState.refreshes).toBeGreaterThanOrEqual(1);
      expect(sync.catchUp[bookOf('va').id].cursor).toBeGreaterThanOrEqual(40);
    });
    expect(notesState.refreshes).toBeGreaterThanOrEqual(1);
    // cursor 40 < head 42 → another round (now 410 again) → eventually cursor follows.
    expect(sync.catchUp[bookOf('va').id].cursor).toBeGreaterThanOrEqual(40);
  });

  it('a server restored from a backup (head < cursor): listed whole, no entry applied, and it counts from there', async () => {
    notesState.vaultID = 'va';
    notesState.list = [note('n1', 1)];
    sa.last.send('hello', HELLO_A);
    sa.changes.set('va', () => json(200, { notes: [], deleted: [], head: 3, more: false }));
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, state: 'idle' }));
    const calls: number[] = [];
    sa.changes.set('va', (after) => { calls.push(after); return json(200, { notes: [], deleted: [{ id: 'n1', seq: 2 }], head: 2, more: false }); });
    const before = notesState.refreshes;
    sa.last.send('vault.head', { vault_id: 'va', seq: 2 });
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 2, head: 2, state: 'idle' }));
    expect(calls).toEqual([3]);
    expect(notesState.refreshes).toBe(before + 1);
    expect(notesState.list.map((n) => n.id)).toEqual(['n1']);
  });

  it('restored while the book is closed: it is listed once, so that `seen` counts from the lower head', async () => {
    const full = vi.spyOn(offline, 'onFullList').mockResolvedValue([]);
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3 }));
    sa.routes.set('GET /api/vaults/va/notes?limit=200&offset=0', () => json(200, { notes: [note('n1', 1)], limit: 200, offset: 0 }));
    sa.last.send('vault.head', { vault_id: 'va', seq: 2 });
    await vi.waitFor(() => expect(full).toHaveBeenCalledTimes(1));
    expect(full.mock.calls[0]).toMatchObject(['va', [{ id: 'n1' }], { rules: false, at: 2 }]);
    sa.last.send('vault.head', { vault_id: 'va', seq: 4 });
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 4 }));
    expect(full).toHaveBeenCalledTimes(1);
    full.mockRestore();
  });

  it('restored, and the list does not come: nothing is counted as seen', async () => {
    const seen = vi.spyOn(offline, 'onSeen').mockResolvedValue();
    notesState = { vaultID: 'va', list: [note('n1', 1)], refreshes: 0 };
    sa.changes.set('va', () => json(200, { notes: [], deleted: [], head: 3, more: false }));
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, state: 'idle' }));
    await flush();
    seen.mockClear();
    notesState.stale = true;
    sa.changes.set('va', () => json(200, { notes: [], deleted: [], head: 2, more: false }));
    sa.last.send('vault.head', { vault_id: 'va', seq: 2 });
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 2, head: 2 }));
    await flush();
    expect(seen).not.toHaveBeenCalled();
    seen.mockRestore();
  });

  it('N1: after a catch-up only what the server gave counts as seen, and only what came now stops being withheld', async () => {
    const seen = vi.spyOn(offline, 'onSeen').mockResolvedValue();
    // n1 is a row of the cache, or the open note kept: the server gave no such row.
    notesState = { vaultID: 'va', list: [note('n1', 1), note('n2', 2)], refreshes: 0, stale: true, served: () => ['n2'] };
    let answered = 0;
    sa.changes.set('va', () => ((answered = Date.now()), json(200, { notes: [note('n3', 3)], deleted: [], head: 3, more: false })));
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(seen).toHaveBeenCalled());
    const [vault, ids, seq, clamp, served, asOf] = seen.mock.calls[0];
    // F9: when it was asked, before the answer: a rule newer than that wins.
    expect(asOf).toBeLessThanOrEqual(answered);
    expect([vault, ids, seq, clamp, [...served!]]).toEqual(['va', ['n2'], 3, false, ['n3']]);
    seen.mockRestore();
  });

  it('server without /changes (404) → falls back to a full list reload', async () => {
    notesState.vaultID = 'va';
    sa.last.send('hello', { protocol: 1, vaults: [{ vault_id: 'va', seq: 9 }, { vault_id: 'fed', seq: 1 }] });
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 9, head: 9 }));
    await flush();
    expect(notesState.refreshes).toBe(1);
    expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 9, head: 9 });
  });

  it('non-open books just follow the head (no list cache to update)', async () => {
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3 }));
    await flush();
    expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3 });
    expect(sa.requests.some((r) => r.url.includes('/changes'))).toBe(false);
  });
});

describe('degradation without the feed endpoint', () => {
  it('server without /api/info → "Offline" with a clear reason, no errors, no hammering', async () => {
    sync.stop();
    sa.infoStatus = 404;
    sync.restartFeed(`${A}#ana`);
    await vi.waitFor(() => expect(sync.feeds[`${A}#ana`].state).toBe('disabled'));
    await flush();
    expect(sync.feeds[`${A}#ana`].state).toBe('disabled');
    const st = sync.statusOf(bookOf('va'));
    expect(st).toEqual({ state: 'offline', reason: 'feed indisponível neste servidor', pending: false });
    const before = sa.requests.length;
    timers.advance(60_000);
    await flush();
    expect(sa.requests.length).toBe(before);
  });
});

describe('offline data follows the account (LGPD wipes)', () => {
  it('W1: a book the account reads again (hello, vault.access, a list) is no longer owed a wipe', async () => {
    const { startWipe, wipesLeft } = await import('./wipe-debt.ts');
    const { scopeKey } = await import('./offline-store.ts');
    const a = accounts.get(`${A}#ana`)!;
    const scope = scopeKey(a.server_url, a.user_id!);
    const owed = () => wipesLeft().some((w) => w.scope === scope);
    startWipe(scope, 'va', null);
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(owed()).toBe(false));
    startWipe(scope, 'va', null);
    sa.last.send('vault.access', { vault_id: 'va', can_edit: true, role: 'editor' });
    await vi.waitFor(() => expect(owed()).toBe(false));
    startWipe(scope, 'va', null);
    await new Promise((r) => setTimeout(r, 3));
    await books.refreshAccount(`${A}#ana`);
    expect(owed()).toBe(false);
  });

  function withOffline(headless = true) {
    sync.stop();
    const off = {
      wipeAccount: vi.fn(async () => []),
      wipeVault: vi.fn(async () => []),
      onNotesDeleted: vi.fn(async () => {}),
      allowAccount: vi.fn(),
      sendWaiting: vi.fn(),
      pendingNotes: (vid: string) => (vid === 'va' ? ['n9'] : []),
    };
    sync = new SyncCoordinator({
      accounts, books, notes: { get vaultID() { return notesState.vaultID; }, async refresh() {}, applyChanges: () => true },
      headless, offline: off as any,
      feedFactory: (o) => new FeedConnection({ ...o, fetch: router as typeof fetch, timers, random: () => 0.5 }),
    });
    sync.start();
    return off;
  }

  it('vault.updated{folders}: a note that leaves the resynced list reads "sem acesso" (SPEC-ENTERPRISE §8.8)', async () => {
    await import('./folder-rules.ts'); // the resync's lazy chunk: its load is not what is timed
    sync.stop();
    const { noteAccess } = await import('./note-access.svelte.ts');
    noteAccess.forget();
    let list = [note('n1'), note('n2')];
    const off = { onFoldersChanged: vi.fn(async () => {}), wipeVault: vi.fn(async () => []), wipeAccount: vi.fn(async () => []), allowAccount: vi.fn(), pendingNotes: () => [] };
    sync = new SyncCoordinator({
      accounts, books, headless: true, offline: off as any,
      notes: { vaultID: 'va', get list() { return list; }, async refresh() { list = [note('n1')]; }, applyChanges: () => true },
      feedFactory: (o) => new FeedConnection({ ...o, fetch: router as typeof fetch, timers, random: () => 0.5 }),
    });
    sync.start();
    await vi.waitFor(() => expect(sa.last?.closed).toBe(false)); // the new feed's stream
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3, state: 'idle' }));
    list = [note('n1'), note('n2')];
    sa.last.send('vault.updated', { vault_id: 'va', fields: ['folders'] });
    // The resync loads folder-rules.ts lazily: wait for its end, not one tick.
    await vi.waitFor(() => {
      expect(noteAccess.isLost('va', 'n2')).toBe(true);
      expect(forgetRecents).toHaveBeenCalledWith(`${A}#ana`, 'va', ['n1']);
      expect(noteAccess.resyncing('va')).toBe(false);
    });
    expect(off.onFoldersChanged).toHaveBeenCalledWith('va');
    expect(noteAccess.isLost('va', 'n2')).toBe(true);
    expect(noteAccess.isLost('va', 'n1')).toBe(false);
    expect(noteAccess.resyncing('va')).toBe(false);
    // Início's recents of that book keep only the listed notes.
    expect(forgetRecents).toHaveBeenCalledWith(`${A}#ana`, 'va', ['n1']);
    // vault.revoked forgets the marks of that book.
    sa.last.send('vault.revoked', { vault_id: 'va', reason: 'removed' });
    await vi.waitFor(() => expect(noteAccess.isLost('va', 'n2')).toBe(false));
    noteAccess.forget();
  });

  it('TestSync_RulesDoNotWaitForStorage: vault.updated{folders} reads the rules while the storage is still busy', async () => {
    const fr = await import('./folder-rules.ts');
    sync.stop();
    const off = { onFoldersChanged: vi.fn(() => new Promise<void>(() => {})), wipeVault: vi.fn(async () => []), wipeAccount: vi.fn(async () => []), allowAccount: vi.fn(), pendingNotes: () => [] };
    sync = new SyncCoordinator({
      accounts, books, headless: true, offline: off as any,
      notes: { vaultID: 'va', list: [note('n1')], async refresh() {}, applyChanges: () => true },
      feedFactory: (o) => new FeedConnection({ ...o, fetch: router as typeof fetch, timers, random: () => 0.5 }),
    });
    sync.start();
    await vi.waitFor(() => expect(sa.last?.closed).toBe(false));
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ state: 'idle' }));
    const heard = vi.fn();
    const stop = fr.onFolderRules(heard);
    sa.last.send('vault.updated', { vault_id: 'va', fields: ['folders'] });
    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith('va'));
    stop();
  });

  it('vault.updated{folders}: a live note the list pages skipped never reads "sem acesso"', async () => {
    await import('./folder-rules.ts'); // the resync's lazy chunk: its load is not what is timed
    sync.stop();
    const { noteAccess } = await import('./note-access.svelte.ts');
    noteAccess.forget();
    let list = [note('n1'), note('n2'), note('n3')];
    let answer!: () => void;
    const asked = new Promise<void>((r) => (answer = r));
    const off = { onFoldersChanged: vi.fn(async () => {}), wipeVault: vi.fn(async () => []), wipeAccount: vi.fn(async () => []), allowAccount: vi.fn(), pendingNotes: () => [] };
    sync = new SyncCoordinator({
      accounts, books, headless: true, offline: off as any,
      notes: {
        vaultID: 'va',
        get list() { return list; },
        async refresh() { list = [note('n1')]; },
        idle: () => asked.then(() => void (list = [note('n1'), note('n2')])),
        applyChanges: () => true,
      },
      feedFactory: (o) => new FeedConnection({ ...o, fetch: router as typeof fetch, timers, random: () => 0.5 }),
    });
    sync.start();
    await vi.waitFor(() => expect(sa.last?.closed).toBe(false));
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3, state: 'idle' }));
    list = [note('n1'), note('n2'), note('n3')];
    sa.last.send('vault.updated', { vault_id: 'va', fields: ['folders'] });
    await vi.waitFor(() => expect(list).toHaveLength(1));
    // Still asking: the round runs under the folder rule.
    expect(noteAccess.resyncing('va')).toBe(true);
    expect(noteAccess.isLost('va', 'n2')).toBe(false);
    answer();
    await vi.waitFor(() => expect(noteAccess.isLost('va', 'n3')).toBe(true));
    expect(noteAccess.isLost('va', 'n2')).toBe(false);
    expect(noteAccess.resyncing('va')).toBe(false);
    noteAccess.forget();
  });

  it('vault.updated{folders}: a note really deleted meanwhile reads as deleted, not "sem acesso"', async () => {
    await import('./folder-rules.ts'); // the resync's lazy chunk: its load is not what is timed
    sync.stop();
    const { noteAccess } = await import('./note-access.svelte.ts');
    noteAccess.forget();
    let list = [note('n1'), note('n2'), note('n3')];
    const off = { onFoldersChanged: vi.fn(async () => {}), wipeVault: vi.fn(async () => []), wipeAccount: vi.fn(async () => []), allowAccount: vi.fn(), pendingNotes: () => [] };
    sync = new SyncCoordinator({
      accounts, books, headless: true, offline: off as any,
      notes: { vaultID: 'va', get list() { return list; }, async refresh() { list = [note('n1')]; }, applyChanges: () => true },
      feedFactory: (o) => new FeedConnection({ ...o, fetch: router as typeof fetch, timers, random: () => 0.5 }),
    });
    sync.start();
    await vi.waitFor(() => expect(sa.last?.closed).toBe(false)); // the new feed's stream
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.catchUp[bookOf('va').id]).toMatchObject({ cursor: 3, head: 3, state: 'idle' }));
    list = [note('n1'), note('n2'), note('n3')];
    sa.changes.set('va', () => json(200, { notes: [], deleted: [{ id: 'n2', seq: 4, reason: 'deleted' }, { id: 'n3', seq: 5, reason: 'hidden' }], files: [], more: false, head: 5 }));
    let announced: boolean | null = null;
    noteAccess.openGone = { vault: 'va', id: 'n2', announce: (lost) => (announced = lost) };
    sa.last.send('vault.updated', { vault_id: 'va', fields: ['folders'] });
    await vi.waitFor(() => {
      expect(announced).not.toBeNull();
      expect(noteAccess.isLost('va', 'n3')).toBe(true);
    });
    expect(noteAccess.isLost('va', 'n2')).toBe(false);
    expect(noteAccess.isLost('va', 'n3')).toBe(true);
    expect(announced).toBe(false);
    // Sign-out of the account forgets its books' marks.
    await accounts.signOut(`${A}#ana`);
    expect(noteAccess.isLost('va', 'n3')).toBe(false);
    noteAccess.forget();
  });

  it('session.ended wipes that account only, keeping the unsent text for export', async () => {
    const off = withOffline();
    await vi.waitFor(() => expect(sa.last?.closed).toBe(false)); // the new feed's stream
    sa.last.send('session.ended', { reason: 'revoked' });
    await vi.waitFor(() => expect(off.wipeAccount).toHaveBeenCalled());
    await flush();
    expect(off.wipeAccount).toHaveBeenCalledTimes(1);
    expect(off.wipeAccount).toHaveBeenCalledWith(expect.objectContaining({ server_url: A, user_id: 'u-ana' }), 'session_ended');
  });

  const leftElsewhere = (key: string, newValue: string | null) => window.dispatchEvent(new StorageEvent('storage', { key, newValue }));

  it('signed out in another tab, the feed off: the same end here, and only of that account', async () => {
    const off = withOffline(false);
    const ends = vi.spyOn(books, 'endAccount');
    const logout = vi.spyOn(accounts.client(`${A}#ana`), 'logout').mockResolvedValue(undefined as never);
    leftElsewhere('lumi.other', `${A}#ana`);
    leftElsewhere('lumi.account.left', null); // the key being removed
    leftElsewhere('lumi.account.left', 'https://c.example#zoe'); // not in this tab
    await flush();
    expect(off.wipeAccount).not.toHaveBeenCalled();
    leftElsewhere('lumi.account.left', `${A}#ana`);
    await vi.waitFor(() => expect(off.wipeAccount).toHaveBeenCalledTimes(1));
    expect(off.wipeAccount).toHaveBeenCalledWith(expect.objectContaining({ server_url: A, user_id: 'u-ana' }), 'session_ended');
    expect(ends.mock.calls).toEqual([[`${A}#ana`]]);
    expect(accounts.get(`${A}#ana`)).toMatchObject({ status: 'needs_login', statusReason: 'conta removida em outra aba' });
    expect(logout).toHaveBeenCalledTimes(1); // this tab's own session, if it had one
    expect(accounts.get(`${B}#bia`)!.status).toBe('ok');
    sync.stop();
    leftElsewhere('lumi.account.left', `${B}#bia`);
    await flush();
    expect(accounts.get(`${B}#bia`)!.status).toBe('ok');
  });

  it.each(['pageshow', 'visibilitychange'])('S1: a tab that wakes up (%s) learns of a sign-out it slept through', async (ev) => {
    const off = withOffline(false);
    const target = ev === 'pageshow' ? window : document;
    const gone = vi.spyOn(accounts, 'gone').mockResolvedValue([]);
    vi.spyOn(accounts.client(`${A}#ana`), 'logout').mockResolvedValue(undefined as never);
    target.dispatchEvent(new Event(ev));
    await flush();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(off.wipeAccount).not.toHaveBeenCalled();
    gone.mockResolvedValue([`${A}#ana`]);
    target.dispatchEvent(new Event(ev));
    await vi.waitFor(() => expect(off.wipeAccount).toHaveBeenCalledTimes(1));
    expect(accounts.get(`${A}#ana`)!.status).toBe('needs_login');
    expect(accounts.get(`${B}#bia`)!.status).toBe('ok');
    const left = vi.spyOn(accounts, 'left');
    leftElsewhere('lumi.account.left', `${B}#bia`);
    expect(left).toHaveBeenCalledWith(`${B}#bia`, expect.any(String)); // L5
    sync.stop();
    gone.mockClear();
    target.dispatchEvent(new Event(ev));
    expect(gone).not.toHaveBeenCalled();
  });

  it('vault.revoked wipes that book of that account', async () => {
    const off = withOffline();
    await vi.waitFor(() => expect(sa.last?.closed).toBe(false)); // the new feed's stream
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(sync.feeds[`${A}#ana`].state).toBe('open'));
    sa.last.send('vault.revoked', { vault_id: 'va', reason: 'removed' });
    await vi.waitFor(() => expect(off.wipeVault).toHaveBeenCalled());
    expect(off.wipeVault).toHaveBeenCalledWith(expect.objectContaining({ user_id: 'u-ana' }), 'va', 'removed');
  });

  it('sign-out ("Sair de @user neste navegador") wipes the account', async () => {
    const off = withOffline();
    await accounts.signOut(`${B}#bia`);
    expect(off.wipeAccount).toHaveBeenCalledWith(expect.objectContaining({ server_url: B, user_id: 'u-bia' }), 'signed_out', expect.stringContaining('lumi.wipe:'));
  });

  it('F4: its marker is written before the account\'s row goes, and is the one its wipe ends', async () => {
    localStorage.clear();
    const { endWipe, wipesLeft } = await import('./wipe-debt.ts');
    const off = withOffline();
    const { durable } = (accounts as unknown as { deps: { durable: MemoryStore } }).deps;
    let then: unknown[] = [];
    vi.spyOn(durable, 'delete').mockImplementation(async () => void (then = wipesLeft().map((w) => [w.scope, w.say])));
    await accounts.signOut(`${B}#bia`);
    expect(then).toEqual([[expect.stringContaining('u-bia'), 'signed_out']]);
    endWipe((off.wipeAccount.mock.calls as unknown[][])[0][2] as string);
    expect(wipesLeft()).toEqual([]);
  });

  it('F5: hello, or a list, says the account works: a wipe its other session left is off, a sign-out is not', async () => {
    localStorage.clear();
    const { startWipe, wipesLeft, endWipe } = await import('./wipe-debt.ts');
    const { scopeKey } = await import('./offline-store.ts');
    const scope = scopeKey(A, 'u-ana');
    const out = startWipe(scope, undefined, 'signed_out');
    startWipe(scope, undefined, 'session_ended');
    sa.last.send('hello', HELLO_A);
    await vi.waitFor(() => expect(wipesLeft().map((w) => w.say)).toEqual(['signed_out']));
    startWipe(scope, undefined, 'session_ended');
    await new Promise((r) => setTimeout(r, 3));
    await books.refreshAccount(`${A}#ana`);
    expect(wipesLeft().map((w) => w.key)).toEqual([out]);
    endWipe(out);
  });

  it('persisted replicas with unsent edits make the book "pendente"', () => {
    withOffline();
    expect(sync.statusOf(bookOf('va')).pending).toBe(true);
    expect(sync.statusOf(bookOf('vb')).pending).toBe(false);
  });
});
