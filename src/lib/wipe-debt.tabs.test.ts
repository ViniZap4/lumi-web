// Two tabs that wipe the same account, or book, at the same time: neither
// calls the other off, and only signing in again does (F1).

import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { scopeKey, type ReplicaKey } from './offline-store.ts';
import { wipesLeft } from './wipe-debt.ts';

const S = 'https://a.example';
const ANA = { server_url: S, user_id: 'u1' };
const ANA_S = scopeKey(S, 'u1');
const keyOf = (noteID: string): ReplicaKey => ({ origin: S, userID: 'u1', vaultID: 'v1', noteID });
let idb: IDBFactory;

beforeEach(() => {
  localStorage.clear();
  idb = new IDBFactory();
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 40)); // the counts are read again a moment later
  vi.restoreAllMocks();
});

// Each tab is its own copy of the app's modules; the database and the
// localStorage are one.
describe('two tabs at once', () => {
  async function tab() {
    vi.resetModules();
    const { OfflineStore: Store } = await import('./offline-store.ts');
    const { OfflineCoordinator: Coordinator } = await import('./offline.svelte.ts');
    const store = new Store(idb);
    const list = [{ ...ANA, key: 'ana', status: 'needs_login' }];
    const off = new Coordinator({ store, accounts: { list, known: list, unread: false, get: () => null } as never, books: { bookForVault: () => null } as never });
    return { store, off, conv: await import('./conv-local.ts'), memory: (await import('./tab-text.ts')).tabText };
  }
  type Tab = Awaited<ReturnType<typeof tab>>;
  /** Its next wipe stops after it read, before it erases. */
  function hold(t: Tab): () => void {
    let go = () => {};
    const slow = new Promise<void>((r) => (go = r));
    const list = t.store.listConflicts.bind(t.store);
    vi.spyOn(t.store, 'listConflicts').mockImplementationOnce(async (...a) => (await slow, list(...a)));
    return go;
  }
  /** The storage is full: what is typed is in this tab only. */
  function inMemory(t: Tab, noteID: string): void {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    t.conv.saveDraft(ANA_S, 'v1', noteID, { text: 'só aqui', re: null });
    spy.mockRestore();
    expect(t.memory.size).toBe(1);
  }
  const type = (t: Tab, noteID: string) => t.store.saveReplica(keyOf(noteID), { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: noteID, dirty: true }) });
  const notes = async (t: Tab) => (await t.store.listReplicas(ANA_S)).map((r) => r.noteID).sort();
  const soon = () => new Promise((r) => setTimeout(r, 5));
  const wipes = { account: (t: Tab) => t.off.wipeAccount(ANA, 'session_ended'), book: (t: Tab) => t.off.wipeVault(ANA, 'v1', 'removed') };

  it.each(['account', 'book'] as const)('F1: the one that ends first does not call off the other (%s)', async (what) => {
    const [a, b] = [await tab(), await tab()];
    inMemory(b, 'n1');
    const composer = b.conv.wipes(ANA_S, 'v1');
    const go = hold(b);
    const slower = wipes[what](b);
    await soon();
    await wipes[what](a);
    await type(await tab(), 'late'); // b wrote it before it stopped
    go();
    await slower;
    expect(await notes(a)).toEqual([]);
    expect(b.memory.size).toBe(0);
    expect(b.conv.wipes(ANA_S, 'v1')).not.toBe(composer); // an open composer writes nothing back
    expect(wipesLeft()).toEqual([]);
  });

  it('F1: a second end of the session while the first wipe of this tab still runs', async () => {
    const a = await tab();
    const go = hold(a);
    const first = wipes.account(a);
    await soon();
    await wipes.account(a);
    await type(await tab(), 'late');
    go();
    await first;
    expect([await notes(a), wipesLeft()]).toEqual([[], []]);
  });

  it('F1: signed in again in the other tab: what is stored stays, what only this one has goes', async () => {
    const [a, b] = [await tab(), await tab()];
    inMemory(b, 'n1');
    const go = hold(b);
    const wipe = wipes.account(b);
    await soon();
    a.off.allowAccount(ANA);
    await type(a, 'new');
    a.conv.saveDraft(ANA_S, 'v1', 'n2', { text: 'novo', re: null });
    go();
    await wipe;
    expect([await notes(a), a.conv.draftOf(ANA_S, 'v1', 'n2').text]).toEqual([['new'], 'novo']);
    expect([b.memory.size, b.off.unerased, wipesLeft()]).toEqual([0, [], []]);
  });

  it('F1: then signed in here too, while this wipe still runs: what the other tab wrote since stays', async () => {
    const [a, b] = [await tab(), await tab()];
    const go = hold(b);
    const wipe = wipes.account(b);
    await soon();
    a.off.allowAccount(ANA);
    await type(a, 'new');
    b.off.allowAccount(ANA);
    go();
    await wipe;
    await soon();
    expect(await notes(a)).toEqual(['new']);
  });

  it('F1: a wipe that was called off says so, and does not claim to have erased', async () => {
    const a = await tab();
    await type(a, 'n1');
    const w = { still: () => false, erased: undefined as boolean | null | undefined };
    await a.store.wipeScope(ANA_S, w);
    expect([w.erased, await notes(await tab())]).toEqual([null, ['n1']]);
  });
});
