// SPEC-ENTERPRISE §8.8, threat T24: offline replicas never keep hidden
// content, and a 404 on a hidden note never becomes a "conflito offline"
// copy. Close 4410 drops the doc and its replica (no copy, no export, no
// reconnect); before a 404 / 4404 turns unsent text into a copy the client
// reads /changes and only `reason: "deleted"` (or no reason, older
// servers) yields one; `hidden` drops, `rekeyed` moves to `new_id`.

import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { EditorSession, parts, FATAL_CLOSE_CODES, type ServerProbe } from './editor-session.svelte.ts';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { findTombstones, verdictOf, readAccess, type ReadAccess, type ChangesFetcher, type LossVerdict, type Tombstone } from './note-loss.ts';
import { fakeServer, fakeProviderFactory, flushMicrotasks } from '../test/fake-provider.ts';
import { ApiError } from './types.ts';

const USER = { id: 'u1', username: 'ana', display_name: 'Ana' };
const ROOM = 'n1/sync';
const SERVER = 'https://lumi.work.com';
const SCOPE = scopeKey(SERVER, 'u1');
const KEY: ReplicaKey = { origin: SERVER, userID: 'u1', vaultID: 'v1', noteID: 'n1' };

let store: OfflineStore;
let networkDown = false;

const probe = async (): Promise<ServerProbe> => {
  if (networkDown) throw new ApiError(0, { error: 'network_error' });
  const d = fakeServer.doc(ROOM);
  const Y = await import('yjs');
  return { sv: Y.decodeStateVector(Y.encodeStateVector(d)), text: d.getText('content').toString(), lineage: {} };
};
const gone = async (): Promise<ServerProbe> => {
  throw new ApiError(404, { error: 'not_found' });
};

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await flushMicrotasks(10);
    await new Promise((r) => setTimeout(r, 5));
  }
}

function open(o: { probe?: () => Promise<ServerProbe>; verdict?: LossVerdict | Promise<LossVerdict> | null; onAccessLost?: () => void; readOnly?: boolean; initial?: any } = {}) {
  return new EditorSession('v1', 'n1', 'tk', USER, {
    serverUrl: SERVER,
    providerFactory: fakeProviderFactory(),
    probeAuth: async () => 'ok',
    readOnly: o.readOnly,
    offline: o.readOnly
      ? undefined
      : {
          store,
          key: KEY,
          initial: o.initial ?? null,
          lineage: {},
          probe: o.probe ?? probe,
          win: null,
          confirmDelayMs: 1,
          goneVerdict: o.verdict === null ? undefined : async () => o.verdict ?? { kind: 'copy' },
          onAccessLost: o.onAccessLost,
        },
  });
}

/** A synced session with an unsent offline edit on the stored replica. */
async function replicaWithUnsentEdit(): Promise<void> {
  fakeServer.seed(ROOM, 'abc');
  const s1 = open();
  await s1.whenSynced();
  s1.destroy();
  await settle();
  networkDown = true;
  const s2 = open({ initial: await store.loadReplica(KEY) });
  await settle();
  s2.ytext.insert(3, 'd');
  await s2.persistence!.flush();
  s2.destroy();
  await settle();
  networkDown = false;
  expect((await store.loadReplica(KEY, false))?.dirty).toBe(true);
}

// Loaded once here: `settle` is a fixed wait, too short for a file on a busy machine.
beforeAll(async () => void (await parts.loss()));
beforeEach(() => {
  fakeServer.reset();
  store = new OfflineStore(new IDBFactory());
  networkDown = false;
});
afterEach(() => fakeServer.reset());

describe('note-loss verdicts', () => {
  it('only deleted (or no reason) is a copy; hidden and unknown drop; rekeyed moves', () => {
    expect(verdictOf({ id: 'a', seq: 1 })).toEqual({ kind: 'copy' });
    expect(verdictOf({ id: 'a', seq: 1, reason: 'deleted' })).toEqual({ kind: 'copy' });
    expect(verdictOf({ id: 'a', seq: 1, reason: 'hidden' })).toEqual({ kind: 'drop' });
    expect(verdictOf({ id: 'a', seq: 1, reason: 'something-new' })).toEqual({ kind: 'drop' });
    expect(verdictOf({ id: 'a', seq: 1, reason: 'rekeyed', new_id: 'n01jf' })).toEqual({ kind: 'move', newID: 'n01jf' });
    expect(verdictOf({ id: 'a', seq: 1, reason: 'rekeyed' })).toEqual({ kind: 'drop' });
    // No tombstone visible to this user: the old path is hidden from them.
    expect(verdictOf(undefined)).toEqual({ kind: 'drop' });
  });

  it('findTombstones pages /changes, keeps the latest entry, maps 410 and errors', async () => {
    const pages: Record<number, any> = {
      0: { notes: [], deleted: [{ id: 'x', seq: 3, reason: 'deleted' }], files: [], head: 9, more: true },
      3: { notes: [], deleted: [{ id: 'x', seq: 7, reason: 'hidden' }, { id: 'other', seq: 8 }], files: [], head: 9, more: false },
    };
    const calls: number[] = [];
    const fetch: ChangesFetcher = async (_v, after) => (calls.push(after), pages[after]);
    const res = await findTombstones(fetch, 'v1', ['x', 'y']);
    expect(calls).toEqual([0, 3]);
    expect(res).toBeInstanceOf(Map);
    const m = res as Map<string, Tombstone>;
    expect(m.get('x')?.reason).toBe('hidden');
    expect(m.has('y')).toBe(false);
    const r410 = await findTombstones(async () => { throw new ApiError(410, { error: 'resync_required' }); }, 'v1', ['x']);
    expect(r410).toBe('resync');
    const rErr = await findTombstones(async () => { throw new ApiError(0, { error: 'network_error' }); }, 'v1', ['x']);
    expect(rErr).toBe('error');
  });
});

describe('close 4410 access_lost', () => {
  it('drops the doc and its replica, never copies, never reconnects', async () => {
    fakeServer.seed(ROOM, 'secret plan');
    let lost = 0;
    const s = open({ onAccessLost: () => void lost++ });
    await s.whenSynced();
    s.ytext.insert(0, 'more ');
    await s.persistence!.flush();
    expect(await store.loadReplica(KEY, false)).not.toBeNull();
    const dials = fakeServer.providers.length;

    fakeServer.providers.at(-1)!.serverClose(4410);
    await settle();

    expect(s.stopped).toBe(true);
    expect(s.accessLost).toBe(true);
    expect(s.editable).toBe(false);
    expect(s.lastError).toBe('Você não tem mais acesso a esta nota.');
    expect(await store.loadReplica(KEY, false)).toBeNull();
    expect(await store.listConflicts(SCOPE)).toEqual([]);
    expect(lost).toBe(1);
    expect(s.unsent).toBe(false);
    await new Promise((r) => setTimeout(r, 50));
    expect(fakeServer.providers.length).toBe(dials); // no new provider / dial
    s.destroy();
  });

  it('a read-only view also stops for good on 4410', async () => {
    fakeServer.seed(ROOM, 'x');
    const s = open({ readOnly: true });
    await s.whenSynced();
    fakeServer.providers.at(-1)!.serverClose(4410);
    await settle();
    expect(s.stopped).toBe(true);
    expect(s.accessLost).toBe(true);
    s.destroy();
  });

  it('the coordinator drops the replica and every conflict copy of the note', async () => {
    const off = coordinator(async () => ({ notes: [], deleted: [], files: [], head: 0, more: false }));
    await store.saveReplica(KEY, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: 'hidden text', dirty: true }) });
    await store.addConflict({ scope: SCOPE, vaultID: 'v1', noteID: 'n1', text: 'older copy', reason: 'lineage' });
    await off.onAccessLost('v1', 'n1');
    expect(await store.loadReplica(KEY, false)).toBeNull();
    expect(await store.listConflicts(SCOPE)).toEqual([]);
  });
});

describe('404 / 4404 before a conflict copy', () => {
  async function goneWith(verdict: LossVerdict | null) {
    await replicaWithUnsentEdit();
    let lost = 0;
    const s = open({ probe: gone, verdict, onAccessLost: () => void lost++, initial: await store.loadReplica(KEY) });
    await settle();
    expect(s.stopped).toBe(true);
    const conflicts = await store.listConflicts(SCOPE);
    s.destroy();
    return { conflicts, lost };
  }

  it('reason deleted → conflict copy, replica dropped', async () => {
    const { conflicts } = await goneWith({ kind: 'copy' });
    expect(conflicts.map((c) => [c.reason, c.text])).toEqual([['deleted', 'abcd']]);
    expect(await store.loadReplica(KEY, false)).toBeNull();
  });

  it('reason hidden → no copy, replica dropped', async () => {
    const { conflicts, lost } = await goneWith({ kind: 'drop' });
    expect(conflicts).toEqual([]);
    expect(lost).toBe(1);
    expect(await store.loadReplica(KEY, false)).toBeNull();
  });

  it('reason rekeyed → the replica moves to the new id, no copy', async () => {
    const { conflicts } = await goneWith({ kind: 'move', newID: 'n01jf8x3' });
    expect(conflicts).toEqual([]);
    expect(await store.loadReplica(KEY, false)).toBeNull();
    const moved = await store.loadReplica({ ...KEY, noteID: 'n01jf8x3' }, false);
    expect(moved?.text).toBe('abcd');
    expect(moved?.dirty).toBe(true);
  });

  it('lookup failed → nothing copied, the replica is kept for later', async () => {
    const { conflicts } = await goneWith({ kind: 'keep' });
    expect(conflicts).toEqual([]);
    expect((await store.loadReplica(KEY, false))?.text).toBe('abcd');
  });
});

describe('a folder rule hid the open note and no 4410 came', () => {
  for (const [name, verdict, copies] of [['hidden: no copy', { kind: 'drop' }, []], ['deleted: a copy', { kind: 'copy' }, ['abcd']]] as const) {
    for (const closes of [false, true]) {
      it(`${name}; the session stops and its replica goes${closes ? ', also when it closes meanwhile' : ''}`, async () => {
        await replicaWithUnsentEdit();
        const s = open({ verdict, initial: await store.loadReplica(KEY) });
        expect(s.unsent).toBe(true);
        store.refused(KEY);
        expect(s.stopped).toBe(true);
        if (closes) s.destroy();
        await settle();
        expect(await store.loadReplica(KEY, false)).toBeNull();
        expect((await store.listConflicts(SCOPE)).map((c) => c.text)).toEqual(copies);
        if (!closes) s.destroy();
      });
    }
  }
});

describe('typed while the session asks why the note is gone', () => {
  /** A session whose verdict waits for `decide`. */
  async function asking(how: 'refused' | '4404') {
    await replicaWithUnsentEdit();
    let decide!: (v: LossVerdict) => void;
    const asked = new Promise<LossVerdict>((r) => (decide = r));
    const s = open({ probe: how === '4404' ? gone : probe, verdict: asked, initial: await store.loadReplica(KEY) });
    if (how === 'refused') store.refused(KEY);
    await vi.waitFor(() => expect(s.stopped).toBe(true));
    return { s, decide };
  }

  for (const how of ['refused', '4404'] as const) {
    it(`${how}: typed, then closed, verdict copy: the copy holds the last keystroke`, async () => {
      const { s, decide } = await asking(how);
      s.ytext.insert(4, 'e');
      s.destroy();
      decide({ kind: 'copy' });
      await settle();
      expect((await store.listConflicts(SCOPE)).map((c) => c.text)).toEqual(['abcde']);
      expect(await store.loadReplica(KEY, false)).toBeNull();
    });

    it(`${how}: still open: the copy holds it too, then the editor is read-only`, async () => {
      const { s, decide } = await asking(how);
      s.ytext.insert(4, 'e');
      expect(s.editable).toBe(true);
      decide({ kind: 'copy' });
      await settle();
      expect((await store.listConflicts(SCOPE)).map((c) => c.text)).toEqual(['abcde']);
      expect([s.editable, s.frozen, s.accessLost]).toEqual([false, true, false]);
      s.destroy();
    });
  }

  it('no answer yet: it stays editable and what is typed is stored', async () => {
    const { s, decide } = await asking('refused');
    decide({ kind: 'keep' });
    await settle();
    expect(s.editable).toBe(true);
    s.ytext.insert(4, 'e');
    s.destroy();
    await settle();
    expect((await store.loadReplica(KEY, false))?.text).toBe('abcde');
  });

  it('hidden: the view drops the text', async () => {
    const { s, decide } = await asking('refused');
    decide({ kind: 'drop' });
    await settle();
    expect([s.editable, s.frozen, s.accessLost]).toEqual([false, false, true]);
    expect(s.lastError).toBe(FATAL_CLOSE_CODES[4410]);
    s.destroy();
  });

  it('refused with nothing unsent: the view drops the text at once', async () => {
    fakeServer.seed(ROOM, 'abc');
    const s = open();
    await s.whenSynced();
    store.refused(KEY);
    expect([s.accessLost, s.editable, s.stopped]).toEqual([true, false, true]);
    await settle();
    expect(await store.loadReplica(KEY, false)).toBeNull();
    s.destroy();
  });

  it('everything deleted and not sent counts as unsent', async () => {
    await putReplica('emptied', '');
    await coordinator(async () => { throw new ApiError(0, { error: 'network_error' }); }).onFullList('v1', []);
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID)).toEqual(['emptied']);
    await coordinator(async () => ({ notes: [], deleted: [], files: [], head: 1, more: false }), 'unknown').onFullList('v1', [], { rules: true });
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID)).toEqual(['emptied']);
    // Deleted for good: nothing to copy.
    await seen('emptied');
    await coordinator(async () => ({ notes: [], deleted: [{ id: 'emptied', seq: 2, reason: 'deleted' }], files: [], head: 2, more: false })).onFullList('v1', []);
    expect(await store.listReplicas(SCOPE, 'v1')).toEqual([]);
    expect(await store.listConflicts(SCOPE)).toEqual([]);
  });
});

function coordinator(changes: ChangesFetcher, read: ReadAccess = 'gone'): OfflineCoordinator {
  const accounts = { get: () => ({ server_url: SERVER, user_id: 'u1' }), list: [] } as any;
  const books = { bookForVault: () => ({ id: 'b1' }), accountKeyOf: () => 'k' } as any;
  return new OfflineCoordinator({ store, accounts, books, changes, canRead: async () => read });
}

/** The note was alive at change `seq`, as far as this device saw. */
const seen = (noteID: string, seq = 1) => store.markSeen(SCOPE, 'v1', [noteID], seq);

async function putReplica(noteID: string, text: string, dirty = true) {
  await store.saveReplica({ ...KEY, noteID }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text, dirty }) });
}

describe('coordinator: tombstones and full lists', () => {
  it('/changes deleted entries: deleted or no reason copy, hidden drops, rekeyed moves', async () => {
    const off = coordinator(async () => { throw new Error('not called'); });
    await putReplica('del', 'deleted text');
    await putReplica('old', 'old-server text');
    await putReplica('hid', 'hidden text');
    await putReplica('rek', 'rekeyed text');
    await store.addConflict({ scope: SCOPE, vaultID: 'v1', noteID: 'hid', text: 'earlier copy', reason: 'lineage' });
    await off.onNotesDeleted('v1', [
      { id: 'del', seq: 2, reason: 'deleted' },
      { id: 'old', seq: 3 },
      { id: 'hid', seq: 4, reason: 'hidden' },
      { id: 'rek', seq: 5, reason: 'rekeyed', new_id: 'nopaque' },
    ], 1);
    const conflicts = (await store.listConflicts(SCOPE)).map((c) => c.text).sort();
    expect(conflicts).toEqual(['deleted text', 'old-server text']);
    const left = (await store.listReplicas(SCOPE, 'v1')).map((r) => [r.noteID, r.text]);
    expect(left).toEqual([['nopaque', 'rekeyed text']]);
  });

  it('a note missing from a full list asks /changes; hidden never copies, unlisted stays', async () => {
    const calls: number[] = [];
    const off = coordinator(async (_v, after) => {
      calls.push(after);
      return { notes: [], deleted: [{ id: 'gone', seq: 5, reason: 'deleted' }, { id: 'hid', seq: 6, reason: 'hidden' }], files: [], head: 6, more: false };
    });
    await putReplica('gone', 'gone text');
    await putReplica('hid', 'hidden text');
    await putReplica('quiet', 'no tombstone for me');
    await putReplica('clean', 'clean', false);
    await putReplica('stay', 'still here');
    for (const id of ['gone', 'hid', 'quiet', 'clean', 'stay']) await seen(id);
    await off.onFullList('v1', [{ id: 'stay' } as any]);
    expect(calls).toEqual([1]); // one lookup for every dirty absent replica
    expect((await store.listConflicts(SCOPE)).map((c) => c.text)).toEqual(['gone text']);
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID).sort()).toEqual(['clean', 'quiet', 'stay']);
  });

  it('a failed lookup keeps the text, and so does a 410: neither says why', async () => {
    let mode: 'error' | '410' = 'error';
    const off = coordinator(async () => {
      throw mode === 'error' ? new ApiError(0, { error: 'network_error' }) : new ApiError(410, { error: 'resync_required' });
    });
    await putReplica('x', 'unsent');
    await off.onFullList('v1', []);
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID)).toEqual(['x']);
    expect(await store.listConflicts(SCOPE)).toEqual([]);
    mode = '410';
    await off.onFullList('v1', []);
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID)).toEqual(['x']);
    expect(await store.listConflicts(SCOPE)).toEqual([]);
  });

  it('a tombstone seen by a catch-up answers the editor without another /changes read', async () => {
    let calls = 0;
    const off = coordinator(async () => (calls++, { notes: [], deleted: [], files: [], head: 0, more: false }));
    await off.onNotesDeleted('v1', [{ id: 'n9', seq: 4, reason: 'hidden' }], 3);
    expect(await off.goneVerdict('v1', 'n9')).toEqual({ kind: 'drop' });
    expect(calls).toBe(0);
    // Folder rules changed: cached tombstones are forgotten.
    await off.onFoldersChanged('v1');
    expect(await off.goneVerdict('v1', 'n9')).toEqual({ kind: 'withhold' }); // no entry now: in doubt
    expect(calls).toBe(1);
  });
});

describe('N1: unsent text is erased only when lumi itself refused the read', () => {
  const quiet: ChangesFetcher = async () => ({ notes: [], deleted: [], files: [], head: 6, more: false });
  const refusal = (status: number, body: object) => readAccess(async () => { throw new ApiError(status, body as never); });

  it('only `capability_missing` for note.read is a no, only lumi\'s own not_found is gone', async () => {
    expect(await refusal(403, { error: 'capability_missing', capability: 'note.read' })).toBe('no');
    expect(await refusal(404, { error: 'not_found' })).toBe('gone');
    expect(await readAccess(async () => ({ id: 'n1' }))).toBe('yes');
    for (const [status, body] of [
      [403, { error: 'mfa_enrolment_required' }],
      [403, { error: 'capability_missing', capability: 'note.edit' }],
      [403, { error: 'forbidden' }],
      [403, { error: 'folder_denied' }],
      [403, { error: 'unknown', detail: 'Forbidden' }], // a body that is not JSON
      [403, { message: 'blocked' }],
      [404, { error: 'unknown', detail: 'Not Found' }],
      [401, { error: 'unauthorized' }],
      [502, { error: 'unknown' }],
      [0, { error: 'network_error' }],
    ] as const) expect(await refusal(status, body), JSON.stringify(body)).toBe('unknown');
    expect(await readAccess(async () => null)).toBe('unknown'); // a 200 page that is not lumi's
  });

  it('missing from the list and without a tombstone: goes only when the note itself is refused', async () => {
    for (const read of ['yes', 'unknown'] as const) {
      await putReplica('q', 'unsent');
      const off = coordinator(quiet, read);
      await off.onFullList('v1', []);
      expect((await store.loadReplica({ ...KEY, noteID: 'q' }, false))?.text).toBe('unsent');
      expect(await store.listConflicts(SCOPE)).toEqual([]);
    }
    await coordinator(quiet, 'no').onFullList('v1', []);
    expect(await store.listReplicas(SCOPE, 'v1')).toEqual([]);
  });

  it('an answer that is not /changes keeps the replica', async () => {
    await putReplica('q', 'unsent');
    await coordinator(async () => null as never).onFullList('v1', []);
    await coordinator(async () => ({}) as never).onFullList('v1', []);
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID)).toEqual(['q']);
  });

  it('a re-keyed note already here: unsent text it does not have becomes a copy', async () => {
    await putReplica('old', 'mine');
    await putReplica('new', 'newer', false);
    await coordinator(quiet).onNotesDeleted('v1', [{ id: 'old', seq: 1, reason: 'rekeyed', new_id: 'new' }], 0);
    expect((await store.listReplicas(SCOPE, 'v1')).map((r) => [r.noteID, r.text])).toEqual([['new', 'newer']]);
    expect((await store.listConflicts(SCOPE)).map((c) => [c.noteID, c.text])).toEqual([['new', 'mine']]);
  });

  it('nobody could explain the 404: what is typed afterwards is still stored', async () => {
    await replicaWithUnsentEdit();
    const s = open({ probe: gone, verdict: { kind: 'keep' }, initial: await store.loadReplica(KEY) });
    await settle();
    s.ytext.insert(4, 'e');
    await s.persistence!.flush();
    s.destroy();
    expect((await store.loadReplica(KEY, false))?.text).toBe('abcde');
  });
});

describe('vault.revoked (T24)', () => {
  it('access lost: replicas go without an export offer; a deleted book still offers it', async () => {
    const off = coordinator(async () => { throw new Error('not called'); });
    await putReplica('a', 'unsent in a book I lost');
    expect(await off.wipeVault({ server_url: SERVER, user_id: 'u1' }, 'v1', 'removed')).toEqual([]);
    expect(off.rescues).toEqual([]);
    expect(await store.listReplicas(SCOPE, 'v1')).toEqual([]);
    await putReplica('b', 'unsent in a deleted book');
    const items = await off.wipeVault({ server_url: SERVER, user_id: 'u1' }, 'v1', 'deleted');
    expect(items.map((i) => i.text)).toEqual(['unsent in a deleted book']);
    expect(off.rescues).toHaveLength(1);
  });
});
