// SPEC-ENTERPRISE §8.8, T24: only an entry of `/changes` newer than what this
// device saw of a note says why it is gone; and a server restored from a
// backup takes nothing from the device.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { reallyGone } from './note-merge.ts';
import { markUnsure, payRules, rulesOwed } from './note-loss-store.ts';
import type { ReadAccess, Tombstone } from './note-loss.ts';
import { ApiError, type NoteSummary } from './types.ts';

const SERVER = 'https://lumi.example';
const SCOPE = scopeKey(SERVER, 'u1');
const KEY: ReplicaKey = { origin: SERVER, userID: 'u1', vaultID: 'v1', noteID: 'n1' };

/** What the fake server answers. */
let srv: { notes: Array<{ id: string; change_seq: number }>; deleted: Tombstone[]; head: number; read: ReadAccess; floor?: boolean; down?: boolean | 'whole' };
let store: OfflineStore;
let off: OfflineCoordinator;
const createNote = vi.fn(async (_v: string, _i: unknown) => ({}));
let userID: string;

beforeEach(() => {
  createNote.mockClear();
  userID = 'u1';
  srv = { notes: [], deleted: [], head: 1, read: 'gone' };
  store = new OfflineStore(new IDBFactory());
  off = new OfflineCoordinator({
    store,
    accounts: { get: () => ({ server_url: SERVER, user_id: userID }), list: [], client: () => ({ createNote, ops: async () => { throw new ApiError(404, { error: 'not_found' }); } }) } as never,
    books: { bookForVault: () => ({ id: 'b1' }), accountKeyOf: () => 'k' } as never,
    changes: async (_v, after) => {
      if (srv.down === true || (srv.down === 'whole' && after === 0)) throw new ApiError(500, { error: 'internal' });
      if (srv.floor) throw new ApiError(410, { error: 'resync_required', head: srv.head });
      return { notes: srv.notes.filter((n) => n.change_seq > after) as never, deleted: srv.deleted.filter((d) => d.seq > after), files: [], head: srv.head, more: false };
    },
    canRead: async () => srv.read,
  });
});

const put = (noteID: string, dirty: boolean, text = `text of ${noteID}`) =>
  store.saveReplica({ ...KEY, noteID }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text, dirty }) });
const replicas = async () => (await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID).sort();
const copies = async () => (await store.listConflicts(SCOPE)).map((c) => c.text);
const row = (id: string) => ({ id, path: `${id}.md`, title: id, updated_at: '', created_at: '', vault_id: 'v1' }) as NoteSummary;
/** The book was read up to `seq`, and listed these notes. */
const readUpTo = async (seq: number, ...ids: string[]) => {
  off.cursorOf = () => seq;
  await off.onFullList('v1', ids.map(row));
};

describe('only a newer entry explains', () => {
  // Deleted at 3, made again with the same id at 5, restricted at 7. This
  // server has no `hidden` entry for it: all it shows is the old `deleted`.
  async function madeAgain(dirty: boolean): Promise<void> {
    await put('n1', dirty, 'restricted now');
    await readUpTo(5, 'n1');
    srv = { ...srv, deleted: [{ id: 'n1', seq: 3, reason: 'deleted' }], head: 7 };
  }

  it('an old `deleted` never makes a readable copy of a note that is restricted now', async () => {
    await madeAgain(true);
    expect(await off.goneVerdict('v1', 'n1')).toEqual({ kind: 'withhold' });
    await off.onFullList('v1', []);
    expect(await copies()).toEqual([]);
    expect(await replicas()).toEqual(['n1']);
  });

  it('nor does one a catch-up from the start of the history had cached', async () => {
    await madeAgain(true);
    await off.onNotesDeleted('v1', [{ id: 'n1', seq: 3, reason: 'deleted' }], 0);
    expect(await copies()).toEqual([]);
    expect(await off.goneVerdict('v1', 'n1')).toEqual({ kind: 'withhold' });
  });

  it('when the folder rules changed, unsent text is withheld and no copy is made', async () => {
    await madeAgain(true);
    await off.onFullList('v1', [], { rules: true });
    expect([await copies(), await replicas(), await off.replicaText('v1', 'n1')]).toEqual([[], ['n1'], null]);
  });

  it('the same after a 410 that follows a rule change', async () => {
    await madeAgain(true);
    srv.floor = true;
    await off.onFullList('v1', [], { rules: true });
    expect([await copies(), await replicas(), await off.replicaText('v1', 'n1')]).toEqual([[], ['n1'], null]);
  });

  it('a clean one goes with the rule: it holds nothing unsent', async () => {
    await madeAgain(false);
    await off.onFullList('v1', [], { rules: true });
    expect(await replicas()).toEqual([]);
  });

  it('a newer `hidden` takes the text, a newer `deleted` makes the copy', async () => {
    for (const id of ['hid', 'del']) await put(id, true);
    await readUpTo(5, 'hid', 'del');
    srv = { ...srv, deleted: [{ id: 'hid', seq: 6, reason: 'hidden' }, { id: 'del', seq: 7, reason: 'deleted' }], head: 7 };
    await off.onFullList('v1', []);
    expect([await copies(), await replicas()]).toEqual([['text of del'], []]);
  });

  it('a device that never recorded when it saw the note keeps unsent text', async () => {
    await put('n1', true);
    srv = { ...srv, deleted: [{ id: 'n1', seq: 3, reason: 'deleted' }], head: 7 };
    await off.onFullList('v1', []);
    expect([await copies(), await replicas()]).toEqual([[], ['n1']]);
  });

  it('what the editor was told about a rule does not outlive the note being seen again', async () => {
    await put('n1', true);
    await readUpTo(5, 'n1');
    srv.head = 5;
    const detach = store.attach(KEY, { kill: () => null, refused: () => {} });
    await off.onFullList('v1', [], { rules: true });
    expect(await off.goneVerdict('v1', 'n1')).toEqual({ kind: 'withhold' });
    await readUpTo(9, 'n1');
    srv = { ...srv, deleted: [{ id: 'n1', seq: 10, reason: 'deleted' }], head: 10 };
    expect(await off.goneVerdict('v1', 'n1')).toEqual({ kind: 'copy' });
    detach();
  });
});

describe('a listed id is not gone', () => {
  it('hidden, then listed again: unsent text stays', async () => {
    await put('n1', true);
    await readUpTo(2, 'n1');
    srv = { ...srv, deleted: [{ id: 'n1', seq: 3, reason: 'hidden' }], notes: [{ id: 'n1', change_seq: 4 }], head: 4 };
    expect(await off.goneVerdict('v1', 'n1')).toEqual({ kind: 'keep' });
    await off.onFullList('v1', []);
    expect(await replicas()).toEqual(['n1']);
  });

  it('deleted and listed on one page of /changes: the note stays', () => {
    expect(reallyGone([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }])).toEqual([{ id: 'b' }]);
  });
});

describe('a server restored from a backup', () => {
  async function restored(): Promise<void> {
    await put('clean', false, '# Lista\nleite');
    await put('unsent', true);
    await put('kept', false);
    await readUpTo(50, 'clean', 'unsent', 'kept');
    srv.head = 20;
    off.cursorOf = () => 20;
    await off.onFullList('v1', [row('kept')]);
  }

  it('clean replicas and unsent text stay, nothing is sent, and the person is asked', async () => {
    await restored();
    expect([await replicas(), await copies()]).toEqual([['clean', 'kept', 'unsent'], []]);
    expect(createNote).not.toHaveBeenCalled();
    expect(off.lacks.map((l) => [l.noteID, l.title]).sort()).toEqual([['clean', 'Lista'], ['unsent', 'text of unsent']]);
  });

  it('they stay when the server has counted past what was seen here', async () => {
    await restored();
    srv.head = 90;
    off.cursorOf = () => 90;
    await off.onFullList('v1', [row('kept')]);
    expect(await replicas()).toEqual(['clean', 'kept', 'unsent']);
    expect(off.lacks).toHaveLength(2);
  });

  it('a list that lacks a note, with no word on why, takes nothing either', async () => {
    await put('clean', false);
    await put('unsent', true);
    await readUpTo(5, 'clean', 'unsent');
    srv.head = 90; // restored while this device was away, and busy since
    await off.onFullList('v1', []);
    expect(await replicas()).toEqual(['clean', 'unsent']);
    expect(off.lacks).toEqual([]); // may be hidden: never offered to the book
  });

  it('entries count again from the restored head: a later deletion is believed', async () => {
    await restored();
    srv = { ...srv, deleted: [{ id: 'kept', seq: 21, reason: 'deleted' }], head: 21 };
    await off.onNotesDeleted('v1', srv.deleted, 20);
    expect(await replicas()).toEqual(['clean', 'unsent']);
  });

  it('sent as a new note only when asked; a refusal keeps everything', async () => {
    await restored();
    const l = off.lacks.find((x) => x.noteID === 'clean')!;
    createNote.mockRejectedValueOnce(new ApiError(403, { error: 'capability_missing' }));
    await expect(off.sendAsNew(l, '')).rejects.toThrow();
    expect(await replicas()).toContain('clean');
    await off.sendAsNew(l, '');
    expect(createNote).toHaveBeenLastCalledWith('v1', { title: 'Lista', body: '# Lista\nleite' });
    expect(await replicas()).toEqual(['kept', 'unsent']);
    expect(off.lacks.map((x) => x.noteID)).toEqual(['unsent']);
  });

  it('"not now" keeps the text and does not ask again at the next list', async () => {
    await restored();
    off.dismissLacks('v1');
    await off.onFullList('v1', [row('kept')]);
    expect(off.lacks).toEqual([]);
    expect(await replicas()).toEqual(['clean', 'kept', 'unsent']);
  });

  it('a note the server has again is no longer asked about, and signing out erases it all', async () => {
    await restored();
    await off.onFullList('v1', [row('kept'), row('clean')]);
    expect(off.lacks.map((l) => l.noteID)).toEqual(['unsent']);
    await off.wipeAccount({ server_url: SERVER, user_id: 'u1' }, 'signed_out');
    expect([off.lacks, await store.seen(SCOPE, 'v1'), await off.lackingIDs(SCOPE, 'v1')]).toEqual([[], {}, []]);
  });
});

describe('a round gives a withheld note back only when it may', () => {
  afterEach(() => vi.restoreAllMocks());
  const held = async () => [...(await store.withheld(SCOPE, 'v1'))];
  const since = 1_000;
  beforeEach(async () => {
    await put('n1', true);
    await put('n2', true);
    await store.markWithheld(SCOPE, 'v1', ['n1']);
    off.cursorOf = () => 5;
  });

  it('listed in a round that ran to its end: back', async () => {
    await off.onFullList('v1', [row('n1'), row('n2')], { since });
    expect(await held()).toEqual([]);
  });

  it('W5: a round that was cut gives nothing back, listed or answered', async () => {
    const ask = async (id: string) => (id === 'n1' ? { access: 'unknown' as const, cut: true } : { access: 'yes' as const, note: row(id) });
    await store.markWithheld(SCOPE, 'v1', ['n2', 'n3']);
    await put('n3', true);
    await off.onFullList('v1', [row('n3')], { since, ask });
    expect((await held()).sort()).toEqual(['v1|n1', 'v1|n2', 'v1|n3']);
  });

  it.each([['with a note missing', ['n1']], ['with none missing', ['n1', 'n2']]])('W5: a rule newer than the list keeps it withheld (%s)', async (_n, listed) => {
    await store.oweRules(SCOPE, 'v1'); // now: long after `since`
    await off.onFullList('v1', listed.map(row), { since });
    expect(await held()).toContain('v1|n1');
    // A list asked for after it does give it back.
    await off.onFullList('v1', [row('n1'), row('n2')], { since: Date.now() + 1000 });
    expect(await held()).toEqual([]);
  });

  it('F9: a catch-up asked for before a rule gives nothing back; one asked for after it does', async () => {
    await store.oweRules(SCOPE, 'v1');
    await off.onSeen('v1', ['n1'], 5, false, ['n1'], since);
    expect(await held()).toEqual(['v1|n1']);
    await off.onSeen('v1', ['n1'], 5, false, ['n1'], Date.now() + 1000);
    expect(await held()).toEqual([]);
  });

  it('W5: also a rule that comes while the round asks', async () => {
    const at = Date.now();
    const ask = async () => {
      await store.oweRules(SCOPE, 'v1');
      return { access: 'yes' as const, note: row('n2') };
    };
    await off.onFullList('v1', [row('n1')], { since: at, ask });
    expect(await held()).toEqual(['v1|n1']);
  });
});

describe('the rule change is written down before anything can fail', () => {
  it('W2: the lazy part does not load: the next list is owed to the rule all the same', async () => {
    vi.resetModules();
    vi.doMock('./note-loss.ts', () => { throw new Error('chunk'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { OfflineCoordinator: Fresh } = await import('./offline.svelte.ts');
      const o = new Fresh((off as unknown as { deps: object }).deps);
      await o.onFoldersChanged('v1').catch(() => {});
      expect(await rulesOwed(store, SCOPE, 'v1')).toMatchObject({ asked: [] });
    } finally {
      vi.doUnmock('./note-loss.ts');
      vi.resetModules();
      vi.restoreAllMocks();
    }
  });

  it('W3: a list says when it was judged under a rule only the device remembered', async () => {
    const ruled = vi.fn();
    await off.onFullList('v1', [], { since: 1, ruled });
    expect(ruled).not.toHaveBeenCalled();
    await store.oweRules(SCOPE, 'v1');
    await off.onFullList('v1', [], { since: Date.now() + 1000, ruled });
    expect(ruled).toHaveBeenCalledTimes(1);
    await payRules(store, SCOPE, 'v1', Date.now() + 1000);
  });
});

describe('T24: what a restored server hides is never offered', () => {
  /** Seen here at 50; the server went back to 20 while the book was closed,
   *  and its count is at 21 now. */
  async function closedBook(deleted: Tombstone[] = []): Promise<void> {
    await put('n1', true, 'segredo');
    await readUpTo(50, 'n1');
    srv = { ...srv, deleted, head: 21 };
    off.cursorOf = () => 21;
  }
  const nothingOut = async () => {
    expect(off.lacks).toEqual([]);
    expect(await off.lackingIDs(SCOPE, 'v1')).toEqual([]);
    expect([await off.replicaText('v1', 'n1'), await off.lackingText({ vaultID: 'v1', noteID: 'n1', title: '' }), await copies()]).toEqual([null, null, []]);
    expect(await replicas()).toEqual(['n1']); // and nothing is lost
  };

  it('a rule hid the note at 21, a number below the one seen here', async () => {
    await closedBook([{ id: 'n1', seq: 21, reason: 'hidden' }]);
    await off.onFullList('v1', [], { rules: true });
    await nothingOut();
  });

  it('the same without word of the rule: the `hidden` entry is enough', async () => {
    await closedBook([{ id: 'n1', seq: 21, reason: 'hidden' }]);
    await off.onFullList('v1', []);
    await nothingOut();
  });

  it('the same without the entry: a rule change is enough', async () => {
    await closedBook();
    await off.onFullList('v1', [], { rules: true });
    await nothingOut();
  });

  it('the account may read no note of the book', async () => {
    await closedBook();
    srv.read = 'no';
    await off.onFullList('v1', []);
    await nothingOut();
  });

  it('a note withheld before the restore stays withheld', async () => {
    await put('n1', true, 'segredo');
    await readUpTo(50, 'n1');
    srv.head = 51;
    await off.onFullList('v1', []);
    srv.head = 20;
    off.cursorOf = () => 20;
    await off.onFullList('v1', []);
    await nothingOut();
  });

  it.each([
    ['a rule', () => {}, { rules: true }],
    ['a `hidden` entry', () => void (srv.deleted = [{ id: 'n1', seq: 22, reason: 'hidden' }]), {}],
    ['no access', () => void (srv.read = 'no'), {}],
  ])('one the person is being asked about already leaves the question with %s', async (_n, change, o) => {
    await closedBook();
    await off.onFullList('v1', []);
    expect(off.lacks.map((l) => l.noteID)).toEqual(['n1']);
    srv.head = 22;
    change();
    await off.onFullList('v1', [], o);
    expect([off.lacks, await off.lackingIDs(SCOPE, 'v1'), await off.replicaText('v1', 'n1'), await copies()]).toEqual([[], [], null, []]);
  });

  it('and leaves it with a catch-up too', async () => {
    await closedBook();
    await off.onFullList('v1', []);
    await off.onNotesDeleted('v1', [{ id: 'n1', seq: 22, reason: 'hidden' }], 21);
    expect([off.lacks, await replicas(), await copies()]).toEqual([[], [], []]);
  });

  it('N2: while its history cannot be read, one on offer is not shown, read or sent; then it is asked about again', async () => {
    await closedBook();
    const was = { ...row('n1'), path: 'RH/n1.md', title: 'Salários' };
    await off.onFullList('v1', [], { was: () => was });
    const [l] = off.lacks;
    srv.down = true;
    await off.onFullList('v1', []);
    await nothingOut();
    for (const to of ['RH', '']) await expect(off.sendAsNew(l, to)).rejects.toThrow();
    expect(createNote).not.toHaveBeenCalled();
    srv = { ...srv, down: false, head: 90 }; // the server counted past what was seen here
    off.cursorOf = () => 90;
    await off.onFullList('v1', []);
    expect(off.lacks).toEqual([l]); // its name and folder too
    expect(await off.replicaText('v1', 'n1')).toBe('segredo');
  });

  it.each([
    ['a rule made while it could not be read', [{ id: 'n1', seq: 22, reason: 'hidden' }]],
  ])('N2: %s keeps it out for good', async (_n, deleted) => {
    await closedBook();
    await off.onFullList('v1', []);
    srv.down = true;
    await off.onFullList('v1', []);
    srv = { ...srv, down: false, deleted, head: 22 };
    await off.onFullList('v1', []);
    expect([off.lacks, await off.replicaText('v1', 'n1'), await copies()]).toEqual([[], null, []]);
  });

  describe('R1: a rule change while a note is on offer', () => {
    /** The page is loaded again: only what is on the device is known. */
    const reload = () => {
      const deps = (off as unknown as { deps: object }).deps;
      const cursor = off.cursorOf;
      off = new OfflineCoordinator(deps);
      off.cursorOf = cursor;
    };

    it('takes it back at once, before any list', async () => {
      await closedBook();
      await off.onFullList('v1', []);
      const [l] = off.lacks;
      const done = off.onFoldersChanged('v1');
      expect(off.lacks).toEqual([]);
      await done;
      await nothingOut();
      expect(await off.lackingText(l)).toBeNull();
      await expect(off.sendAsNew(l, 'RH')).rejects.toThrow();
      expect(createNote).not.toHaveBeenCalled();
    });

    it('and for good: no list comes, the page is loaded again, and the next list is an ordinary one', async () => {
      await closedBook();
      await off.onFullList('v1', []);
      expect(off.lacks).toHaveLength(1);
      await off.onFoldersChanged('v1');
      reload();
      for (let i = 0; i < 2; i++) {
        await off.onFullList('v1', [], { since: Date.now() + 1000 });
        await nothingOut();
      }
      expect(await replicas()).toEqual(['n1']); // still on the device
    });

    it('a note not judged yet is judged under it, also after a reload; an editor too', async () => {
      await closedBook();
      await off.onFoldersChanged('v1');
      reload();
      expect(await off.goneVerdict('v1', 'n1')).toEqual({ kind: 'withhold' });
      await off.onFullList('v1', []);
      await nothingOut();
    });

    it('is settled by a list asked for after it, not by one from before', async () => {
      await closedBook();
      await off.onFoldersChanged('v1');
      const { at } = (await rulesOwed(store, SCOPE, 'v1'))!;
      await off.onFullList('v1', [], { since: at - 1 });
      expect(await rulesOwed(store, SCOPE, 'v1')).not.toBeNull();
      await off.onFullList('v1', [], { since: at + 1, ask: async () => ({ access: 'unknown', cut: true }) });
      expect(await rulesOwed(store, SCOPE, 'v1')).not.toBeNull();
      await off.onFullList('v1', [], { since: at + 1 });
      expect(await rulesOwed(store, SCOPE, 'v1')).toBeNull();
      await nothingOut();
    });
  });

  describe('the history could not be read at the first judgement', () => {
    async function failed(down: true | 'whole' = 'whole'): Promise<void> {
      await closedBook();
      srv.down = down;
      await off.onFullList('v1', []);
      await nothingOut();
      expect(await store.seen(SCOPE, 'v1')).toEqual({ n1: 50 }); // still the proof
      srv.down = false;
    }

    it.each([true, 'whole'] as const)('read whole later, with nothing hidden: the person is asked (%s)', async (down) => {
      await failed(down);
      await off.onFullList('v1', [], { was: () => ({ ...row('n1'), path: 'RH/n1.md' }) });
      expect(off.lacks.map((l) => [l.noteID, l.path])).toEqual([['n1', 'RH/n1.md']]);
      expect([await off.replicaText('v1', 'n1'), await store.seen(SCOPE, 'v1')]).toEqual(['segredo', { n1: 21 }]);
    });

    it('the same once the server has counted past what was seen here, when it was known to be behind', async () => {
      await failed();
      srv.head = 90;
      off.cursorOf = () => 90;
      await off.onFullList('v1', []);
      expect(off.lacks).toHaveLength(1);
    });

    it('a `hidden` entry of any number keeps it out', async () => {
      await failed();
      srv.deleted = [{ id: 'n1', seq: 21, reason: 'hidden' }];
      await off.onFullList('v1', []);
      srv.deleted = []; // pruned since: the answer stands
      await off.onFullList('v1', []);
      await nothingOut();
    });

    it('so does a rule change since, whether a list came with it or not', async () => {
      await failed();
      await off.onFoldersChanged('v1');
      await off.onFullList('v1', []);
      await nothingOut();
    });

    it('R1: also one an older list writes down after the change', async () => {
      await failed();
      await off.onFoldersChanged('v1');
      await markUnsure(store, SCOPE, 'v1', [{ noteID: 'n1', title: 'n1', behind: true }]);
      await off.lacking(SCOPE, 'v1', [{ noteID: 'n2', title: 'n2' }]);
      expect([(await store.unsure(SCOPE, 'v1')).size, off.lacks, [...(await store.withheld(SCOPE))].sort()]).toEqual([0, [], ['v1|n1', 'v1|n2']]);
    });

    it('one refused since is not named, though its row is still here', async () => {
      await store.putCache(SCOPE, 'lacking:v1', [{ noteID: 'n1', title: 'segredo' }, { noteID: 'n2', title: 'n2' }]);
      await store.markWithheld(SCOPE, 'v1', ['n1']);
      await off.setLacks(SCOPE, 'v1', (was) => was);
      expect(off.lacks.map((l) => l.title)).toEqual(['n2']);
    });

    it('and the account losing its access to the book', async () => {
      await failed();
      srv.read = 'no';
      await off.onFullList('v1', []);
      await nothingOut();
      srv.read = 'gone';
      await off.onFullList('v1', []);
      await nothingOut();
    });

    it('a server that is not behind explains nothing: withheld for good', async () => {
      await put('n1', true, 'segredo');
      await readUpTo(5, 'n1');
      srv = { ...srv, head: 6, down: true };
      await off.onFullList('v1', []);
      srv.down = false;
      await off.onFullList('v1', []);
      srv.head = 2; // restored only after that
      await off.onFullList('v1', []);
      await nothingOut();
    });

    it('an editor that asks meanwhile is told to withhold, and says so without closing the question', async () => {
      await failed();
      expect(await off.goneVerdict('v1', 'n1')).toMatchObject({ kind: 'withhold', unsure: { behind: true } });
      await off.withhold(SCOPE, 'v1', [], [{ noteID: 'n1', title: 'n1' }]);
      await off.onFullList('v1', []);
      expect(off.lacks).toHaveLength(1);
    });
  });

  it('what is withheld cannot be read on this device: withheld, not offered', async () => {
    await closedBook();
    const read = vi.spyOn(store, 'withheld').mockRejectedValue(new Error('disk'));
    await off.onFullList('v1', []).catch(() => {});
    expect(await off.goneVerdict('v1', 'n1')).toMatchObject({ kind: 'withhold' });
    expect(off.lacks).toEqual([]);
    read.mockRestore();
    await nothingOut();
  });

  it('listed notes count from the lower head, so a later `hidden` takes them', async () => {
    await put('n1', true, 'segredo');
    await readUpTo(50, 'n1');
    srv.head = 20;
    await readUpTo(20, 'n1'); // nothing said "restored": the numbers do
    expect(await store.seen(SCOPE, 'v1')).toEqual({ n1: 20 });
    await off.onNotesDeleted('v1', [{ id: 'n1', seq: 21, reason: 'hidden' }], 20);
    expect([await replicas(), await copies()]).toEqual([[], []]);
  });

  it('a list behind another tab does not lower what was seen', async () => {
    await put('n1', true);
    await readUpTo(50, 'n1');
    srv.head = 50;
    await readUpTo(20, 'n1');
    expect(await store.seen(SCOPE, 'v1')).toEqual({ n1: 50 });
  });
});

describe('another account in the middle', () => {
  it('entries read by one never touch the replicas of the other', async () => {
    const B = scopeKey(SERVER, 'u2');
    for (const id of ['n1', 'n2']) {
      await put(id, true, 'A');
      await store.saveReplica({ ...KEY, userID: 'u2', noteID: id }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: 'B', dirty: true }) });
    }
    await readUpTo(5, 'n1', 'n2');
    const list = store.listReplicas.bind(store);
    vi.spyOn(store, 'listReplicas').mockImplementation(async (...a) => {
      userID = 'u2';
      return list(...a);
    });
    await off.onNotesDeleted('v1', ['n1', 'n2'].map((id) => ({ id, seq: 6, reason: 'hidden' })), 5);
    expect([(await list(SCOPE)).length, (await list(B)).length]).toEqual([0, 2]);
  });

  it('a full list is filed under the account it was read for, and asked about with its client', async () => {
    const asked: string[] = [];
    let bound = 'a';
    const users = { a: 'u1', b: 'u2' } as Record<string, string>;
    const client = (k: string) => ({
      getChanges: async () => (asked.push(k), { notes: [], deleted: [{ id: 'n1', seq: 6, reason: 'hidden' }], files: [], head: 6, more: false }),
      getNote: async () => (asked.push(k), Promise.reject(new ApiError(404, { error: 'not_found' }))),
    });
    off = new OfflineCoordinator({
      store,
      accounts: { get: (k: string) => ({ server_url: SERVER, user_id: users[k] }), list: [], client } as never,
      books: { bookForVault: () => ({ id: 'b1' }), accountKeyOf: () => bound } as never,
    });
    off.cursorOf = () => 5;
    await put('n1', true, 'A');
    await store.saveReplica({ ...KEY, userID: 'u2' }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: 'B', dirty: true }) });
    await store.markSeen(SCOPE, 'v1', ['n1'], 5);
    const p = off.onFullList('v1', []);
    bound = 'b'; // while the lazy part loads
    await p;
    expect(asked.every((k) => k === 'a')).toBe(true);
    expect((await store.listReplicas(scopeKey(SERVER, 'u2'))).map((r) => r.text)).toEqual(['B']);
    expect((await store.withheld(scopeKey(SERVER, 'u2'))).size).toBe(0);
  });

  it('what one saw is not written as seen by the other', async () => {
    await store.saveReplica({ ...KEY, userID: 'u2' }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: 'B', dirty: true }) });
    const p = off.onSeen('v1', ['n1'], 50);
    userID = 'u2';
    await p;
    expect(await store.seen(scopeKey(SERVER, 'u2'), 'v1')).toEqual({});
  });
});
