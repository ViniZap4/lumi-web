// An account's wipe (sign-out, session.ended, a book taken away) happens
// whatever fails around it, and one that did not end is done at the next start
// (LGPD). Never on what was written after signing in again.

import { IDBFactory, IDBObjectStore, IDBCursor } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { PositionStore } from './reading/positions.ts';
import { toFinish } from './offline-sweep.ts';
import { sessionWorks, wipesLeft } from './wipe-debt.ts';

const wipeOwed = (scope: string, vaultID?: string) => wipesLeft().some((w) => w.scope === scope && w.vaultID === vaultID);

const conv = vi.hoisted(() => ({ broken: false }));
vi.mock('./conv-local.ts', async (orig) => {
  const m = await orig<typeof import('./conv-local.ts')>();
  // A chunk that cannot load: every use of it throws.
  return { ...m, convDrafts: (...a: Parameters<typeof m.convDrafts>) => { if (conv.broken) throw new Error('chunk'); return m.convDrafts(...a); } };
});

const S = 'https://a.example';
const ANA = { server_url: S, user_id: 'u1' };
const BIA = { server_url: S, user_id: 'u10' }; // `u1` starts its id
const ANA_S = scopeKey(S, 'u1');
const BIA_S = scopeKey(S, 'u10');
const keyOf = (userID: string, noteID: string, vaultID = 'v1'): ReplicaKey => ({ origin: S, userID, vaultID, noteID });

let idb: IDBFactory;
let status: 'ok' | 'needs_login';
const signedIn = () => [{ ...ANA, key: 'ana', status }, { ...BIA, key: 'bia', status: 'ok' }];
const page = (factory: IDBFactory = idb, list: unknown[] = signedIn()) => {
  const store = new OfflineStore(factory);
  const off = new OfflineCoordinator({ store, accounts: { list, known: list, unread: false, get: () => null } as never, books: { bookForVault: () => null } as never });
  return { store, off };
};
const type = (store: OfflineStore, k: ReplicaKey, text = `text of ${k.noteID}`) =>
  store.saveReplica(k, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text, dirty: true }) });
const notes = async (store: OfflineStore, scope: string) => (await store.listReplicas(scope)).map((r) => r.noteID).sort();
const closed = () => ({ open: () => { throw new Error('did not open'); } }) as unknown as IDBFactory;

/** The retries of this tab: run by hand. */
let later: [() => void, number][];
function holdRetries(): void {
  later = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((f: () => void, ms?: number) => ((ms ?? 0) >= 2000 ? (later.push([f, ms!]), 0) : real(f, ms))) as never);
}

beforeEach(() => {
  holdRetries();
  conv.broken = false;
  status = 'needs_login';
  localStorage.clear();
  idb = new IDBFactory();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 40)); // the counts are read again a moment later
  vi.restoreAllMocks();
});

describe('W1: the stored text goes first, and nothing keeps it', () => {
  it.each(['session_ended', 'signed_out'] as const)('a part of the app that does not load: the text is erased, the rest at the next start (%s)', async (reason) => {
    const { store, off } = page();
    await type(store, keyOf('u1', 'n1'));
    localStorage.setItem(`lumi.conv.draft:${ANA_S}|v1|n1`, JSON.stringify({ text: 'rascunho' }));
    conv.broken = true;
    expect((await off.wipeAccount(ANA, reason)).map((i) => i.noteID)).toEqual(['n1']);
    expect(await notes(store, ANA_S)).toEqual([]);
    expect(wipeOwed(ANA_S)).toBe(true);
    conv.broken = false;
    const next = page();
    await next.off.sweep();
    expect([wipeOwed(ANA_S), localStorage.getItem(`lumi.conv.draft:${ANA_S}|v1|n1`)]).toEqual([false, null]);
    // The person still gets it, unless they asked to leave.
    expect(next.off.rescues.flatMap((r) => r.items.map((i) => i.text))).toEqual(reason === 'session_ended' ? ['rascunho'] : []);
  });

  it('a book taken away: the same', async () => {
    const { store, off } = page();
    await type(store, keyOf('u1', 'n1'));
    await type(store, keyOf('u1', 'n2', 'v2'));
    conv.broken = true;
    expect(await off.wipeVault(ANA, 'v1', 'removed')).toEqual([]);
    expect([await notes(store, ANA_S), wipeOwed(ANA_S, 'v1')]).toEqual([['n2'], true]);
    conv.broken = false;
    const next = page();
    await next.off.sweep();
    expect([wipeOwed(ANA_S, 'v1'), await notes(next.store, ANA_S), next.off.rescues]).toEqual([false, ['n2'], []]);
  });

  it('no row is read to erase: a cursor and a value that fail stop nothing, in the store and beside it', async () => {
    const { store } = page();
    for (const u of ['u1', 'u10']) await type(store, keyOf(u, 'n1'));
    await store.putCache(ANA_S, 'notes:v1', [{ id: 'n1' }]);
    await store.markWithheld(ANA_S, 'v1', ['n9']);
    await store.addConflict({ scope: ANA_S, vaultID: 'v1', noteID: 'n1', text: 'x', reason: 'lineage' });
    const pos = new PositionStore(idb);
    for (const u of ['u1', 'u10']) await pos.save(keyOf(u, 'n1'), { anchor: {} as never, mode: 'x', wpm: 1, at: 1 });
    const bad = () => { throw new Error('unreadable row'); };
    const spies = [vi.spyOn(IDBObjectStore.prototype, 'openCursor').mockImplementation(bad), vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(bad), vi.spyOn(IDBCursor.prototype, 'continue').mockImplementation(bad)];
    const w = { erased: undefined as boolean | undefined, unread: undefined as boolean | undefined };
    expect(await store.wipeScope(ANA_S, w)).toEqual([]);
    await pos.wipeScope(ANA_S);
    expect(w).toEqual({ erased: true, unread: true });
    for (const s of spies) s.mockRestore();
    expect([await notes(store, ANA_S), await store.listConflicts(ANA_S), await store.getCache(ANA_S, 'notes:v1'), (await store.withheld(ANA_S)).size]).toEqual([[], [], null, 0]);
    // The other account, whose id starts the same, keeps its own.
    expect([await notes(store, BIA_S), !!(await pos.load(keyOf('u10', 'n1'))), await pos.load(keyOf('u1', 'n1'))]).toEqual([['n1'], true, null]);
  });

  it('one part that cannot be erased: the others go, and a text that stays keeps its mark', async () => {
    const { store, off } = page();
    await type(store, keyOf('u1', 'n1'));
    await store.markWithheld(ANA_S, 'v1', ['n1']);
    await store.putCache(ANA_S, 'notes:v1', [{ id: 'n1' }]);
    const real = IDBObjectStore.prototype.delete;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (this: IDBObjectStore, k) {
      if (this.name === 'replicas') throw new Error('disk');
      return real.call(this, k);
    });
    await off.wipeAccount(ANA, 'session_ended');
    expect(await notes(store, ANA_S)).toEqual(['n1']);
    expect([(await store.withheld(ANA_S)).size, await store.getCache(ANA_S, 'notes:v1')]).toEqual([1, null]);
    spy.mockRestore();
    const next = page();
    await next.off.sweep();
    expect([await notes(next.store, ANA_S), (await next.store.withheld(ANA_S)).size, wipesLeft()]).toEqual([[], 0, []]);
    expect(next.off.rescues.map((r) => [r.items, r.withheld])).toEqual([[[], 1]]); // still not shown
  });

  it('the database does not open: signing out says it is not known, and the next start erases', async () => {
    const before = page();
    await type(before.store, keyOf('u1', 'n1'));
    const { off } = page(closed());
    expect(await off.unsentOf(ANA)).toMatchObject({ unchecked: true });
    await off.wipeAccount(ANA, 'signed_out');
    expect(off.rescues).toEqual([]);
    const next = page(idb, []); // the account is not here any more
    await next.off.sweep();
    expect([await notes(next.store, ANA_S), wipeOwed(ANA_S), next.off.rescues]).toEqual([[], false, []]);
  });

  it('the session ended and the database does not open: said once, not at every start', async () => {
    const { off } = page(closed());
    await off.wipeAccount(ANA, 'session_ended');
    expect(off.offers.map((r) => [r.items, r.unread])).toEqual([[[], true]]);
    const next = page(closed());
    await next.off.sweep();
    expect([next.off.rescues, wipeOwed(ANA_S)]).toEqual([[], true]);
  });

  it('a wipe another tab is doing right now is its own; a tab closed halfway leaves it', async () => {
    localStorage.setItem(`lumi.wipe:${ANA_S}#1`, JSON.stringify({ at: Date.now(), say: 'session_ended' }));
    expect(toFinish()).toEqual([]);
    expect(toFinish(Date.now() + 61_000)).toMatchObject([{ scope: ANA_S, say: 'session_ended' }]);
  });
});

describe('W1: signed in again before the retry', () => {
  /** The first wipe erased nothing. */
  async function failed(): Promise<void> {
    await type(page().store, keyOf('u1', 'old'));
    await page(closed()).off.wipeAccount(ANA, 'session_ended');
    expect(wipeOwed(ANA_S)).toBe(true);
  }

  it('what is written from then on stays, at once and at the next starts; the old text is gone', async () => {
    await failed();
    const { store, off } = page();
    off.allowAccount(ANA);
    await type(store, keyOf('u1', 'new')); // right after, waiting for nothing
    expect(await notes(store, ANA_S)).toEqual(['new']);
    for (const s of ['ok', 'needs_login'] as const) {
      status = s;
      const next = page();
      await next.off.sweep();
      expect(await notes(next.store, ANA_S)).toEqual(['new']);
    }
  });

  it('also when the old rows still cannot be erased', async () => {
    await failed();
    const { store, off } = page();
    const spy = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(() => { throw new Error('disk'); });
    off.allowAccount(ANA);
    await type(store, keyOf('u1', 'new'));
    spy.mockRestore();
    await page().off.sweep();
    expect(await notes(store, ANA_S)).toEqual(['new', 'old']);
  });

  it('a wipe still on its way, here or in another tab, stops there', async () => {
    const { store, off } = page();
    await type(store, keyOf('u1', 'old'));
    let go = () => {};
    const slow = new Promise<void>((r) => (go = r));
    const list = store.listConflicts.bind(store);
    vi.spyOn(store, 'listConflicts').mockImplementation(async (...a) => (await slow, list(...a)));
    const wipe = off.wipeAccount(ANA, 'session_ended');
    await new Promise((r) => setTimeout(r, 5));
    const other = page();
    other.off.allowAccount(ANA);
    await type(other.store, keyOf('u1', 'new'));
    localStorage.setItem(`lumi.conv.draft:${ANA_S}|v1|new`, JSON.stringify({ text: 'novo' }));
    go();
    await wipe;
    expect(await notes(other.store, ANA_S)).toEqual(['new']);
    expect(localStorage.getItem(`lumi.conv.draft:${ANA_S}|v1|new`)).not.toBeNull();
  });

  it('signed in where the note of it was not seen: an account that works is left alone', async () => {
    await failed();
    status = 'ok';
    const { store, off } = page();
    await off.sweep();
    expect([await notes(store, ANA_S), wipeOwed(ANA_S)]).toEqual([['old'], false]);
  });

  it('a book the account may read again is not wiped at the next start', async () => {
    const { store } = page();
    await page(closed()).off.wipeVault(ANA, 'v1', 'removed');
    const { at } = wipesLeft()[0];
    sessionWorks(ANA_S, ['v1'], at); // a list asked for before it was taken away
    expect(wipeOwed(ANA_S, 'v1')).toBe(true);
    sessionWorks(ANA_S, ['v1'], at + 1); // any later one
    expect(wipeOwed(ANA_S, 'v1')).toBe(false);
    await type(store, keyOf('u1', 'new'));
    await page().off.sweep();
    expect(await notes(store, ANA_S)).toEqual(['new']);
  });
});

it('a retry for another part does not erase what the store got since', async () => {
  const { store, off } = page();
  await type(store, keyOf('u1', 'old'));
  conv.broken = true;
  await off.wipeVault(ANA, 'v1', 'removed');
  conv.broken = false;
  const next = page();
  await type(next.store, keyOf('u1', 'new')); // the book is still in the cached list
  await next.off.sweep();
  expect([await notes(next.store, ANA_S), wipeOwed(ANA_S, 'v1')]).toEqual([['new'], false]);
});

describe('what the person is told', () => {
  it('W4: text in the banner that is withheld by then does not come back with the wipe', async () => {
    const { store, off } = page();
    off.rescueUnsent({ vaultID: 'v1', noteID: 'n1', text: 'segredo' }, ANA_S);
    off.rescueUnsent({ vaultID: 'v1', noteID: 'n2', text: 'livre' }, ANA_S);
    await store.markWithheld(ANA_S, 'v1', ['n1']);
    await off.refreshAllDirty();
    await off.wipeAccount(ANA, 'session_ended');
    await off.refreshAllDirty();
    await new Promise((r) => setTimeout(r, 40));
    expect(off.offers.flatMap((r) => r.items.map((i) => i.text))).toEqual(['livre']);
    expect(off.offers.map((r) => r.withheld ?? 0)).toEqual([0, 1]);
  });

  it('W6: rows that cannot be read are erased, and it is said', async () => {
    const { store, off } = page();
    await type(store, keyOf('u1', 'n1'));
    const spy = vi.spyOn(store, 'listReplicas').mockRejectedValue(new Error('row'));
    await off.wipeAccount(ANA, 'session_ended');
    spy.mockRestore();
    expect(await notes(store, ANA_S)).toEqual([]);
    expect(off.offers).toMatchObject([{ items: [], withheld: 0, unread: true }]);
  });

  it('W6: a deleted book says how many withheld notes went; access lost says nothing', async () => {
    const { store, off } = page();
    for (const v of ['v1', 'v2']) {
      await type(store, keyOf('u1', 'n1', v), 'segredo');
      await store.markWithheld(ANA_S, v, ['n1']);
    }
    expect(await off.wipeVault(ANA, 'v2', 'removed')).toEqual([]);
    expect(off.rescues).toEqual([]);
    expect(await off.wipeVault(ANA, 'v1', 'deleted')).toEqual([]);
    expect(off.offers).toMatchObject([{ reason: 'revoked', items: [], withheld: 1 }]);
  });
});

describe('F2: after a sign-out, what waited is never sent', () => {
  const COMMENT = `lumi.conv.pending:${ANA_S}|v1|n1`;
  const CAPTURE = `lumi.p2.captures:${ANA_S}|v1`;
  const kept = () => [COMMENT, CAPTURE].filter((k) => localStorage.getItem(k));
  async function ended(reason: 'signed_out' | 'session_ended'): Promise<void> {
    for (const k of [COMMENT, CAPTURE]) localStorage.setItem(k, JSON.stringify([{ key: 'k', line: 'x', args: { body: 'x' } }]));
    conv.broken = true;
    await page().off.wipeAccount(ANA, reason);
    expect(kept()).toHaveLength(2);
  }

  it('signing in erases it at once, though the part that writes it still does not load', async () => {
    await ended('signed_out');
    page().off.allowAccount(ANA);
    expect(kept()).toEqual([]);
  });

  it('so does a start, and the sending itself, with the account still listed', async () => {
    await ended('signed_out');
    const sweep = page(idb, []).off.sweep();
    expect(kept()).toEqual([]); // before anything else runs
    await sweep;
    await ended('signed_out');
    page().off.sendWaiting(ANA);
    expect(kept()).toEqual([]);
  });

  it('a session the server ended keeps it: nobody asked to erase it', async () => {
    await ended('session_ended');
    page().off.allowAccount(ANA);
    expect(kept()).toHaveLength(2);
  });
});

describe('F3: not everything was erased', () => {
  const settle = () => vi.waitFor(() => expect(wipesLeft()).toEqual([]));

  it('it is said, tried again in the same tab, and the line goes', async () => {
    await type(page().store, keyOf('u1', 'n1'));
    let opens = false;
    const { off } = page({ open: (...a: [string, number]) => { if (!opens) throw new Error('no'); return idb.open(...a); } } as never);
    await off.wipeAccount(ANA, 'signed_out');
    expect([off.unerased.length, later.map(([, ms]) => ms)]).toEqual([1, [2000]]);
    opens = true;
    later[0][0]();
    await settle();
    expect([off.unerased, await notes(page().store, ANA_S)]).toEqual([[], []]);
  });

  it('twice and no more, and a line that was read does not come back', async () => {
    const { off } = page(closed());
    await off.wipeAccount(ANA, 'signed_out');
    off.unerased = [];
    later[0][0]();
    await vi.waitFor(() => expect(later.map(([, ms]) => ms)).toEqual([2000, 30_000]));
    later[1][0]();
    await soonAfter();
    expect([later.length, off.unerased, wipesLeft().length]).toEqual([2, [], 1]);
  });

  it('nothing is erased, and nothing said, once the account signed in here', async () => {
    await type(page().store, keyOf('u1', 'n1'));
    const { off } = page(closed());
    await off.wipeAccount(ANA, 'signed_out');
    off.allowAccount(ANA);
    later[0][0]();
    await soonAfter();
    expect([off.unerased, await notes(page().store, ANA_S)]).toEqual([[], ['n1']]);
  });

  it('the storage refuses the marker too: tried again soon, in this tab', async () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    const { off } = page(closed());
    await off.wipeAccount(ANA, 'signed_out');
    expect([off.unerased.length, later.map(([, ms]) => ms), localStorage.length]).toEqual([1, [2000], 0]);
    later[0][0]();
    await soonAfter();
    expect(later).toHaveLength(1);
    spy.mockRestore();
    off.allowAccount(ANA);
  });
  const soonAfter = () => new Promise((r) => setTimeout(r, 20));
});

it('F4: a sign-out that stopped before the account was gone is finished at the next start', async () => {
  const { store } = page();
  await type(store, keyOf('u1', 'n1'));
  localStorage.setItem(`lumi.wipe:${ANA_S}#1`, JSON.stringify({ at: 1, say: 'signed_out' }));
  status = 'ok';
  const list = signedIn();
  const forget = vi.fn(async () => void list.shift());
  const off = new OfflineCoordinator({ store, accounts: { list, known: list, unread: false, get: () => null, forget } as never, books: { bookForVault: () => null } as never });
  await off.sweep();
  expect(forget).toHaveBeenCalledWith('ana');
  expect([await notes(store, ANA_S), wipesLeft()]).toEqual([[], []]);
});

it('F5: a session that works settles what an ended one left, never a sign-out', async () => {
  for (const say of ['session_ended', 'signed_out'] as const) {
    localStorage.clear();
    await page(closed()).off.wipeAccount(ANA, say);
    const { at } = wipesLeft()[0];
    sessionWorks(ANA_S, [], at); // asked before
    expect(wipesLeft()).toHaveLength(1);
    sessionWorks(ANA_S, [], at + 1);
    expect(wipesLeft()).toHaveLength(say === 'signed_out' ? 1 : 0);
  }
});

it('F7: a sweep that fails does not hide what is waiting to be sent', async () => {
  const { store, off } = page();
  await type(store, keyOf('u1', 'n1'));
  vi.spyOn(store, 'deleteWhere').mockRejectedValue(new Error('row'));
  await off.sweep();
  expect(off.pendingNotes('v1', null, ANA_S)).toEqual(['n1']);
});
