// @vitest-environment jsdom
//
// LUMI-363, the promise behind the account switch: nothing typed is ever
// lost, and nothing is ever sent as another account. A book switch and an
// account switch end the same way, the pane releases its session, so every
// case here releases a session that still holds unsent text.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { defaultProviderFactory, EditorSession, type ServerProbe } from './editor-session.svelte.ts';
import { OfflineStore, scopeKey, type ReplicaKey, type RescuedText } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { SessionPool } from './session-pool.ts';
import { fakeServer, fakeProviderFactory, type FakeProvider } from '../test/fake-provider.ts';
import { ApiError } from './types.ts';
import type { LossVerdict, ReadAccess } from './note-loss.ts';

const ANA = { id: 'u1', username: 'ana', display_name: 'Ana' };
const ACCOUNT = { server_url: 'https://notes.example.org', user_id: 'u1' };
const ROOM = 'n1/sync';
const KEY: ReplicaKey = { origin: ACCOUNT.server_url, userID: 'u1', vaultID: 'v1', noteID: 'n1' };
const CREATED = '2026-11-01T10:00:00Z';

let networkDown = false;
let token: string | null = 'ana-1';
let rescued: RescuedText[] = [];
let readable: ReadAccess = 'yes';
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
      ? { store, key: KEY, initial, lineage: { createdAt: CREATED }, probe, win: null, confirmDelayMs: 1, onRescue: (i) => rescued.push(i), canRead: async () => readable }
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
  readable = 'yes';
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
      const asked = (await off.unsentOf(ACCOUNT)).items;
      expect(asked.map((i) => i.text)).toEqual(['base typed']);
      pool.release(s); // the switch away
      const other = (await off.unsentOf({ ...ACCOUNT, user_id: 'u2' })).items;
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

describe('session.ended under an open session', () => {
  it('H1: the session never resumes with dead persistence; the next one stores what is typed offline', async () => {
    const store = new OfflineStore(new IDBFactory());
    const off = new OfflineCoordinator({ store });
    const s = await open(store);
    provider().serverClose(4401);
    expect(s.stopped).toBe(true);
    await off.wipeAccount(ACCOUNT, 'session_ended');
    expect(s.persistence!.isKilled).toBe(true);
    expect(s.editable).toBe(false);
    expect(s.rejoin).toBe(true); // the view lets go and builds a new one
    const dials = provider().urls.length;
    off.allowAccount(ACCOUNT); // the same person signs in again
    token = 'ana-2';
    await wait(1300);
    expect(s.stopped).toBe(true);
    expect(provider().urls.length).toBe(dials);
    expect(pool.peek('v1', 'n1')).toBeNull();
    const next = await open(store);
    expect(next).not.toBe(s);
    goOffline();
    next.ytext.insert(4, ' later');
    expect(next.unsent).toBe(true);
    pool.release(next);
    await soon(() => expect(next.isDestroyed).toBe(true));
    expect(await store.loadReplica(KEY, false)).toMatchObject({ text: 'base later', dirty: true });
  });

  it('text typed before the wipe is offered once', async () => {
    const store = new OfflineStore(new IDBFactory());
    const off = new OfflineCoordinator({ store });
    const s = await open(store);
    goOffline();
    s.ytext.insert(4, ' typed');
    await off.wipeAccount(ACCOUNT, 'session_ended');
    expect(off.rescues.map((r) => r.items.map((i) => i.text))).toEqual([['base typed']]);
    pool.release(s);
    expect(s.isDestroyed).toBe(true);
    expect(rescued).toEqual([]);
  });
});

describe('closing the tab', () => {
  it('M1: asks while the last write failed, not while storage takes the text', async () => {
    const store = new OfflineStore(new IDBFactory());
    const s = await open(store);
    await s.persistence!.flush();
    goOffline();
    s.ytext.insert(4, ' a');
    expect(pool.losesOnClose).toBe(false); // `pagehide` stores it
    await s.persistence!.flush();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const save = vi.spyOn(store, 'saveReplica').mockRejectedValue(new Error('QuotaExceededError'));
    s.ytext.insert(6, 'b');
    await s.persistence!.flush();
    expect(s.canStore).toBe(false); // the status label reads the same flag
    expect(pool.losesOnClose).toBe(true);
    save.mockRestore();
    await s.persistence!.flush();
    expect(s.canStore).toBe(true);
    expect(pool.losesOnClose).toBe(false);
  });

  it('asks without storage, and not when nothing was typed', async () => {
    const s = await open(noStorage());
    expect(pool.losesOnClose).toBe(false);
    goOffline();
    s.ytext.insert(4, ' a');
    expect(pool.losesOnClose).toBe(true);
  });
});

describe('M3: a 4403 may mean the note is hidden now (SPEC-ENTERPRISE T24)', () => {
  const refuse = async (r: ReadAccess) => {
    readable = r;
    const s = await open(noStorage());
    goOffline();
    s.ytext.insert(4, ' typed');
    provider().serverClose(4403);
    pool.release(s);
    return s;
  };
  it('read access lost: the text is dropped, never offered', async () => {
    const s = await refuse('no');
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(s.accessLost).toBe(true);
    expect(rescued).toEqual([]);
  });
  it('read access lost: the stored replica goes too', async () => {
    readable = 'no';
    const store = new OfflineStore(new IDBFactory());
    const s = await open(store);
    goOffline();
    s.ytext.insert(4, ' typed');
    await s.persistence!.flush();
    provider().serverClose(4403);
    await soon(() => expect(s.accessLost).toBe(true));
    expect(await store.loadReplica(KEY, false)).toBeNull();
  });
  it('nobody could say: kept in memory, offered once the server says yes', async () => {
    const s = await refuse('unknown');
    await wait(1300);
    expect(s.isDestroyed).toBe(false);
    expect(rescued).toEqual([]);
    readable = 'yes';
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(rescued.map((r) => r.text)).toEqual(['base typed']);
  });
  it('N4: refused, and the reason could not be asked: off the screen, held here, asked again', async () => {
    const s = await open(noStorage());
    const marked: unknown[] = [];
    let verdict: (() => LossVerdict) = () => { throw new Error('db'); };
    Object.assign((s as unknown as { offline: object }).offline, {
      goneVerdict: async () => verdict(),
      onWithheld: async (u: unknown) => { marked.push(u); throw new Error('disk'); }, // nor written down
    });
    goOffline();
    s.ytext.insert(4, ' typed');
    provider().serverClose(4404);
    await soon(() => expect(marked).toEqual([{}]));
    expect(s.accessLost).toBe(true);
    pool.release(s);
    await wait(1200);
    expect([s.isDestroyed, s.ytext.toString(), rescued]).toEqual([false, 'base typed', []]);
    verdict = () => ({ kind: 'drop' });
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(rescued).toEqual([]);
  });
  it('a 404 nobody could explain is not offered either', async () => {
    const s = await open(noStorage());
    let verdict: LossVerdict = { kind: 'keep' };
    (s as unknown as { offline: { goneVerdict: () => Promise<LossVerdict> } }).offline.goneVerdict = async () => verdict;
    goOffline();
    s.ytext.insert(4, ' typed');
    provider().serverClose(4404);
    pool.release(s);
    await wait(1200);
    expect(s.isDestroyed).toBe(false);
    expect(rescued).toEqual([]);
    verdict = { kind: 'drop' };
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(rescued).toEqual([]);
  });
});

describe('M4: text waiting for download belongs to its account', () => {
  const mine = scopeKey(ACCOUNT.server_url, 'u1');
  const other = { ...ACCOUNT, user_id: 'u2' };
  const item = (noteID: string, text: string): RescuedText => ({ vaultID: 'v1', noteID, text });
  it('counts in the sign-out question and leaves with the account', async () => {
    const off = new OfflineCoordinator({ store: noStorage() });
    off.rescueUnsent(item('n1', 'ana'), mine);
    off.rescueUnsent(item('n1', 'eva'), scopeKey(ACCOUNT.server_url, 'u2'));
    expect(((await off.unsentOf(ACCOUNT)).items).map((i) => i.text)).toEqual(['ana']);
    await off.wipeAccount(ACCOUNT, 'signed_out');
    expect(off.rescues.flatMap((r) => r.items.map((i) => i.text))).toEqual(['eva']);
    expect(((await off.unsentOf(other)).items).map((i) => i.text)).toEqual(['eva']);
  });
  it('a book the account may no longer read takes its offers with it', async () => {
    const off = new OfflineCoordinator({ store: noStorage() });
    off.rescueUnsent(item('n1', 'secret'), mine);
    await off.wipeVault(ACCOUNT, 'v1', 'access_lost');
    expect(off.rescues).toEqual([]);
  });
});

describe('N2: two versions of one note', () => {
  it('a rescue never hides the stored replica at sign-out; a live session does', async () => {
    const store = new OfflineStore(new IDBFactory());
    const off = new OfflineCoordinator({ store });
    const s = await open(store);
    goOffline();
    s.ytext.insert(4, ' stored');
    await s.persistence!.flush();
    off.rescueUnsent({ vaultID: 'v1', noteID: 'n1', text: 'base refused' }, scopeKey(ACCOUNT.server_url, 'u1'));
    const texts = async () => (await off.unsentOf(ACCOUNT)).items.map((i) => i.text).sort();
    expect(await texts()).toEqual(['base refused', 'base stored']); // live, not twice
    pool.release(s);
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(await texts()).toEqual(['base refused', 'base stored']);
  });
});

it('N5: a read check nobody can answer is asked at growing intervals', async () => {
  const s = await open(noStorage());
  let asked = 0;
  (s as unknown as { offline: { canRead: () => Promise<ReadAccess> } }).offline.canRead = async () => (asked++, 'unknown');
  goOffline();
  s.ytext.insert(4, ' typed');
  provider().serverClose(4403);
  vi.useFakeTimers();
  try {
    pool.release(s);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(asked).toBeGreaterThan(8);
    expect(asked).toBeLessThan(20); // once a second would be 600
    expect(s.isDestroyed).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

describe('what the switcher says', () => {
  it('L1: a storage read error keeps the live text and says the check failed', async () => {
    const store = new OfflineStore(new IDBFactory());
    const off = new OfflineCoordinator({ store });
    const s = await open(store);
    goOffline();
    s.ytext.insert(4, ' typed');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(store, 'dirtyReplicas').mockRejectedValue(new Error('InvalidStateError'));
    const r = await off.unsentOf(ACCOUNT);
    expect(r.unchecked).toBe(true);
    expect(r.items.map((i) => i.text)).toEqual(['base typed']);
  });

  it('L4: an open note this device cannot store counts as "a enviar"', async () => {
    const off = new OfflineCoordinator({ store: noStorage() });
    pool.onopen = (all) => (off.open = all);
    const s = await open(noStorage());
    expect(off.hasUnsent(ACCOUNT)).toBe(false);
    goOffline();
    s.ytext.insert(4, ' typed');
    expect(off.hasUnsent(ACCOUNT)).toBe(true);
    expect(off.hasUnsent({ ...ACCOUNT, user_id: 'u2' })).toBe(false);
    goOnline();
    await soon(() => expect(off.hasUnsent(ACCOUNT)).toBe(false));
  });
});

it('L6: a held session is asked to settle at growing intervals', () => {
  vi.useFakeTimers();
  try {
    let asked = 0;
    const s = { vaultID: 'v', noteID: 'n', isDestroyed: false, atRisk: true, destroy() {}, settle: async () => void asked++ };
    const p = new SessionPool<typeof s>(0);
    p.release(p.adopt(s));
    vi.advanceTimersByTime(60_000);
    expect(asked).toBeGreaterThanOrEqual(5);
    expect(asked).toBeLessThanOrEqual(8);
    p.clear();
  } finally {
    vi.useRealTimers();
  }
});

it('an epoch change without storage hands the text over instead of merging it', async () => {
  let epoch = 'e1';
  const s = pool.acquire('v1', 'n1', () => new EditorSession('v1', 'n1', token!, ANA, {
    serverUrl: ACCOUNT.server_url,
    providerFactory: fakeProviderFactory(),
    offline: { store: noStorage(), key: KEY, initial: null, lineage: { epoch }, probe: async () => ({ ...(await probe()), lineage: { epoch } }), win: null, confirmDelayMs: 1, onRescue: (i) => rescued.push(i) },
  }));
  await s.whenSynced();
  goOffline();
  s.ytext.insert(4, ' typed');
  epoch = 'e2'; // deleted and created again
  goOnline();
  await soon(() => expect(s.lineageConflict).not.toBeNull());
  expect(rescued.map((r) => r.text)).toEqual(['base typed']);
  expect(fakeServer.text(ROOM)).toBe('base');
});

it('M2: tabs share a note directly only inside one account', () => {
  class Silent extends EventTarget { readyState = 0; close() {} send() {} }
  const make = (scope: string) => {
    const doc = new Y.Doc();
    const p = defaultProviderFactory('ws://x', 'n1/sync', doc, { params: {}, scope, epoch: 'e1', WebSocketImpl: Silent as unknown as typeof WebSocket });
    return { text: doc.getText('content'), destroy: () => p.destroy() };
  };
  const [a, a2, e] = [make('s|u1'), make('s|u1'), make('s|u2')];
  a.text.insert(0, 'ana');
  expect(a2.text.toString()).toBe('ana'); // the same account, two tabs
  expect(e.text.toString()).toBe('');
  for (const x of [a, a2, e]) x.destroy();
});

it('H2: tabs share a note directly only inside one history, and not while it is unknown', () => {
  class Silent extends EventTarget { readyState = 0; close() {} send() {} }
  const make = (epoch?: string) => {
    const doc = new Y.Doc();
    const p = defaultProviderFactory('ws://x', 'n2/sync', doc, { params: {}, scope: 's|u1', epoch, WebSocketImpl: Silent as unknown as typeof WebSocket });
    return { p, text: doc.getText('content') };
  };
  const old = make('e1'); // left in the background when the id got another note
  old.text.insert(0, 'old');
  const [now, fresh, unknown] = [make('e2'), make(), make()];
  expect([now.text.toString(), fresh.text.toString()]).toEqual(['', '']);
  now.text.insert(0, 'new');
  fresh.p.shareAs!('e2'); // the ticket said
  expect(fresh.text.toString()).toBe('new');
  fresh.text.insert(3, '!');
  expect([old, now, fresh, unknown].map((x) => x.text.toString())).toEqual(['old', 'new!', 'new!', '']);
  fresh.p.shareAs!('e3'); // it leaves the channel it was on
  now.text.insert(4, '?');
  expect(fresh.text.toString()).toBe('new!');
  for (const x of [old, now, fresh, unknown]) x.p.destroy();
});
