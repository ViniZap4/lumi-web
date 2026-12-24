// @vitest-environment jsdom
//
// editor-loss.ts is a chunk of its own. Where it does not load, nothing is
// merged, sent, shown as a copy or lost: it is all asked about again.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { EditorSession, parts, type OfflineOptions } from './editor-session.svelte.ts';
import type { LossVerdict } from './note-loss.ts';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { SessionPool } from './session-pool.ts';
import { fakeProviderFactory, fakeServer, type FakeProvider } from '../test/fake-provider.ts';

const ANA = { id: 'u1', username: 'ana', display_name: 'Ana' };
const SERVER = 'https://notes.example.org';
const ROOM = 'n1/sync';
const KEY: ReplicaKey = { origin: SERVER, userID: 'u1', vaultID: 'v1', noteID: 'n1' };

let store: OfflineStore;
let s: EditorSession | null = null;
const provider = () => fakeServer.providers.at(-1) as FakeProvider;
const copies = async () => (await store.listConflicts(scopeKey(SERVER, 'u1'))).map((c) => c.text);
const row = async () => (await store.loadReplica(KEY, false))?.text;

async function open(o: Partial<OfflineOptions>): Promise<EditorSession> {
  s = new EditorSession('v1', 'n1', 'tk', ANA, {
    serverUrl: SERVER,
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
    offline: {
      store,
      key: KEY,
      initial: await store.loadReplica(KEY),
      lineage: { epoch: 'e1' },
      probe: async () => {
        const d = fakeServer.doc(ROOM);
        return { sv: Y.decodeStateVector(Y.encodeStateVector(d)), text: d.getText('content').toString(), lineage: { epoch: 'e1' } };
      },
      win: null,
      ...o,
    },
  });
  return s;
}

beforeEach(() => {
  fakeServer.reset();
  fakeServer.seed(ROOM, 'base');
  store = new OfflineStore(new IDBFactory());
});
afterEach(() => {
  s?.destroy();
  s = null;
  fakeServer.reset();
  vi.restoreAllMocks();
});

it('the note is gone and the chunk does not load: off the screen, stored, and asked again', async () => {
  const onWithheld = vi.fn();
  const missing = vi.fn();
  window.addEventListener('part-missing', missing, { once: true });
  const goneVerdict = vi.fn(async () => ({ kind: 'copy' as const }));
  const e = await open({ goneVerdict, onWithheld });
  await vi.waitFor(() => expect(e.liveSynced).toBe(true));
  fakeServer.swallow = 1;
  e.ytext.insert(4, ' mine');
  const load = vi.spyOn(parts, 'loss').mockRejectedValue(new Error('chunk'));
  provider().serverClose(4404);
  await vi.waitFor(() => expect(onWithheld).toHaveBeenCalledWith({}));
  expect(missing).toHaveBeenCalledOnce();
  expect([e.accessLost, e.stopped, goneVerdict.mock.calls.length, await row(), await copies()]).toEqual([true, true, 0, 'base mine', []]);
  load.mockRestore();
  await e.settle();
  expect([goneVerdict.mock.calls.length, await row(), await copies()]).toEqual([1, undefined, ['base mine']]);
});

it('another history and the chunk does not load: no socket, nothing merged; the next dial makes the copy', async () => {
  const doc = new Y.Doc();
  doc.getText('content').insert(0, 'old words');
  await store.saveReplica(KEY, { localClients: [doc.clientID], lineage: { epoch: 'e0' }, merge: () => ({ state: Y.encodeStateAsUpdate(doc), text: 'old words', dirty: true }) });
  const load = vi.spyOn(parts, 'loss').mockRejectedValue(new Error('chunk'));
  const e = await open({});
  await vi.waitFor(() => expect(load).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect([provider().urls.length, e.stopped, e.lineageConflict, fakeServer.text(ROOM), await row(), await copies()]).toEqual([0, false, null, 'base', 'old words', []]);
  load.mockRestore();
  provider().reconnect();
  await vi.waitFor(() => expect(e.lineageConflict).not.toBeNull());
  expect([provider().urls.length, e.stopped, fakeServer.text(ROOM), await row(), await copies()]).toEqual([0, true, 'base', undefined, ['old words']]);
});

it('another history and the chunk does not load: the server is asked again after 10 s, then 20 s, not all the time', async () => {
  const doc = new Y.Doc();
  doc.getText('content').insert(0, 'old words');
  await store.saveReplica(KEY, { localClients: [doc.clientID], lineage: { epoch: 'e0' }, merge: () => ({ state: Y.encodeStateAsUpdate(doc), text: 'old words', dirty: true }) });
  const waits: number[] = [];
  const timeout = globalThis.setTimeout;
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms = 0, ...a: []) => {
    if (ms < 5000 || ms === 8000) return timeout(fn, ms, ...a); // 8 s: the chunk's own limit
    waits.push(ms);
    return timeout(waits.length < 3 ? fn : () => {}, 1);
  }) as typeof setTimeout);
  const load = vi.spyOn(parts, 'loss').mockRejectedValue(new Error('chunk'));
  await open({});
  await vi.waitFor(() => expect(waits).toHaveLength(3));
  expect([waits, load.mock.calls.length]).toEqual([[10_000, 20_000, 40_000], 3]);
});

/** `parts.loss` that loads when the test says so. */
function held() {
  let release = (): void => {};
  const real = parts.loss;
  const gate = new Promise<void>((r) => (release = r));
  const load = vi.spyOn(parts, 'loss').mockImplementation(async () => (await gate, real()));
  return { release, asked: () => vi.waitFor(() => expect(load).toHaveBeenCalled()) };
}
const SCOPE = scopeKey(SERVER, 'u1');
const pause = () => new Promise((r) => setTimeout(r, 30));
const wipes: Array<[string, () => Promise<unknown>]> = [
  ['the account', () => store.wipeScope(SCOPE)],
  ['the account, signed in again since', async () => (await store.wipeScope(SCOPE), store.allowScope(SCOPE))],
  ['the book', () => store.wipeVault(SCOPE, 'v1')],
];
const offers = () => ({ onRescue: vi.fn(), onConflict: vi.fn(), onWithheld: vi.fn(), onAccessLost: vi.fn(async () => {}) });
const calls = (o: ReturnType<typeof offers>) => Object.values(o).map((f) => f.mock.calls.length);

for (const closed of [false, true]) {
  const when = closed ? 'after the session closed' : 'under an open session';
  it.each(wipes)(`S1: the note is gone and %s is erased while the chunk loads, ${when}: no copy, no offer`, async (_n, wipe) => {
    const o = offers();
    const e = await open({ goneVerdict: async () => ({ kind: 'copy' as const }), ...o });
    await vi.waitFor(() => expect(e.liveSynced).toBe(true));
    fakeServer.swallow = 1;
    e.ytext.insert(4, ' mine');
    const part = held();
    provider().serverClose(4404);
    await part.asked();
    if (closed) e.destroy();
    await wipe();
    part.release();
    await pause();
    expect([await copies(), await row(), calls(o)]).toEqual([[], undefined, [0, 0, 0, 0]]);
  });

  it.each(wipes)(`S1: another history and %s is erased while the chunk loads, ${when}: no copy, no offer`, async (_n, wipe) => {
    const doc = new Y.Doc();
    doc.getText('content').insert(0, 'old words');
    await store.saveReplica(KEY, { localClients: [doc.clientID], lineage: { epoch: 'e0' }, merge: () => ({ state: Y.encodeStateAsUpdate(doc), text: 'old words', dirty: true }) });
    const o = offers();
    const part = held();
    const e = await open(o);
    await part.asked();
    if (closed) e.destroy();
    await wipe();
    part.release();
    await pause();
    expect([await copies(), await row(), calls(o), provider().urls.length]).toEqual([[], undefined, [0, 0, 0, 0], 0]);
  });
}

describe('typed while the chunk loads, nothing unsent before', () => {
  const late = async (verdict: LossVerdict, o = offers()) => {
    const e = await open({ goneVerdict: async () => verdict, ...o });
    await vi.waitFor(() => expect(e.liveSynced).toBe(true));
    const part = held();
    provider().serverClose(4404);
    await part.asked();
    expect([e.unsent, e.editable]).toEqual([false, true]);
    e.ytext.insert(4, ' typed');
    return { e, o, release: part.release };
  };

  for (const closed of [false, true]) {
    it(`deleted: one copy with it${closed ? ', also when the session closes meanwhile' : ''}`, async () => {
      const { e, o, release } = await late({ kind: 'copy' });
      if (closed) e.destroy();
      release();
      await vi.waitFor(async () => expect(await copies()).toEqual(['base typed']));
      await pause();
      expect([await copies(), await row(), calls(o)]).toEqual([['base typed'], undefined, [0, 1, 0, 0]]);
    });
  }

  it.each(['keep', 'withhold'] as const)('nobody knows why (%s): it is stored', async (kind) => {
    const { release } = await late(kind === 'keep' ? { kind } : { kind, unsure: {} });
    release();
    await vi.waitFor(async () => expect(await row()).toBe('base typed'));
    expect(await copies()).toEqual([]);
  });

  it('moved: it goes along to the new id', async () => {
    const { release } = await late({ kind: 'move', newID: 'n2' });
    release();
    await vi.waitFor(async () => expect((await store.loadReplica({ ...KEY, noteID: 'n2' }, false))?.text).toBe('base typed'));
    expect(await copies()).toEqual([]);
  });

  it('hidden: nothing is kept or offered', async () => {
    const { e, o, release } = await late({ kind: 'drop' });
    release();
    await vi.waitFor(() => expect(e.accessLost).toBe(true));
    await pause();
    expect([await copies(), await row(), calls(o)]).toEqual([[], undefined, [0, 0, 0, 1]]);
  });

  it('the chunk does not load in 8 s: off the screen, stored, and a copy once it is asked again', async () => {
    const { e, o, release } = await late({ kind: 'copy' });
    await new Promise((r) => setTimeout(r, 7000));
    expect([e.accessLost, e.editable]).toEqual([false, true]);
    await vi.waitFor(() => expect(e.accessLost).toBe(true), { timeout: 3000 });
    await vi.waitFor(async () => expect(await row()).toBe('base typed'));
    expect([await copies(), calls(o)]).toEqual([[], [0, 0, 1, 0]]);
    release(); // too late: nothing happens by itself
    await pause();
    expect([await copies(), await row()]).toEqual([[], 'base typed']);
    await e.settle();
    expect([await copies(), await row()]).toEqual([['base typed'], undefined]);
  }, 20_000);
});

it('S1: a session that only closed while the chunk loads still makes its copy', async () => {
  const o = offers();
  const e = await open({ goneVerdict: async () => ({ kind: 'copy' as const }), ...o });
  await vi.waitFor(() => expect(e.liveSynced).toBe(true));
  fakeServer.swallow = 1;
  e.ytext.insert(4, ' mine');
  const part = held();
  provider().serverClose(4404);
  await part.asked();
  e.destroy();
  part.release();
  await vi.waitFor(async () => expect(await copies()).toEqual(['base mine']));
  expect(calls(o)).toEqual([0, 1, 0, 0]);
});

it('S1: erased while the server says why the note is gone: the same', async () => {
  const o = offers();
  let say = (_v: { kind: 'copy' }): void => {};
  const goneVerdict = vi.fn(() => new Promise<{ kind: 'copy' }>((r) => (say = r)));
  const e = await open({ goneVerdict, ...o });
  await vi.waitFor(() => expect(e.liveSynced).toBe(true));
  fakeServer.swallow = 1;
  e.ytext.insert(4, ' mine');
  provider().serverClose(4404);
  await vi.waitFor(() => expect(goneVerdict).toHaveBeenCalled());
  await store.wipeScope(SCOPE);
  say({ kind: 'copy' });
  await pause();
  expect([await copies(), calls(o)]).toEqual([[], [0, 0, 0, 0]]);
});

it.each([
  ['another book', () => store.wipeVault(SCOPE, 'v2')],
  ['another account', () => store.wipeScope(scopeKey(SERVER, 'u2'))],
] as Array<[string, () => Promise<unknown>]>)('S1: %s is erased while the chunk loads: the copy is made', async (_n, wipe) => {
  const o = offers();
  const e = await open({ goneVerdict: async () => ({ kind: 'copy' as const }), ...o });
  await vi.waitFor(() => expect(e.liveSynced).toBe(true));
  fakeServer.swallow = 1;
  e.ytext.insert(4, ' mine');
  const part = held();
  provider().serverClose(4404);
  await part.asked();
  await wipe();
  part.release();
  await vi.waitFor(async () => expect(await copies()).toEqual(['base mine']));
  expect(calls(o)).toEqual([0, 1, 0, 0]);
});

it.each([
  ['another book', () => store.wipeVault(SCOPE, 'v2')],
  ['another account', () => store.wipeScope(scopeKey(SERVER, 'u2'))],
] as Array<[string, () => Promise<unknown>]>)('S1: another history, and %s is erased while the chunk loads: the copy is made', async (_n, wipe) => {
  const doc = new Y.Doc();
  doc.getText('content').insert(0, 'old words');
  await store.saveReplica(KEY, { localClients: [doc.clientID], lineage: { epoch: 'e0' }, merge: () => ({ state: Y.encodeStateAsUpdate(doc), text: 'old words', dirty: true }) });
  const o = offers();
  const part = held();
  await open(o);
  await part.asked();
  await wipe();
  part.release();
  await vi.waitFor(async () => expect(await copies()).toEqual(['old words']));
  await vi.waitFor(() => expect(calls(o)).toEqual([0, 1, 0, 0]));
});

describe('the text is only in memory, the note is gone and the pane closed: held while it is asked again', () => {
  let pool: SessionPool<EditorSession>;
  /** Unsent text this device cannot store, in a pool as the app has it. */
  const typed = async (o: Partial<OfflineOptions>) => {
    store = new OfflineStore(null);
    pool = new SessionPool<EditorSession>(0);
    const e = pool.adopt(await open(o));
    await vi.waitFor(() => expect(e.liveSynced).toBe(true));
    fakeServer.swallow = 1;
    e.ytext.insert(4, ' mine');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    return e;
  };
  const state = (e: EditorSession) => [e.isDestroyed, pool.losesOnClose];
  const texts = (o: ReturnType<typeof offers>) => o.onRescue.mock.calls.map(([i]) => i.text);
  afterEach(() => {
    vi.useRealTimers();
    pool.clear();
  });

  it('the chunk hangs past its 8 s twice: still held, then offered for download', async () => {
    const o = offers();
    const e = await typed({ goneVerdict: async () => ({ kind: 'copy' as const }), ...o });
    const part = held();
    provider().serverClose(4404);
    await vi.advanceTimersByTimeAsync(8000);
    expect([e.accessLost, o.onWithheld.mock.calls.length]).toEqual([true, 1]);
    pool.release(e); // the pane closes; the pool asks again at once
    for (let i = 0; i < 9; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      expect(state(e)).toEqual([false, true]);
    }
    expect([o.onWithheld.mock.calls.length, texts(o)]).toEqual([2, []]);
    part.release();
    await vi.advanceTimersByTimeAsync(40_000);
    expect([texts(o), ...state(e)]).toEqual([['base mine'], true, false]);
  });

  it('the server takes its time to say why: still held, then offered for download', async () => {
    const o = offers();
    let say = (_v: LossVerdict): void => {};
    const goneVerdict = vi.fn(() => new Promise<LossVerdict>((r) => (say = r)));
    const e = await typed({ goneVerdict, ...o });
    provider().serverClose(4404);
    await vi.waitFor(() => expect(goneVerdict).toHaveBeenCalledOnce());
    say({ kind: 'withhold', unsure: {} });
    await vi.advanceTimersByTimeAsync(0);
    expect(e.accessLost).toBe(true);
    pool.release(e);
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(1000);
      expect(state(e)).toEqual([false, true]);
    }
    expect([goneVerdict.mock.calls.length, texts(o)]).toEqual([2, []]);
    say({ kind: 'copy' });
    await vi.advanceTimersByTimeAsync(2000);
    expect([texts(o), ...state(e)]).toEqual([['base mine'], true, false]);
  });

  it('the answer is that the note is hidden: nothing is offered, and nothing stays held', async () => {
    const o = offers();
    let say = (_v: LossVerdict): void => {};
    const goneVerdict = vi.fn(() => new Promise<LossVerdict>((r) => (say = r)));
    const e = await typed({ goneVerdict, ...o });
    provider().serverClose(4404);
    await vi.waitFor(() => expect(goneVerdict).toHaveBeenCalledOnce());
    say({ kind: 'withhold', unsure: {} });
    await vi.advanceTimersByTimeAsync(0);
    pool.release(e);
    await vi.advanceTimersByTimeAsync(3000);
    say({ kind: 'drop' });
    await vi.advanceTimersByTimeAsync(2000);
    expect([texts(o), ...state(e)]).toEqual([[], true, false]);
  });
});
