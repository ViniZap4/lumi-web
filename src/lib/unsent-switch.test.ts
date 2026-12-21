// @vitest-environment jsdom
//
// LUMI-363, the promise behind the account switch: nothing typed is ever
// lost, and nothing is ever sent as another account. A book switch and an
// account switch end the same way, the pane releases its session, so every
// case here releases a session that still holds unsent text.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { EditorSession, type ServerProbe } from './editor-session.svelte.ts';
import { OfflineStore, type ReplicaKey, type RescuedText } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { SessionPool } from './session-pool.ts';
import { fakeServer, fakeProviderFactory, type FakeProvider } from '../test/fake-provider.ts';
import { ApiError } from './types.ts';

const ANA = { id: 'u1', username: 'ana', display_name: 'Ana' };
const ACCOUNT = { server_url: 'https://notes.example.org', user_id: 'u1' };
const ROOM = 'n1/sync';
const KEY: ReplicaKey = { origin: ACCOUNT.server_url, userID: 'u1', vaultID: 'v1', noteID: 'n1' };
const CREATED = '2026-11-01T10:00:00Z';

let networkDown = false;
let token: string | null = 'ana-1';
let rescued: RescuedText[] = [];
let pool: SessionPool<EditorSession>;

const probe = async (): Promise<ServerProbe> => {
  if (networkDown) throw new ApiError(0, { error: 'network_error' });
  const d = fakeServer.doc(ROOM);
  return { sv: Y.decodeStateVector(Y.encodeStateVector(d)), text: d.getText('content').toString(), lineage: { createdAt: CREATED } };
};

async function open(store: OfflineStore | null): Promise<EditorSession> {
  const initial = store ? await store.loadReplica(KEY) : null;
  const s = pool.acquire('v1', 'n1', () => new EditorSession('v1', 'n1', token!, ANA, {
    serverUrl: ACCOUNT.server_url,
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
    getToken: () => token,
    offline: store
      ? { store, key: KEY, initial, lineage: { createdAt: CREATED }, probe, win: null, confirmDelayMs: 1, onRescue: (i) => rescued.push(i) }
      : undefined,
  }));
  await s.whenSynced();
  return s;
}

const provider = (): FakeProvider => fakeServer.providers.at(-1)!;
function goOffline(): void {
  networkDown = true;
  provider().disconnect();
  provider().serverClose(1006);
}
function goOnline(): void {
  networkDown = false;
  provider().connect();
}
const noStorage = () => new OfflineStore(null);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const soon = (fn: () => void) => vi.waitFor(fn, { timeout: 4000, interval: 25 });

beforeEach(() => {
  fakeServer.reset();
  fakeServer.seed(ROOM, 'base');
  pool = new SessionPool<EditorSession>(0);
  networkDown = false;
  token = 'ana-1';
  rescued = [];
});
afterEach(() => {
  pool.clear();
  fakeServer.reset();
});

describe('switching book or account with unsent edits', () => {
  it('persistence on: the device keeps the text and the session may end', async () => {
    const store = new OfflineStore(new IDBFactory());
    const s = await open(store);
    goOffline();
    s.ytext.insert(4, ' typed');
    pool.release(s);
    await soon(() => expect(s.isDestroyed).toBe(true));
    const rec = await store.loadReplica(KEY, false);
    expect(rec!.text).toBe('base typed');
    expect(rec!.dirty).toBe(true);
    // Coming back restores it and sends it.
    networkDown = false;
    const again = await open(store);
    await soon(() => expect(fakeServer.text(ROOM)).toBe('base typed'));
    expect(again.ytext.toString()).toBe('base typed');
  });

  it('persistence on, the write fails: the session is held until it is stored or sent', async () => {
    const store = new OfflineStore(new IDBFactory());
    const s = await open(store);
    await s.persistence!.flush();
    const save = vi.spyOn(store, 'saveReplica').mockRejectedValue(new Error('QuotaExceededError'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    goOffline();
    s.ytext.insert(4, ' typed');
    pool.release(s);
    await wait(1300);
    expect(s.isDestroyed).toBe(false);
    expect(s.atRisk).toBe(true);
    save.mockRestore();
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect((await store.loadReplica(KEY, false))!.text).toBe('base typed');
  });

  it('persistence off, offline: the session is held and sends when the network is back', async () => {
    const held: number[] = [];
    pool.onheld = (l) => held.push(l.length);
    const s = await open(noStorage());
    goOffline();
    s.ytext.insert(4, ' typed');
    pool.release(s);
    await wait(1200);
    expect(s.isDestroyed).toBe(false);
    expect(pool.atRisk).toBe(true);
    expect(held).toEqual([1]);
    goOnline();
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(fakeServer.text(ROOM)).toBe('base typed');
    expect(held).toEqual([1, 0]);
    expect(rescued).toEqual([]);
  });

  it('persistence off, connected: held until the server confirms the last edit', async () => {
    const s = await open(noStorage());
    networkDown = true; // the socket streams, the proof does not arrive
    s.ytext.insert(4, ' typed');
    pool.release(s);
    await wait(60);
    expect(s.isDestroyed).toBe(false);
    networkDown = false;
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(fakeServer.text(ROOM)).toBe('base typed');
  });

  it('no persistence at all (`persistence === null`): offline text is held too', async () => {
    const s = await open(null);
    expect(s.persistence).toBeNull();
    goOffline();
    s.ytext.insert(4, ' typed');
    pool.release(s);
    await wait(60);
    expect(s.isDestroyed).toBe(false);
    goOnline();
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(fakeServer.text(ROOM)).toBe('base typed');
  });

  it('coming back to the note finds the held session, text and all', async () => {
    const store = noStorage();
    const s = await open(store);
    goOffline();
    s.ytext.insert(4, ' typed');
    pool.release(s);
    await wait(30);
    expect(await open(store)).toBe(s);
    expect(s.ytext.toString()).toBe('base typed');
  });

  it('nothing unsent: a switch ends the session at once', async () => {
    const s = await open(noStorage());
    pool.release(s);
    await soon(() => expect(s.isDestroyed).toBe(true));
  });
});

describe('an expired session', () => {
  it('keeps the text and sends it after the same account signs in again', async () => {
    const s = await open(noStorage());
    goOffline();
    s.ytext.insert(4, ' typed');
    networkDown = false;
    provider().serverClose(4401);
    expect(s.stopped).toBe(true);
    pool.release(s); // the book's pane unmounts ("precisa entrar")
    await wait(1200);
    expect(s.isDestroyed).toBe(false);
    expect(rescued).toEqual([]);
    token = 'ana-2';
    await soon(() => expect(fakeServer.text(ROOM)).toBe('base typed'));
    expect(provider().urls.at(-1)).toContain('ana-2');
    await soon(() => expect(s.isDestroyed).toBe(true));
  });

  it('never dials without the account\'s own token', async () => {
    const s = await open(noStorage());
    goOffline();
    s.ytext.insert(4, ' typed');
    provider().serverClose(4401);
    const dials = provider().urls.length;
    token = null; // signed out, or somebody else is behind this key now
    pool.release(s);
    await wait(1300);
    expect(provider().urls.length).toBe(dials);
    expect(fakeServer.text(ROOM)).toBe('base');
    expect(s.isDestroyed).toBe(false);
  });

  it('a refusal for good hands the text over instead of dropping it', async () => {
    const s = await open(noStorage());
    goOffline();
    s.ytext.insert(4, ' typed');
    provider().serverClose(4403);
    pool.release(s);
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(rescued).toEqual([expect.objectContaining({ vaultID: 'v1', noteID: 'n1', text: 'base typed' })]);
  });
});

describe('signing out with unsent edits', () => {
  for (const [name, make] of [['persistence on', () => new OfflineStore(new IDBFactory())], ['persistence off', noStorage]] as const) {
    it(`${name}: the confirmation gets the text typed a moment ago, then the wipe ends the session`, async () => {
      const store = make();
      const off = new OfflineCoordinator({ store });
      const s = await open(store);
      goOffline();
      s.ytext.insert(4, ' typed');
      const asked = await off.pendingForAccount(ACCOUNT);
      expect(asked.map((i) => i.text)).toEqual(['base typed']);
      pool.release(s); // the switch away
      const other = await off.pendingForAccount({ ...ACCOUNT, user_id: 'u2' });
      expect(other).toEqual([]);
      const items = await off.wipeAccount(ACCOUNT, 'signed_out');
      expect(items.map((i) => i.text)).toEqual(['base typed']);
      await soon(() => expect(s.isDestroyed).toBe(true));
      expect(await store.loadReplica(KEY, false)).toBeNull();
      goOnline();
      await wait(30);
      expect(fakeServer.text(ROOM)).toBe('base'); // nothing goes out after a sign-out
    });
  }
});
