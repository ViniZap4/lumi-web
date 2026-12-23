// CRDT-CLIENT-PROTOCOL §12.6.1, T24: a note the server refuses without saying
// why stays on this device and nobody reads it: not opened, listed, copied,
// exported or sent, only counted. Listed again, it is back; a newer entry
// decides about it as always.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { sweepOrphans } from './offline-sweep.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { readRecents, recordRecent } from './home/recents.ts';
import { issueIndex } from './projects2/index-store.ts';
import type { ReadAccess, Tombstone } from './note-loss.ts';
import type { NoteSummary } from './types.ts';

const SERVER = 'https://lumi.example';
const ACCOUNT = { key: 'k', server_url: SERVER, user_id: 'u1' };
const SCOPE = scopeKey(SERVER, 'u1');
const key = (noteID: string): ReplicaKey => ({ origin: SERVER, userID: 'u1', vaultID: 'v1', noteID });
const row = (id: string) => ({ id, path: `${id}.md`, title: id, updated_at: '', created_at: '', vault_id: 'v1' }) as NoteSummary;

let srv: { deleted: Tombstone[]; head: number; read: ReadAccess };
let store: OfflineStore;
let off: OfflineCoordinator;
const start = () =>
  new OfflineCoordinator({
    store,
    accounts: { get: () => ACCOUNT, list: [ACCOUNT] } as never,
    books: { bookForVault: () => ({ id: 'b1' }), accountKeyOf: () => 'k' } as never,
    changes: async (_v, after) => ({ notes: [], deleted: srv.deleted.filter((d) => d.seq > after), files: [], head: srv.head, more: false }),
    canRead: async () => srv.read,
  });
const put = (noteID: string, dirty: boolean, text = `text of ${noteID}`) =>
  store.saveReplica(key(noteID), { localClients: [1], merge: () => ({ state: new Uint8Array(4), text, dirty }) });
const replicas = async () => (await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID).sort();
const copies = async () => (await store.listConflicts(SCOPE)).map((c) => c.text);

/** Two notes seen at change 5; at 6 the server refuses `x` and says nothing. */
async function refused(dirty = true): Promise<void> {
  await put('x', dirty);
  await put('ok', false);
  off.cursorOf = () => 5;
  await off.onFullList('v1', [row('x'), row('ok')]);
  srv.head = 6;
  await off.onFullList('v1', [row('ok')]);
  await off.refreshDirty(SCOPE, 'v1');
}

beforeEach(() => {
  srv = { deleted: [], head: 5, read: 'gone' };
  store = new OfflineStore(new IDBFactory());
  off = start();
});

describe('a note the server refuses without a reason', () => {
  it('stays stored, and no reader of this device gets its text', async () => {
    await refused();
    expect(await replicas()).toEqual(['ok', 'x']);
    expect(await off.replicaText('v1', 'x')).toBeNull();
    expect(await off.replicaText('v1', 'ok')).toBe('text of ok');
    expect(off.lacks).toEqual([]); // nothing with a title
    expect(off.withheldCount('v1')).toBe(1);
  });

  it('is not sent, and not among the edits waiting to be', async () => {
    await refused();
    expect(off.pendingNotes('v1')).toEqual([]);
    await off.refreshAllDirty();
    expect([off.pendingNotes('v1'), off.withheldCount('v1')]).toEqual([[], 1]);
  });

  it('its conflict copies are out of reach too', async () => {
    await store.addConflict({ scope: SCOPE, vaultID: 'v1', noteID: 'x', text: 'older', reason: 'lineage' });
    await refused();
    await off.watchConflicts('v1');
    expect(off.conflicts).toEqual([]);
  });

  it('nor is a copy left behind by a clean replica, or by none, after a rule change', async () => {
    for (const id of ['x', 'y']) await store.addConflict({ scope: SCOPE, vaultID: 'v1', noteID: id, text: 'segredo', reason: 'lineage' });
    await put('x', false);
    await off.onFullList('v1', [row('ok')], { rules: true });
    await off.watchConflicts('v1');
    expect(off.conflicts).toEqual([]);
    expect(await off.unsentOf(ACCOUNT)).toMatchObject({ items: [], withheld: 2 });
    // Shown again by the server: they are back.
    await off.onFullList('v1', [row('ok'), row('x'), row('y')]);
    await off.reloadConflicts();
    expect(off.conflicts).toHaveLength(2);
  });

  it('after a rule, an open editor of a restored server’s note is told to withhold, not to keep', async () => {
    await put('x', true);
    off.cursorOf = () => 50;
    await off.onFullList('v1', [row('x')]);
    srv.head = 20;
    off.cursorOf = () => 20;
    let verdict: unknown;
    const detach = store.attach(key('x'), { kill: () => null, refused: () => void (verdict = off.goneVerdict('v1', 'x')) });
    await off.onFullList('v1', [], { rules: true });
    expect(await verdict).toEqual({ kind: 'withhold' });
    detach();
  });

  it('nor text that waits in the download banner', async () => {
    off.rescueUnsent({ vaultID: 'v1', noteID: 'x', text: 'segredo' }, SCOPE);
    off.rescueUnsent({ vaultID: 'v1', noteID: 'ok', text: 'ok' }, SCOPE);
    await refused();
    expect(off.offers.flatMap((r) => r.items.map((i) => i.text))).toEqual(['ok']);
    await off.onSeen('v1', ['x'], 0);
    await off.refreshDirty(SCOPE, 'v1');
    expect(off.offers).toHaveLength(2);
  });

  it('signing out counts it and exports nothing', async () => {
    await refused();
    expect(await off.unsentOf(ACCOUNT)).toEqual({ items: [], unchecked: false, withheld: 1 });
    expect(await off.wipeAccount(ACCOUNT, 'session_ended')).toEqual([]);
    // One line with the count, and no text.
    expect([off.rescues, await replicas()]).toEqual([[{ id: 1, scope: SCOPE, reason: 'session_ended', items: [], withheld: 1, unread: false }], []]);
  });

  it('nor does a book that was deleted', async () => {
    await refused();
    expect(await off.wipeVault(ACCOUNT, 'v1', 'deleted')).toEqual([]);
    // The count is said (W6), and no text.
    expect(off.rescues).toMatchObject([{ reason: 'revoked', items: [], withheld: 1 }]);
    expect((await store.withheld(SCOPE)).size).toBe(0);
  });

  it('text a live editor still holds is not exported either', async () => {
    await refused();
    const live = { vaultID: 'v1', noteID: 'x', text: 'typed' };
    store.attach(key('x'), { kill: () => live, peek: () => live });
    expect(await off.unsentOf(ACCOUNT)).toMatchObject({ items: [], withheld: 1 });
    expect(await off.wipeAccount(ACCOUNT, 'session_ended')).toEqual([]);
  });

  it('its title leaves the recents and the issue index', async () => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), key: (i: number) => [...mem.keys()][i] ?? null, get length() { return mem.size; } });
    const drop = vi.spyOn(issueIndex, 'dropNotes').mockResolvedValue();
    for (const [vault, note] of [['v1', 'x'], ['v1', 'ok'], ['v2', 'x']]) recordRecent('k', { vault, note, title: note, kind: 'markdown' }, localStorage);
    await refused();
    expect(readRecents('k', localStorage).map((r) => `${r.vault}/${r.note}`).sort()).toEqual(['v1/ok', 'v2/x']);
    expect(drop).toHaveBeenCalledWith(SCOPE, 'v1', ['x']);
    vi.unstubAllGlobals();
    drop.mockRestore();
  });

  it('leaves the list this device keeps, and one another tab wrote back is not read', async () => {
    await off.saveNotesCache('v1', [row('x'), row('ok')]);
    await refused();
    expect((await store.getCache<NoteSummary[]>(SCOPE, 'notes:v1'))?.value.map((n) => n.id)).toEqual(['ok']);
    await off.saveNotesCache('v1', [row('x'), row('ok')]);
    expect((await off.loadNotesCache('v1'))?.list.map((n) => n.id)).toEqual(['ok']);
  });

  it('N1: a catch-up that did not bring it leaves it withheld, and unseen', async () => {
    await refused();
    await off.onSeen('v1', ['x', 'ok'], 9, false, ['ok']);
    expect([await off.replicaText('v1', 'x'), await store.seen(SCOPE, 'v1')]).toEqual([null, { x: 5, ok: 9 }]);
    await off.onSeen('v1', ['x', 'ok'], 10, false, ['x']);
    expect([await off.replicaText('v1', 'x'), await store.seen(SCOPE, 'v1')]).toEqual(['text of x', { x: 10, ok: 10 }]);
  });

  it('when that cannot be read, a sign-out offers nothing stored, and says it did not check', async () => {
    await refused();
    await put('y', true);
    await store.addConflict({ scope: SCOPE, vaultID: 'v1', noteID: 'x', text: 'older', reason: 'lineage' });
    off.rescueUnsent({ vaultID: 'v1', noteID: 'x', text: 'segredo' }, SCOPE);
    off.rescueUnsent({ vaultID: 'v1', noteID: 'z', text: 'typed' }, SCOPE);
    await off.refreshDirty(SCOPE, 'v1');
    const read = vi.spyOn(store, 'withheld').mockRejectedValue(new Error('disk'));
    expect(await off.unsentOf(ACCOUNT)).toMatchObject({ items: [{ noteID: 'z', text: 'typed' }], unchecked: true });
    read.mockRestore();
  });

  it('after a restart the download banner knows it too', async () => {
    await store.markWithheld(SCOPE, 'v1', ['x']); // nothing of it is stored here
    off = start();
    off.rescueUnsent({ vaultID: 'v1', noteID: 'x', text: 'segredo' }, SCOPE);
    await off.refreshAllDirty();
    expect(off.offers).toEqual([]);
  });

  it('is still withheld after a restart, and for an account that left with unsent text', async () => {
    await refused();
    await sweepOrphans(store, new Set());
    off = start();
    await off.refreshAllDirty();
    expect([await off.replicaText('v1', 'x'), off.withheldCount('v1'), off.pendingNotes('v1')]).toEqual([null, 1, []]);
  });

  it('a page that is not the server’s refusal withholds nothing', async () => {
    srv.read = 'unknown';
    await refused();
    expect(await off.goneVerdict('v1', 'x')).toEqual({ kind: 'keep' });
    expect(await off.replicaText('v1', 'x')).toBe('text of x');
  });

  it('after a restore, only what the server cannot know stays readable', async () => {
    await put('old', false);
    await put('new', false);
    off.cursorOf = () => 5;
    await off.onFullList('v1', [row('old'), row('new')]);
    await store.markSeen(SCOPE, 'v1', ['new'], 50);
    srv.head = 20;
    await off.onFullList('v1', []);
    expect(off.lacks.map((l) => l.noteID)).toEqual(['new']);
    expect([await off.replicaText('v1', 'old'), await off.replicaText('v1', 'new')]).toEqual([null, 'text of new']);
  });
});

describe('and then', () => {
  it('listed again, by a full list or by the feed: the text is back, unsent edits too', async () => {
    for (const back of [() => off.onFullList('v1', [row('x'), row('ok')]), () => off.onSeen('v1', ['x', 'ok'], 6), () => off.onSeen('v1', ['x'], 0)]) {
      await refused();
      expect(await off.replicaText('v1', 'x')).toBeNull();
      await back();
      await off.refreshDirty(SCOPE, 'v1');
      expect([await off.replicaText('v1', 'x'), off.pendingNotes('v1'), off.withheldCount('v1')]).toEqual(['text of x', ['x'], 0]);
    }
  });

  it('a newer entry says hidden: it goes', async () => {
    await refused();
    await off.onNotesDeleted('v1', [{ id: 'x', seq: 7, reason: 'hidden' }], 6);
    await off.refreshDirty(SCOPE, 'v1');
    expect([await replicas(), await copies(), off.withheldCount('v1')]).toEqual([['ok'], [], 0]);
  });

  it('a newer entry says deleted: the unsent text becomes a copy that shows', async () => {
    await refused();
    await off.onNotesDeleted('v1', [{ id: 'x', seq: 7, reason: 'deleted' }], 6);
    await off.watchConflicts('v1');
    expect([await replicas(), off.conflicts.map((c) => c.text)]).toEqual([['ok'], ['text of x']]);
  });

  it('a newer entry says re-keyed: it is read under its new id', async () => {
    await refused();
    await off.onNotesDeleted('v1', [{ id: 'x', seq: 7, reason: 'rekeyed', new_id: 'n01' }], 6);
    expect(await off.replicaText('v1', 'n01')).toBe('text of x');
  });
});
