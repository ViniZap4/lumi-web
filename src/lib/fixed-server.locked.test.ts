// @vitest-environment jsdom
//
// The fixed-server build below the UI (LUMI-365): no request reaches another
// lumi server, whatever named it, and what this device holds for other
// servers is neither used nor deleted.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

vi.hoisted(() => {
  vi.stubEnv('VITE_LUMI_SERVER_LOCKED', 'true');
  vi.stubEnv('VITE_LUMI_SERVER_URL', 'https://Lumi.Example.com:443/');
});

import { AccountRegistry, TAB_ACCOUNTS_KEY, type AccountMeta } from './accounts.svelte.ts';
import { ApiClient, createClient } from './api.ts';
import { auth } from './auth.svelte.ts';
import { BooksStore, TAB_BOOKS_KEY } from './books.svelte.ts';
import { EditorSession } from './editor-session.svelte.ts';
import { errorMessage } from './error-message.ts';
import { FeedConnection } from './feed.ts';
import { FIXED_SERVER, SERVER_LOCKED, accountAt, otherServerLink, serverAllowed } from './fixed-server.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { OfflineStore, scopeKey } from './offline-store.ts';
import { startSso } from './sso.ts';
import { handleSsoReturn } from './sso-return.ts';
import { MemoryStore } from './storage.ts';
import { ApiError } from './types.ts';
import type { Book } from './books-model.ts';
// Loaded when a book goes: here before the test ends.
import './forget-book.ts';

const MINE = 'https://lumi.example.com';
const OTHER = 'https://other.example';
const SAYS = 'Este lumi funciona só com o servidor dele. O link aponta para outro servidor.';
const at = '2026-01-01T00:00:00Z';
const meta = (server_url: string, username: string, remember = true): AccountMeta => ({ server_url, username, user_id: 'u-' + username, display_name: username, added_at: at, expires_at: null, remember });
const book = (id: string, server_url: string, account: string): Book => ({ id, name: `${id} ${account}`, kind: 'bound', server_url, account, vault_id: id, sort: 10, added_at: at, last_opened_at: null });

let calls: string[] = [];
beforeEach(() => {
  calls = [];
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async (u: string) => (calls.push(String(u)), new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))));
});
afterEach(() => vi.unstubAllGlobals());

describe('one server, however it is written', () => {
  it('slash, case and default port do not matter; anything else does', () => {
    expect(SERVER_LOCKED).toBe(true);
    expect(FIXED_SERVER).toBe(MINE);
    for (const u of [MINE, MINE + '/', 'HTTPS://LUMI.EXAMPLE.COM', 'https://lumi.example.com:443//', 'lumi.example.com']) expect(serverAllowed(u), u).toBe(true);
    for (const u of [OTHER, 'https://lumi.example.com:8443', 'https://lumi.example.com/x', 'https://lumi.example.com.evil.example', 'https://lumi.example.com@evil.example', '', 'nope://x']) expect(serverAllowed(u), u).toBe(false);
    expect(accountAt('ana', 'lumi.example.com')).toBe('ana');
  });
});

describe('no request goes to another server', () => {
  it('ApiClient: JSON and binary calls stop before the network', async () => {
    const c = createClient(OTHER, () => 'secret');
    await expect(c.me()).rejects.toMatchObject({ status: 0, code: 'other_server' });
    await expect(c.raw('/api/x')).rejects.toMatchObject({ code: 'other_server' });
    expect(calls).toEqual([]);
    expect(errorMessage(new ApiError(0, { error: 'other_server' }))).toBe(SAYS);
    await createClient(MINE, () => 'tk').me();
    expect(calls).toEqual([MINE + '/api/users/me']);
    expect(c).toBeInstanceOf(ApiClient);
  });

  it('the live feed never starts, not even by "Tentar agora"', async () => {
    const f = new FeedConnection({ serverUrl: OTHER, getToken: () => 'tk', onState: () => {}, onEvent: () => {} });
    f.start();
    f.retryNow();
    await new Promise((r) => setTimeout(r, 20));
    expect(calls).toEqual([]);
  });

  it('an editor session opens no socket', () => {
    const providerFactory = vi.fn();
    expect(() => new EditorSession('v', 'n', 'tk', { username: 'ana' } as never, { serverUrl: OTHER, providerFactory } as never)).toThrow(expect.objectContaining({ code: 'other_server' }));
    expect(providerFactory).not.toHaveBeenCalled();
  });

  it('probe, sign-in, sign-up and an invite through the form', async () => {
    expect(await auth.probeServer(OTHER)).toMatchObject({ ok: false, error: SAYS });
    const who = { serverUrl: OTHER, username: 'ana', password: 'pw', remember: false, publicKey: null };
    await expect(auth.signIn(who)).rejects.toMatchObject({ code: 'other_server' });
    await expect(auth.signUp({ ...who, display_name: 'Ana' })).rejects.toMatchObject({ code: 'other_server' });
    await expect(auth.signUpViaInvite('inv', { ...who, display_name: 'Ana' })).rejects.toMatchObject({ code: 'other_server' });
    expect(calls).toEqual([]);
  });

  it('single sign-on neither leaves for it nor comes back from it', async () => {
    const navigate = vi.fn();
    await expect(startSso({ serverUrl: OTHER, provider: 'p', remember: false, publicKey: null }, { navigate })).rejects.toMatchObject({ code: 'other_server' });
    expect(navigate).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
    for (const hash of ['#sso=code', '#sso_pending=tok&need=link', '#sso_mfa=tok&sso_methods=totp', '#sso_error=x']) {
      sessionStorage.setItem('lumi.sso.pending', JSON.stringify({ serverUrl: OTHER, provider: 'p', verifier: 'v', remember: false, publicKey: null, at: Date.now() }));
      auth.lastError = null;
      expect(await handleSsoReturn(hash)).toBe(true);
      expect(auth.lastError, hash).toBe(SAYS);
      expect(auth.ssoPending).toBeNull();
      expect(sessionStorage.length).toBe(0);
    }
    expect(calls).toEqual([]);
  });
});

describe('links that name another server', () => {
  const link = (s: string) => otherServerLink('https://app.example' + s);
  it('open nothing: the server, its invite and the book link leave the address', () => {
    for (const p of ['server', 'server_url', 'api', 'api_url']) expect(link(`/?${p}=${encodeURIComponent(OTHER)}&invite=t&x=1#/b/v/n`)).toBe('/?x=1');
    expect(link('/?invite=t#/b/v/n?server=other.example')).toBe('/');
    expect(link('/?server=')).toBe('/'); // unreadable counts as another
    expect(link(`/?server=${MINE}&server=${OTHER}`)).toBe('/');
  });
  it('this server by any spelling, and links that name none, are left alone', () => {
    for (const s of ['/', '/?invite=t', '/#/b/v/n', '/?server=LUMI.example.com/&invite=t', `/?api=${encodeURIComponent(MINE + ':443')}`]) expect(link(s), s).toBeNull();
  });
});

describe('what the device holds for another server', () => {
  async function device() {
    const durable = new MemoryStore();
    const row = (m: AccountMeta) => ({ meta: m, token: { iv: 'x', data: 'sealed ' + m.username } });
    await durable.put('accounts', `${MINE}#ana`, { meta: meta(MINE, 'ana'), token: null });
    await durable.put('accounts', `${OTHER}#eva`, row(meta(OTHER, 'eva')));
    // The same federated book on both servers, and one only the other has.
    await durable.put('books', 'fed', book('fed', OTHER, 'eva'));
    await durable.put('books', 'hers', book('hers', OTHER, 'eva'));
    await durable.put('books', 'mine', book('mine', MINE, 'ana'));
    const accounts = new AccountRegistry({ durable, tab: sessionStorage, legacy: localStorage });
    await accounts.init();
    const store = new OfflineStore(new IDBFactory());
    const books = new BooksStore({ accounts, durable, tab: sessionStorage, local: localStorage, offline: store });
    await books.init();
    return { durable, accounts, books, store };
  }

  it('is not listed or counted as usable, and Settings knows how many there are', async () => {
    const { accounts, books } = await device();
    expect(accounts.list.map((a) => a.username)).toEqual(['ana']);
    expect(accounts.held.map((a) => a.username)).toEqual(['eva']);
    expect(accounts.get(`${OTHER}#eva`)).toBeNull();
    expect(books.list.map((b) => b.id)).toEqual(['mine']);
    await expect(accounts.add(meta(OTHER, 'new'), 'tk')).rejects.toMatchObject({ code: 'other_server' });
    await books.refreshAll();
    expect(calls.filter((c) => !c.startsWith(MINE + '/'))).toEqual([]);
  });

  it('stays as it was after this lumi adds, opens and removes its own accounts and books', async () => {
    const { durable, accounts, books } = await device();
    const before = JSON.stringify([await durable.get('accounts', `${OTHER}#eva`), await durable.get('books', 'fed'), await durable.get('books', 'hers')]);
    const key = (await accounts.add(meta(MINE, 'bia'), 'tk')).key;
    books.list = [...books.list, book('fed', MINE, 'bia')];
    books.setActive('fed'); // persists
    await vi.waitFor(async () => expect(await durable.get('books', 'fed@fixed')).toMatchObject({ account: 'bia' }));
    // A reload lists ours once, and theirs not at all.
    const again = new BooksStore({ accounts, durable, tab: sessionStorage, local: localStorage, offline: null });
    await again.init();
    expect(again.list.map((b) => `${b.id} ${b.account}`).sort()).toEqual(['fed bia', 'mine ana']);
    books.removeAccount(key);
    await accounts.forget(key);
    await accounts.forget(`${MINE}#ana`);
    await vi.waitFor(async () => expect(await durable.get('books', 'fed@fixed')).toBeFalsy());
    expect(JSON.stringify([await durable.get('accounts', `${OTHER}#eva`), await durable.get('books', 'fed'), await durable.get('books', 'hers')])).toBe(before);
  });

  it('a tab-only account and its books survive the tab rewrites', async () => {
    const d = new MemoryStore();
    const tab = sessionStorage;
    const eva = { meta: meta(OTHER, 'eva', false), token: null };
    tab.setItem(TAB_ACCOUNTS_KEY, JSON.stringify([eva]));
    tab.setItem(TAB_BOOKS_KEY, JSON.stringify([book('hers', OTHER, 'eva')]));
    const accounts = new AccountRegistry({ durable: d, tab, legacy: localStorage });
    await accounts.init();
    const books = new BooksStore({ accounts, durable: d, tab, local: localStorage, offline: null });
    await books.init();
    await accounts.add(meta(MINE, 'ana', false), 'tk');
    books.list = [book('mine', MINE, 'ana')];
    books.setActive('mine');
    await vi.waitFor(() => expect(JSON.parse(tab.getItem(TAB_BOOKS_KEY)!).map((b: Book) => b.id).sort()).toEqual(['hers', 'mine']));
    expect(JSON.parse(tab.getItem(TAB_ACCOUNTS_KEY)!)).toContainEqual(eva);
    await accounts.forget(`${MINE}#ana`);
    expect(JSON.parse(tab.getItem(TAB_ACCOUNTS_KEY)!)).toEqual([eva]);
  });

  it('keeps offline copies and unsent edits: not swept at boot, not dropped by the cap', async () => {
    const { accounts, books } = await device();
    const store = new OfflineStore(new IDBFactory(), { maxReplicas: 1 });
    const save = (origin: string, userID: string, noteID: string, dirty: boolean) =>
      store.saveReplica({ origin, userID, vaultID: 'hers', noteID }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: noteID, dirty }) });
    await save(OTHER, 'u-eva', 'unsent', true);
    await save(OTHER, 'u-eva', 'clean', false);
    await store.addConflict({ scope: scopeKey(OTHER, 'u-eva'), vaultID: 'hers', noteID: 'unsent', text: 'copy', reason: 'lineage' });
    await save(MINE, 'u-ana', 'm1', false);
    await save(MINE, 'u-ana', 'm2', false);
    await save(MINE, 'u-gone', 'orphan', false);
    const off = new OfflineCoordinator({ store, accounts, books });
    await off.sweep();
    await store.evict();
    const left = (await store.listReplicas()).map((r) => r.noteID).sort();
    expect(left).toEqual(['clean', 'm2', 'unsent']); // our own cap still holds
    expect(await store.listConflicts(scopeKey(OTHER, 'u-eva'))).toHaveLength(1);
    expect(off.strays()).toEqual([]);
  });
});
