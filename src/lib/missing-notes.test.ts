// @vitest-environment jsdom
//
// A full list read in offset pages can leave out a live note (a delete
// between two pages shifts the rest). A known note missing from it is gone
// only when the server refuses that note itself.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

vi.mock('./api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api.ts')>();
  return { ...actual, listNotes: vi.fn(), getNote: vi.fn(), getNoteContent: vi.fn() };
});

import * as api from './api.ts';
import { notes, type NotesOfflineHooks } from './notes.svelte.ts';
import { noteAccess } from './note-access.svelte.ts';
import { askOnce, readNote, listAll, ASK_MAX, ASK_MS, type ReadAccess } from './note-loss.ts';
import { mergeByID } from './note-merge.ts';
import { ForeignNotes } from './foreign-notes.svelte.ts';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { OfflineCoordinator } from './offline.svelte.ts';
import { ApiError, type NoteSummary } from './types.ts';

const n = (id: string, updated_at = '', title = id): NoteSummary => ({ id, vault_id: 'v1', path: `${id}.md`, title, created_at: '', updated_at });
const page = (list: NoteSummary[]) => ({ notes: list, limit: 200, offset: 0 }) as never;
const notFound = () => new ApiError(404, { error: 'not_found' });
const network = () => new ApiError(0, { error: 'network_error' });
const ids = () => notes.list.map((x) => x.id).sort();

const SERVER = 'https://lumi.example';
const SCOPE = scopeKey(SERVER, 'u1');
const KEY: ReplicaKey = { origin: SERVER, userID: 'u1', vaultID: 'v1', noteID: 'x' };
let store: OfflineStore;
let endResync = (): void => {};

function coordinator(read: ReadAccess | ((id: string) => ReadAccess) = 'gone') {
  const accounts = { get: () => ({ server_url: SERVER, user_id: 'u1' }), list: [] } as never;
  const books = { bookForVault: () => ({ id: 'b1' }), accountKeyOf: () => 'k' } as never;
  return new OfflineCoordinator({
    store, accounts, books,
    changes: async () => ({ notes: [], deleted: [], files: [], head: 1, more: false }),
    canRead: async (_v, id) => (typeof read === 'function' ? read(id) : read),
  });
}
const put = (noteID: string, dirty: boolean) =>
  store.saveReplica({ ...KEY, noteID }, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text: `text of ${noteID}`, dirty }) });
const replicas = async () => (await store.listReplicas(SCOPE, 'v1')).map((r) => r.noteID).sort();

const quiet: NotesOfflineHooks = {
  loadNotesCache: async () => null,
  saveNotesCache: async () => {},
  onFullList: async () => [],
  replicaText: async () => null,
};

async function openWith(...list: NoteSummary[]): Promise<void> {
  vi.mocked(api.listNotes).mockResolvedValue(page(list));
  await notes.openVault('v1');
}

beforeEach(async () => {
  store = new OfflineStore(new IDBFactory());
  for (const f of [api.listNotes, api.getNote, api.getNoteContent]) vi.mocked(f).mockReset();
  vi.mocked(api.getNoteContent).mockImplementation(async (_v, id) => ({ id, vault_id: 'v1', path: `${id}.md`, frontmatter: {}, body: `body ${id}` }));
  noteAccess.forget();
  endResync();
  notes.offlineHooks = quiet;
  notes.onSelectedGone = null;
  await notes.openVault(null);
});
afterEach(() => {
  vi.useRealTimers();
  endResync();
  notes.offlineHooks = null;
});

describe('a known note missing from a full list', () => {
  it('200: it joins the list again; 404: it stays out', async () => {
    await openWith(n('a'), n('live'), n('gone'));
    vi.mocked(api.getNote).mockImplementation(async (_v, id) => {
      if (id === 'live') return n('live', '', 'Live, renamed');
      throw notFound();
    });
    vi.mocked(api.listNotes).mockResolvedValue(page([n('a')]));
    await notes.refresh();
    await notes.settled;
    expect(ids()).toEqual(['a', 'live']);
    expect(notes.list.find((x) => x.id === 'live')?.title).toBe('Live, renamed');
  });

  it('the list shows without waiting for the answers', async () => {
    await openWith(n('a'), n('b'));
    vi.mocked(api.getNote).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.listNotes).mockResolvedValue(page([n('a'), n('c')]));
    await notes.refresh();
    expect(ids()).toEqual(['a', 'c']);
    expect(notes.loadingList).toBe(false);
  });

  it('the open note stays open while asked, closes on a 404, stays on any other answer', async () => {
    for (const [answer, open] of [[async () => n('b'), true], [async () => { throw notFound(); }, false], [async () => { throw new ApiError(500, { error: 'internal' }); }, true], [async () => { throw network(); }, true]] as const) {
      await notes.openVault(null);
      await openWith(n('a'), n('b'));
      await notes.select('b');
      const gone = vi.fn(() => false);
      notes.onSelectedGone = gone;
      vi.mocked(api.getNote).mockImplementation(answer);
      vi.mocked(api.listNotes).mockResolvedValue(page([n('a')]));
      await notes.refresh();
      expect(notes.selected?.id).toBe('b');
      expect(gone).not.toHaveBeenCalled();
      await notes.settled;
      expect(notes.selectedID).toBe(open ? 'b' : null);
      expect(notes.selected?.id ?? null).toBe(open ? 'b' : null);
      expect(notes.content?.body ?? null).toBe(open ? 'body b' : null);
      expect(gone).toHaveBeenCalledTimes(open ? 0 : 1);
    }
  });

  it('after a folder rule the open note closes unless the server still serves it (SPEC-ENTERPRISE §8.8)', async () => {
    for (const [answer, open] of [[async () => n('b'), true], [async () => { throw notFound(); }, false], [async () => { throw network(); }, false]] as const) {
      endResync();
      await notes.openVault(null);
      await openWith(n('a'), n('b'));
      await notes.select('b');
      endResync = noteAccess.beginResync('v1');
      vi.mocked(api.getNote).mockImplementation(answer);
      vi.mocked(api.listNotes).mockResolvedValue(page([n('a')]));
      await notes.refresh();
      await notes.settled;
      expect(notes.selectedID).toBe(open ? 'b' : null);
      expect(ids()).toEqual(open ? ['a', 'b'] : ['a']);
    }
  });

  it('an older answer does not replace a row the feed updated meanwhile', async () => {
    await openWith(n('a'), n('b', '2026-01-01T00:00:00Z', 'first'));
    await notes.select('b');
    let answer!: (x: NoteSummary) => void;
    vi.mocked(api.getNote).mockReturnValue(new Promise((r) => (answer = r)));
    vi.mocked(api.listNotes).mockResolvedValue(page([n('a')]));
    await notes.refresh();
    await vi.waitFor(() => expect(api.getNote).toHaveBeenCalled());
    notes.applyChanges('v1', [n('b', '2026-01-03T00:00:00Z', 'newest')], []);
    answer(n('b', '2026-01-02T00:00:00Z', 'older'));
    await notes.settled;
    expect(notes.selected?.title).toBe('newest');
  });

  it('a note deleted while it was asked for does not come back', async () => {
    await openWith(n('a'), n('b'));
    let answer!: (x: NoteSummary) => void;
    vi.mocked(api.getNote).mockReturnValue(new Promise((r) => (answer = r)));
    vi.mocked(api.listNotes).mockResolvedValue(page([n('a')]));
    await notes.refresh();
    await vi.waitFor(() => expect(api.getNote).toHaveBeenCalled());
    notes.applyChanges('v1', [], [{ id: 'b' }]);
    answer(n('b'));
    await notes.settled;
    expect(ids()).toEqual(['a']);
  });

  it('an answer for a book no longer open is dropped', async () => {
    await openWith(n('a'), n('b'));
    let answer!: (x: NoteSummary) => void;
    vi.mocked(api.getNote).mockReturnValue(new Promise((r) => (answer = r)));
    vi.mocked(api.listNotes).mockResolvedValue(page([n('a')]));
    await notes.refresh();
    const settled = notes.settled;
    await vi.waitFor(() => expect(api.getNote).toHaveBeenCalled());
    vi.mocked(api.listNotes).mockResolvedValue(page([n('z')]));
    await notes.openVault('v2');
    answer(n('b'));
    await settled;
    expect(ids()).toEqual(['z']);
  });
});

describe('the requests are bounded', () => {
  const run = (count: number, read: (id: string, s: AbortSignal) => Promise<NoteSummary>) => {
    const ask = askOnce((id, s) => readNote(() => read(id, s)));
    return Promise.all(Array.from({ length: count }, (_, i) => ask(`n${i}`)));
  };

  it('at most ASK_MAX, a few at a time, one per note', async () => {
    let now = 0;
    let most = 0;
    const get = vi.fn(async (id: string) => {
      most = Math.max(most, ++now);
      await Promise.resolve();
      now--;
      return n(id);
    });
    const out = await run(ASK_MAX + 50, get);
    expect(get).toHaveBeenCalledTimes(ASK_MAX);
    expect(most).toBeLessThanOrEqual(6);
    expect(out.filter((a) => a.access === 'yes')).toHaveLength(ASK_MAX);
    expect(out.at(-1)?.access).toBe('unknown');
    const ask = askOnce((id) => readNote(() => get(id)));
    get.mockClear();
    await Promise.all([ask('same'), ask('same')]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('stop at the first network error, and at a 401 or 429', async () => {
    for (const e of [network(), new ApiError(401, { error: 'unauthorized' }), new ApiError(429, { error: 'too_many_requests' })]) {
      const get = vi.fn(async () => { throw e; });
      const out = await run(80, get);
      expect(get.mock.calls.length).toBeLessThanOrEqual(6);
      expect(out.every((a) => a.access === 'unknown')).toBe(true);
    }
  });

  it('one note the server fails on does not stop the others', async () => {
    const out = await run(20, async (id) => {
      if (id === 'n0') throw new ApiError(500, { error: 'internal' });
      return n(id);
    });
    expect(out.filter((a) => a.access === 'yes')).toHaveLength(19);
  });

  it('a server that never answers ends the round after ASK_MS', async () => {
    vi.useFakeTimers();
    const get = vi.fn(() => new Promise<NoteSummary>(() => {}));
    const p = run(20, get);
    await vi.advanceTimersByTimeAsync(ASK_MS);
    expect((await p).every((a) => a.access === 'unknown')).toBe(true);
    expect(get.mock.calls.length).toBeLessThanOrEqual(6);
  });
});

describe('offline replicas and a full list', () => {
  it('a replica without unsent edits goes only when the note is refused', async () => {
    await put('live', false);
    await put('odd', false);
    await put('gone', false);
    await coordinator((id) => (id === 'live' ? 'yes' : id === 'odd' ? 'unknown' : 'gone')).onFullList('v1', []);
    expect(await replicas()).toEqual(['live', 'odd']);
  });

  it('after a folder rule: refused goes, live stays, unanswered goes unless it holds unsent edits', async () => {
    for (const id of ['live', 'odd', 'gone']) {
      await put(id, false);
      await put(`${id}-unsent`, true);
    }
    await coordinator((id) => (id.startsWith('live') ? 'yes' : id.startsWith('odd') ? 'unknown' : 'gone')).onFullList('v1', [], { rules: true });
    expect(await replicas()).toEqual(['live', 'live-unsent', 'odd-unsent']);
    expect(await store.listConflicts(SCOPE)).toEqual([]);
  });

  it('typed while the server was asked: hidden text is dropped, a live tab keeps it, never a "deleted" copy', async () => {
    await put('hid', false);
    await put('quiet', false);
    const ask = async (id: string) => {
      await put(id, true); // another tab stores an edit before the answer
      return { access: id === 'hid' ? ('gone' as const) : ('unknown' as const) };
    };
    await coordinator().onFullList('v1', [], { ask, rules: true });
    expect(await replicas()).toEqual(['quiet']);
    expect(await store.listConflicts(SCOPE)).toEqual([]);
  });

  it('a round that was cut drops nothing, even after a folder rule', async () => {
    await put('a', false);
    const stop = new AbortController();
    const ask = askOnce(() => new Promise(() => {}), stop.signal);
    const p = coordinator().onFullList('v1', [], { ask, rules: true });
    setTimeout(() => stop.abort(), 5);
    await p;
    expect(await replicas()).toEqual(['a']);
  });

  it('after a folder rule an open session of a refused note is told; else it waits for its own close', async () => {
    await put('open', false);
    const refused = vi.fn();
    const detach = store.attach({ ...KEY, noteID: 'open' }, { kill: () => null, refused });
    await coordinator().onFullList('v1', []);
    expect(refused).not.toHaveBeenCalled();
    await coordinator('unknown').onFullList('v1', [], { rules: true });
    expect(refused).not.toHaveBeenCalled();
    await coordinator().onFullList('v1', [], { rules: true });
    expect(refused).toHaveBeenCalledTimes(1);
    expect(await replicas()).toEqual(['open']); // the session's to drop
    detach();
  });

  it('a session that just ended writes first, then its replica goes', async () => {
    await put('closing', false);
    const detach = store.attach({ ...KEY, noteID: 'closing' }, { kill: () => null });
    detach(new Promise((r) => setTimeout(r, 20)).then(() => put('closing', false)));
    await coordinator().onFullList('v1', [], { rules: true });
    expect(await replicas()).toEqual([]);
  });

  it('unsent edits of a live note are not turned into a copy after a 410', async () => {
    await put('live', true);
    const off = coordinator('yes');
    (off as unknown as { changes: unknown }).changes = async () => { throw new ApiError(410, { error: 'resync_required' }); };
    await off.onFullList('v1', []);
    expect(await replicas()).toEqual(['live']);
    expect(await store.listConflicts(SCOPE)).toEqual([]);
  });

  it('the notes found live come back to the caller', async () => {
    await put('live', false);
    await put('gone', false);
    const live = await coordinator().onFullList('v1', [], { ask: async (id) => (id === 'live' ? { access: 'yes', note: n('live') } : { access: 'gone' }) });
    expect(live.map((x) => x.id)).toEqual(['live']);
  });
});

describe('repeated rows are one note', () => {
  const old = n('a', '2026-01-01T10:00:00Z', 'old');
  const newer = n('a', '2026-01-01T10:00:00.5Z', 'newer');

  it('the newest copy wins, whatever its page', () => {
    expect(mergeByID([old, n('b'), newer]).map((x) => x.title)).toEqual(['newer', 'b']);
    expect(mergeByID([newer, n('b'), old]).map((x) => x.title)).toEqual(['newer', 'b']);
  });

  it('in the open book (one page too), another book, and a book listed after a folder rule', async () => {
    await openWith(old, newer);
    expect(notes.list.map((x) => x.title)).toEqual(['newer']);
    const f = new ForeignNotes((async () => page([old, newer])) as never);
    await f.refresh('v9');
    expect(f.list('v9').map((x) => x.title)).toEqual(['newer']);
    expect((await listAll(async () => page([old, newer]))).map((x) => x.title)).toEqual(['newer']);
  });
});
