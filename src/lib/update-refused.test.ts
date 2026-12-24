// @vitest-environment jsdom
//
// CRDT-CLIENT-PROTOCOL §5: `4403 update_refused` is about what was sent, not
// about the person. Final: no new dial, and the text stays on the device.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import * as Y from 'yjs';
import { EditorSession, type OfflineOptions } from './editor-session.svelte.ts';
import { errorMessage } from './error-message.ts';
import { OfflineStore, type ReplicaKey } from './offline-store.ts';
import { refused } from './refusal.ts';
import { ApiError } from './types.ts';
import { fakeProviderFactory, fakeServer, type FakeProvider } from '../test/fake-provider.ts';

const ANA = { id: 'u1', username: 'ana', display_name: 'Ana' };
const SERVER = 'https://notes.example.org';
const ROOM = 'n1/sync';
const KEY: ReplicaKey = { origin: SERVER, userID: 'u1', vaultID: 'v1', noteID: 'n1' };
const STORED = 'O servidor não aceitou a última edição desta nota. O texto continua neste aparelho: dá para copiar, mas não editar aqui.';
const HERE = 'O servidor não aceitou a última edição desta nota. O texto está só nesta aba: copie-o antes de fechar.';

let s: EditorSession;
const provider = () => fakeServer.providers.at(-1) as FakeProvider;
const spies = { onRescue: vi.fn(), onConflict: vi.fn(), onUpdateRefused: vi.fn(), canRead: vi.fn(async () => 'yes' as const) };

async function typed(store: OfflineStore, o: Partial<OfflineOptions> = {}): Promise<void> {
  s = new EditorSession('v1', 'n1', 'tk', ANA, {
    serverUrl: SERVER,
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
    offline: {
      store, key: KEY, initial: null, lineage: { epoch: 'e1' }, win: null, ...spies, ...o,
      probe: async () => {
        const d = fakeServer.doc(ROOM);
        return { sv: Y.decodeStateVector(Y.encodeStateVector(d)), text: d.getText('content').toString(), lineage: { epoch: 'e1' } };
      },
    },
  });
  await vi.advanceTimersByTimeAsync(10);
  expect(s.liveSynced).toBe(true);
  fakeServer.swallow = 1;
  s.ytext.insert(4, ' mine');
  provider().serverClose(4403, true, 'update_refused');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  Object.values(spies).forEach((f) => f.mockClear());
  fakeServer.reset();
  fakeServer.seed(ROOM, 'base');
});
afterEach(() => {
  s.destroy();
  fakeServer.reset();
  vi.useRealTimers();
});

describe('4403 update_refused', () => {
  it('no new dial, one sentence, and the text is on the screen and still counts as unsent', async () => {
    await typed(new OfflineStore(null));
    const dials = provider().urls.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    globalThis.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect([provider().urls.length, s.stopped, s.lastError]).toEqual([dials, true, HERE]);
    expect([s.ytext.toString(), s.unsent, s.pending, s.accessLost, s.rejoin]).toEqual(['base mine', true, true, false, false]);
    expect(fakeServer.text(ROOM)).toBe('base');
    expect([s.editable, s.frozen]).toEqual([false, true]); // read-only, on the screen
    expect(spies.onUpdateRefused).toHaveBeenCalledOnce();
    expect([spies.onConflict.mock.calls.length, spies.canRead.mock.calls.length]).toEqual([0, 0]);
  });

  it('nothing stored it: it is offered for download when the note is closed, not dropped', async () => {
    await typed(new OfflineStore(null));
    expect([s.atRisk, s.rescue()]).toEqual([true, false]); // asks first whether the person may read it
    await vi.advanceTimersByTimeAsync(10);
    expect(s.rescue()).toBe(true);
    expect(spies.onRescue).toHaveBeenCalledWith(expect.objectContaining({ noteID: 'n1', text: 'base mine' }));
  });

  it('any other 4403 says that the permission is gone, as before', async () => {
    await typed(new OfflineStore(null));
    s.destroy();
    await typed(new OfflineStore(null));
    const other = new EditorSession('v1', 'n1', 'tk', ANA, { serverUrl: SERVER, providerFactory: fakeProviderFactory(), probeAuth: async () => 'ok' });
    await vi.advanceTimersByTimeAsync(10);
    provider().serverClose(4403);
    expect([other.stopped, other.lastError]).toEqual([true, 'Você não tem mais permissão para editar esta nota.']);
    other.destroy();
  });
});

it('stored on the device, also after the session closed', async () => {
  const store = new OfflineStore(new IDBFactory());
  await typed(store);
  vi.useRealTimers();
  expect([s.lastError, s.frozen]).toEqual([STORED, true]);
  s.destroy();
  await vi.waitFor(async () => expect(await store.loadReplica(KEY, false)).toMatchObject({ text: 'base mine', dirty: true }));
  expect(spies.onRescue).not.toHaveBeenCalled();
});

it('the device stops taking text at that moment: it says that the text is only in this tab', async () => {
  const store = new OfflineStore(new IDBFactory());
  vi.spyOn(store, 'saveReplica').mockResolvedValue(null as never);
  await typed(store);
  vi.useRealTimers();
  await vi.waitFor(() => expect(s.lastError).toBe(HERE));
  vi.restoreAllMocks();
});

it('REST 422 update_refused: a sentence, and never sent again by itself', () => {
  const e = new ApiError(422, { error: 'update_refused' });
  expect([errorMessage(e), refused(e)]).toEqual(['O servidor não aceitou esta edição.', true]);
});
