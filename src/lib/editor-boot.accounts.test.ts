// @vitest-environment jsdom
//
// LUMI-363, the app's own wiring (lib/editor-boot.ts) with two accounts: a
// note never changes accounts under an open or held session, the outbox
// reaches every book, and the close-tab question.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wipeAll } from '../test/wipe-all.ts';
import * as Y from 'yjs';

vi.mock('./editor-session.svelte.ts', async (original) => {
  const real = await original<typeof import('./editor-session.svelte.ts')>();
  const { fakeProviderFactory } = await import('../test/fake-provider.ts');
  class Faked extends real.EditorSession {
    constructor(...[v, n, tk, u, o]: ConstructorParameters<typeof real.EditorSession>) {
      super(v, n, tk, u, { ...o, providerFactory: fakeProviderFactory(), offline: o.offline && { ...o.offline, confirmDelayMs: 1 } });
    }
  }
  return { ...real, EditorSession: Faked };
});

import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import type { Book } from './books-model.ts';
import { acquireEditorSession, bindingOf, editHeadless, editorPool, flushPending, planSession, sessionOver } from './editor-boot.ts';
import { draftOf, markSeen, saveDraft } from './conv-local.ts';
import { foreignNotes } from './foreign-notes.svelte.ts';
import { notes } from './notes.svelte.ts';
import { offline } from './offline.svelte.ts';
import { joinRoom } from './presence-join.ts';
import { ApiError } from './types.ts';
import { fakeServer, type FakeProvider } from '../test/fake-provider.ts';
// Loaded when a book goes: here before the test ends.
import './forget-book.ts';

const A = 'https://a.example';
const B = 'https://b.example';
const ANA = `${A}#ana`;
const EVA = `${B}#eva`;
const meta = (server_url: string, username: string, user_id = 'u-' + username) => ({ server_url, username, user_id, display_name: username, added_at: '2026-01-01T00:00:00Z', expires_at: null, remember: false });
const book = (id: string, server_url: string, account: string): Book => ({ id, name: id, kind: 'bound', server_url, account, vault_id: 'v-' + id, sort: 10, added_at: '2026-01-01T00:00:00Z', last_opened_at: null });

let down = false;
const tickets: string[] = [];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const soon = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 25 });
const last = (): FakeProvider => fakeServer.providers.at(-1)!;
const cut = (p: FakeProvider): void => {
  down = true;
  p.disconnect();
  p.serverClose(1006);
};
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

/** The REST side of one account over the fake server. */
function serve(key: string): void {
  const c = accounts.client(key);
  const up = () => {
    if (down) throw new ApiError(0, { error: 'network_error' });
  };
  const clock = (n: string) => b64(Y.encodeStateVector(fakeServer.doc(`${n}/sync`)));
  vi.spyOn(c, 'createNoteWsTicket').mockImplementation(async () => (up(), tickets.push(key), { ticket: 't-' + key, expires_at: '' }) as never);
  vi.spyOn(c, 'getNoteStateVector').mockImplementation(async (_v, n) => (up(), { vector_clock: clock(n), state_vector: clock(n) }) as never);
  vi.spyOn(c, 'getNoteSnapshot').mockImplementation(async (_v, n) => (up(), { vector_clock: clock(n), text: fakeServer.text(`${n}/sync`) }) as never);
  vi.spyOn(c, 'getNote').mockImplementation(async (_v, n) => (up(), { id: n, created_at: 'c' }) as never);
  vi.spyOn(c, 'me').mockImplementation(async () => (up(), {}) as never);
}
async function openNote(vault: string, note: string) {
  const s = await acquireEditorSession(vault, note);
  if (typeof s === 'string') throw new Error(s);
  await s.whenSynced();
  return s;
}
/** This device refuses writes, so unsent text lives in memory only. */
const noWrites = () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return vi.spyOn(offline.store, 'saveReplica').mockRejectedValue(new Error('QuotaExceededError'));
};
const closeTab = (): boolean => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('no network'); }));
  for (const a of [...accounts.list]) await accounts.forget(a.key);
  books.clear();
  await accounts.add(meta(A, 'ana'), 'tok-ana');
  await accounts.add(meta(B, 'eva'), 'tok-eva');
  books.list = [book('casa', A, 'ana'), book('lab', B, 'eva')];
  serve(ANA);
  serve(EVA);
  down = false;
  tickets.length = 0;
  fakeServer.reset();
  await wipeAll(offline.store);
  offline.dirty = {};
});
afterEach(() => {
  editorPool.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('M2: two accounts on one note', () => {
  it('"Trocar servidor": the open session is over, the held one is not found, each sends as itself', async () => {
    fakeServer.seed('n1/sync', 'base');
    noWrites();
    const ana = await openNote('v-casa', 'n1');
    const wire = last();
    expect(sessionOver(ana)).toBe(false);
    cut(wire);
    ana.ytext.insert(4, ' ana');
    books.switchServer('casa', { server_url: B, account: 'eva', federation_role: null });
    expect(sessionOver(ana)).toBe(true);
    expect(editorPool.peek('v-casa', 'n1')).toBeNull();
    editorPool.release(ana);
    down = false;
    tickets.length = 0;
    const eva = await openNote('v-casa', 'n1');
    expect(eva).not.toBe(ana);
    expect([ana.username, eva.username]).toEqual(['ana', 'eva']);
    expect(eva.ytext.toString()).toBe('base'); // ana's text is not eva's to see
    expect(tickets).toEqual([EVA]);
    wire.connect();
    await soon(() => expect(fakeServer.text('n1/sync')).toBe('base ana'));
    expect(tickets).toEqual([EVA, ANA]);
  });

  it('a sign-in that ended lets the session go; the same account binds again', async () => {
    fakeServer.seed('n1/sync', 'base');
    const s = await openNote('v-casa', 'n1');
    accounts.markNeedsLogin(ANA);
    expect(bindingOf('v-casa')).toBeNull();
    expect(sessionOver(s)).toBe(true);
    await accounts.add(meta(A, 'ana'), 'tok-ana-2');
    expect(sessionOver(s)).toBe(false);
    editorPool.release(s);
  });
});

describe('M5: somebody else signs in under the same name', () => {
  it('tickets and probes of the old session stop, and the new account is left alone', async () => {
    const p = await planSession('v-casa', 'n1');
    if (typeof p === 'string') throw new Error(p);
    await accounts.forget(ANA);
    await accounts.add(meta(A, 'ana', 'u-other'), 'tok-other');
    await expect(p.options.fetchTicket!()).rejects.toMatchObject({ status: 401 });
    await expect(p.options.offline!.probe(true)).rejects.toMatchObject({ status: 401 });
    expect(await p.options.offline!.canRead!()).toBe('unknown');
    expect(await p.options.probeAuth!()).toBe('unauthorized');
    expect(tickets).toEqual([]);
    p.options.onAuthFailure!();
    expect(accounts.get(ANA)!.status).toBe('ok');
  });

  it('N5: the held session ends; its text is offered to its own account, never to the new one', async () => {
    fakeServer.seed('n1/sync', 'base');
    offline.rescues = [];
    noWrites();
    const s = await openNote('v-casa', 'n1');
    cut(last());
    s.ytext.insert(4, ' ana');
    editorPool.release(s);
    await wait(50);
    expect(s.isDestroyed).toBe(false);
    await accounts.add(meta(A, 'ana', 'u-other'), 'tok-other');
    down = false;
    await soon(() => expect(s.isDestroyed).toBe(true));
    expect(fakeServer.text('n1/sync')).toBe('base');
    expect(offline.rescues.flatMap((r) => r.items.map((i) => i.text))).toEqual(['base ana']);
    expect(offline.offers).toEqual([]);
    expect((await offline.unsentOf(accounts.get(ANA)!)).items).toEqual([]);
    await accounts.add(meta(A, 'ana'), 'tok-ana'); // she is back
    expect(offline.offers).toHaveLength(1);
    offline.rescues = [];
  });
});

/** Stored on this device, unsent, and no session left. */
async function storedEdit(vault: string, note: string, text: string): Promise<void> {
  fakeServer.seed(`${note}/sync`, 'base');
  const s = await openNote(vault, note);
  cut(last());
  s.ytext.insert(4, text);
  editorPool.release(s);
  await soon(() => expect(s.isDestroyed).toBe(true));
  await offline.refreshAllDirty();
  down = false;
}
const stored = () => offline.store.loadReplica({ origin: A, userID: 'u-ana', vaultID: 'v-casa', noteID: 'n1' }, false);

describe('H1: the id has another note, and this device has text of the first one', () => {
  let epoch: string;
  /** Every answer names the history, and the list has the row of `epoch`. */
  const named = () => {
    const c = accounts.client(ANA);
    const clock = () => b64(Y.encodeStateVector(fakeServer.doc('n1/sync')));
    const up = () => { if (down) throw new ApiError(0, { error: 'network_error' }); };
    vi.spyOn(c, 'createNoteWsTicket').mockImplementation(async () => (up(), tickets.push(ANA), { ticket: 't', expires_at: '', crdt_epoch: epoch }) as never);
    vi.spyOn(c, 'getNoteStateVector').mockImplementation(async () => (up(), { state_vector: clock(), crdt_epoch: epoch }) as never);
    vi.spyOn(c, 'getNoteSnapshot').mockImplementation(async () => (up(), { vector_clock: clock(), text: fakeServer.text('n1/sync'), crdt_epoch: epoch }) as never);
    vi.spyOn(c, 'getNote').mockImplementation(async () => (up(), { id: 'n1', created_at: 'c', crdt_epoch: epoch }) as never);
    vi.spyOn(foreignNotes, 'list').mockImplementation(() => [{ id: 'n1', title: 'n1', created_at: 'c', crdt_epoch: epoch }] as never);
  };
  /** Typed offline in the first note; then the list shows the second. */
  const reused = async () => {
    epoch = 'e1';
    named();
    await storedEdit('v-casa', 'n1', ' typed');
    expect((await stored())!.lineage.epoch).toBe('e1');
    fakeServer.docs.delete('n1/sync');
    fakeServer.seed('n1/sync', 'another note');
    epoch = 'e2';
  };

  it('opened: the stored text keeps its own stamp and is never merged into the new note', async () => {
    await reused();
    const s = await acquireEditorSession('v-casa', 'n1');
    if (typeof s === 'string') throw new Error(s);
    await soon(() => expect(s.stopped).toBe(true));
    expect(fakeServer.text('n1/sync')).toBe('another note');
    editorPool.release(s);
  });

  it('sent in the background: the same', async () => {
    await reused();
    await flushPending('v-casa');
    await wait(100);
    expect(fakeServer.text('n1/sync')).toBe('another note');
  });

  it.each([['offline', 0, 'network_error'], ['a 503', 503, 'unavailable']] as const)('%s: the plan does not take the epoch of the list', async (_n, status, error) => {
    await reused();
    const c = accounts.client(ANA);
    for (const m of ['createNoteWsTicket', 'getNoteSnapshot', 'getNoteStateVector', 'getNote'] as const) vi.spyOn(c, m).mockRejectedValue(new ApiError(status, { error }));
    const s = await acquireEditorSession('v-casa', 'n1');
    if (typeof s !== 'string') {
      await wait(50);
      expect(s.persistence!.lineage.epoch).toBe('e1');
      await s.persistence!.flush();
      editorPool.release(s);
    }
    expect((await stored())?.lineage.epoch).toBe('e1');
    named(); // the server answers again
    await flushPending('v-casa');
    await wait(100);
    expect(fakeServer.text('n1/sync')).toBe('another note');
  });
});

describe('N1: a refusal that is not lumi refusing the read keeps the stored text', () => {
  for (const [name, status, body] of [
    ['mfa_enrolment_required', 403, { error: 'mfa_enrolment_required' }],
    ['a 403 that is not JSON', 403, { error: 'unknown', detail: 'Forbidden' }],
    ['a 404 that is not JSON', 404, { error: 'unknown', detail: 'Not Found' }],
  ] as const) {
    const refuse = () => {
      const c = accounts.client(ANA);
      for (const m of ['createNoteWsTicket', 'getNoteSnapshot', 'getNoteStateVector', 'getNote', 'getChanges'] as const) {
        vi.spyOn(c, m).mockImplementation(async () => { throw new ApiError(status, body as never); });
      }
    };
    it(`${name}: through flushPending`, async () => {
      await storedEdit('v-casa', 'n1', ' typed');
      await offline.store.addConflict({ scope: offline.scopeForVault('v-casa')!, vaultID: 'v-casa', noteID: 'n1', text: 'copy', reason: 'lineage' });
      refuse();
      await flushPending('v-casa');
      await wait(100);
      expect(await stored()).toMatchObject({ text: 'base typed', dirty: true });
      expect((await offline.store.listConflicts(offline.scopeForVault('v-casa')!)).map((c) => c.text)).toEqual(['copy']);
    });
    it(`${name}: through the open editor`, async () => {
      await storedEdit('v-casa', 'n1', ' typed');
      refuse();
      const s = await acquireEditorSession('v-casa', 'n1');
      if (typeof s === 'string') throw new Error(s);
      await soon(() => expect(s.stopped).toBe(true));
      await wait(100);
      expect(s.accessLost).toBe(false);
      expect(await stored()).toMatchObject({ text: 'base typed', dirty: true });
      editorPool.release(s);
    });
  }
  it('lumi refusing the read still erases it', async () => {
    await storedEdit('v-casa', 'n1', ' typed');
    const c = accounts.client(ANA);
    for (const m of ['createNoteWsTicket', 'getNoteSnapshot', 'getNote'] as const) {
      vi.spyOn(c, m).mockRejectedValue(new ApiError(403, { error: 'capability_missing', capability: 'note.read' }));
    }
    await flushPending('v-casa');
    await soon(async () => expect(await stored()).toBeNull());
  });
});

describe('a note the server refuses without a reason (CRDT-CLIENT-PROTOCOL §12.6.1)', () => {
  const scope = () => offline.scopeForVault('v-casa')!;
  const refuse = () => {
    const c = accounts.client(ANA);
    for (const m of ['createNoteWsTicket', 'getNoteSnapshot', 'getNoteStateVector', 'getNote'] as const) vi.spyOn(c, m).mockRejectedValue(new ApiError(404, { error: 'not_found' }));
    vi.spyOn(c, 'getChanges').mockResolvedValue({ notes: [], deleted: [], files: [], head: 1, more: false } as never);
  };

  it('stored edits: no editor opens on them and nothing is sent, until the server serves the note', async () => {
    await storedEdit('v-casa', 'n1', ' typed');
    refuse();
    await offline.withhold(scope(), 'v-casa', ['n1']);
    await offline.refreshAllDirty();
    tickets.length = 0;
    expect(await planSession('v-casa', 'n1')).toMatch(/^O servidor não mostra mais esta nota/);
    await flushPending('v-casa');
    expect(tickets).toEqual([]);
    serve(ANA);
    const s = await openNote('v-casa', 'n1');
    expect(s.ytext.toString()).toBe('base typed');
    editorPool.release(s);
  });

  it('the open editor: the text leaves the screen and the list, and stays stored', async () => {
    await storedEdit('v-casa', 'n1', ' typed');
    refuse();
    const gone = vi.spyOn(notes, 'withhold').mockImplementation(() => {});
    const s = await acquireEditorSession('v-casa', 'n1');
    if (typeof s === 'string') throw new Error(s);
    await soon(() => expect(s.accessLost).toBe(true));
    expect([s.editable, s.frozen]).toEqual([false, false]);
    expect(s.lastError).toMatch(/^O servidor não mostra mais esta nota/);
    await soon(() => expect(gone).toHaveBeenCalledWith('v-casa', 'n1', expect.any(String)));
    expect(await stored()).toMatchObject({ text: 'base typed', dirty: true });
    expect(await offline.replicaText('v-casa', 'n1')).toBeNull();
    editorPool.release(s);
  });
});

describe('N3: "Trocar servidor" with working storage', () => {
  it('the previous account\'s stored edits go out as that account', async () => {
    await storedEdit('v-casa', 'n1', ' ana');
    books.switchServer('casa', { server_url: B, account: 'eva', federation_role: null });
    expect(offline.pendingNotes('v-casa')).toEqual([]);
    expect(offline.strays()).toEqual([{ account: ANA, vaultID: 'v-casa' }]);
    tickets.length = 0;
    await flushPending('v-casa', null, ANA);
    expect(fakeServer.text('n1/sync')).toBe('base ana');
    expect(tickets).toEqual([ANA]);
    await offline.refreshAllDirty();
    expect(offline.strays()).toEqual([]);
  });
  it('an account that must sign in waits, and is due again once it did', async () => {
    await storedEdit('v-casa', 'n1', ' ana');
    accounts.markNeedsLogin(ANA);
    books.switchServer('casa', { server_url: B, account: 'eva', federation_role: null });
    expect(offline.strays()).toEqual([]);
    await flushPending('v-casa', null, ANA);
    expect(await stored()).toMatchObject({ text: 'base ana', dirty: true });
    await accounts.add(meta(A, 'ana'), 'tok-ana-2');
    expect(offline.strays()).toEqual([{ account: ANA, vaultID: 'v-casa' }]);
  });
});

it('update_refused: the background sends that text once, and opening the note asks once more', async () => {
  await storedEdit('v-casa', 'n1', ' refused');
  const before = fakeServer.providers.length;
  fakeServer.swallow = 99;
  const first = flushPending('v-casa');
  await soon(() => expect(fakeServer.providers.length).toBe(before + 1));
  last().serverClose(4403, true, 'update_refused');
  await first;
  await flushPending('v-casa');
  await flushPending('v-casa');
  expect(fakeServer.providers.length).toBe(before + 1);
  expect(await stored()).toMatchObject({ text: 'base refused', dirty: true });
  const s = await openNote('v-casa', 'n1');
  expect([fakeServer.providers.length, s.ytext.toString()]).toEqual([before + 2, 'base refused']);
  // Taken this time: what is typed offline later goes out by itself again.
  fakeServer.swallow = 0;
  last().disconnect();
  last().reconnect();
  await soon(() => expect(fakeServer.text('n1/sync')).toBe('base refused'));
  cut(last());
  s.ytext.insert(4, ' again');
  editorPool.release(s);
  await soon(() => expect(s.isDestroyed).toBe(true));
  await offline.refreshAllDirty();
  down = false;
  await flushPending('v-casa');
  expect(fakeServer.text('n1/sync')).toBe('base again refused');
});

describe('a board in the room of a note that a pane edits (presence-join.ts)', () => {
  /** Sockets of a room without text. */
  const rooms: Array<{ sent: number[]; close(): void }> = [];
  class RoomSocket {
    static readonly OPEN = 1;
    readyState = 0;
    binaryType = '';
    sent: number[] = [];
    onopen: (() => void) | null = null;
    onclose: ((e: { code: number }) => void) | null = null;
    onmessage = null;
    onerror = null;
    constructor() {
      rooms.push(this);
      setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 1);
    }
    send(b: Uint8Array): void { this.sent.push(b[0]); }
    close(): void { this.readyState = 3; }
  }
  beforeEach(() => { rooms.length = 0; vi.stubGlobal('WebSocket', RoomSocket); });

  it('stays in it over a drop, on the one socket, and is announced anew', async () => {
    fakeServer.seed('n1/sync', 'base');
    const s = await openNote('v-casa', 'n1');
    const j = (await joinRoom('v-casa', 'n1'))!;
    const a = s.provider.awareness;
    expect(j.awareness).toBe(a);
    a.setLocalStateField('at', { card: 'c1' });
    const clock = a.meta.get(a.clientID)!.clock;
    for (let i = 0; i < 2; i++) {
      last().disconnect();
      last().serverClose(1011);
      await soon(() => expect(s.liveSynced).toBe(false));
      last().reconnect();
      await soon(() => expect(s.liveSynced).toBe(true));
    }
    expect([j.over(), a.getLocalState()?.at, rooms.length]).toEqual([false, { card: 'c1' }, 0]);
    expect(a.meta.get(a.clientID)!.clock).toBeGreaterThan(clock + 1);
    j.leave();
    expect(s.isDestroyed).toBe(false); // the pane still has it
    editorPool.release(s);
  });

  it('update_refused ends the session, not the board: it joins alone, and that socket never carries text', async () => {
    fakeServer.seed('n1/sync', 'base');
    const s = await openNote('v-casa', 'n1');
    const j = (await joinRoom('v-casa', 'n1'))!;
    fakeServer.swallow = 99;
    s.ytext.insert(4, ' refused');
    last().serverClose(4403, true, 'update_refused');
    expect(j.over()).toBe(true);
    const dials = fakeServer.providers.length;
    j.leave();
    const own = (await joinRoom('v-casa', 'n1'))!;
    await soon(() => expect(rooms[0]?.sent.length).toBeGreaterThan(0));
    expect([own.awareness === s.provider.awareness, fakeServer.providers.length]).toEqual([false, dials]);
    expect(rooms[0].sent.filter((t) => t !== 1 && t !== 3)).toEqual([]);
    expect(s.ytext.toString()).toBe('base refused');
    own.leave();
    editorPool.release(s);
  });
});

it('L2: an ended access is applied to the session\'s own account, not to the current binding', async () => {
  const p = await planSession('v-casa', 'n1');
  if (typeof p === 'string') throw new Error(p);
  books.switchServer('casa', { server_url: B, account: 'eva', federation_role: null });
  const del = vi.spyOn(offline.store, 'deleteReplica');
  await p.options.offline!.onAccessLost!();
  expect(del).toHaveBeenCalledWith(expect.objectContaining({ origin: A, userID: 'u-ana' }));
  await offline.noteSeen(p.options.offline!.key, 2);
  const mine = vi.spyOn(accounts.client(ANA), 'getChanges').mockResolvedValue({ deleted: [{ id: 'n1', seq: 3, reason: 'deleted' }], notes: [], more: false, head: 3 } as never);
  const theirs = vi.spyOn(accounts.client(EVA), 'getChanges');
  expect(await p.options.offline!.goneVerdict!()).toEqual({ kind: 'copy' });
  expect(mine).toHaveBeenCalled();
  expect(theirs).not.toHaveBeenCalled();
});

describe('closing the tab', () => {
  it('asks only while text is nowhere but here', async () => {
    fakeServer.seed('n1/sync', 'base');
    const s = await openNote('v-casa', 'n1');
    await s.persistence!.flush();
    expect(closeTab()).toBe(false);
    cut(last());
    s.ytext.insert(4, ' a');
    expect(closeTab()).toBe(false); // storage works: `pagehide` keeps it
    const save = noWrites();
    s.ytext.insert(6, 'b');
    await s.persistence!.flush();
    expect(closeTab()).toBe(true);
    save.mockRestore();
    await s.persistence!.flush();
    expect(closeTab()).toBe(false);
    editorPool.release(s);
  });
});

describe('closing the tab with text the editor does not hold', () => {
  it('asks while the download banner has something of an account here', async () => {
    expect(closeTab()).toBe(false);
    const ana = offline.scopeOfAccount(accounts.get(ANA)!);
    offline.rescueUnsent({ vaultID: 'v-casa', noteID: 'n1', text: 'x' }, 'https%3A%2F%2Fc|u-zoe');
    expect(closeTab()).toBe(false); // nobody here can download it
    offline.rescueUnsent({ vaultID: 'v-casa', noteID: 'n1', text: 'x' }, ana);
    expect(closeTab()).toBe(true);
    offline.dismissRescue(offline.offers[0].id);
    expect(closeTab()).toBe(false);
    offline.rescues = [];
  });

  it('asks while a composer draft is in memory only; read markers do not count', () => {
    const ana = offline.scopeOfAccount(accounts.get(ANA)!);
    const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    markSeen(ana, 'v-casa', 'n1', '2026-12-11 14:05');
    expect(closeTab()).toBe(false);
    saveDraft(ana, 'v-casa', 'n1', { text: 'rascunho', re: null });
    expect(draftOf(ana, 'v-casa', 'n1').text).toBe('rascunho');
    expect(closeTab()).toBe(true);
    full.mockRestore();
    saveDraft(ana, 'v-casa', 'n1', { text: 'rascunho!', re: null }); // stored now
    expect(closeTab()).toBe(false);
    saveDraft(null, 'v-casa', 'n1', { text: 'sem conta', re: null });
    expect(closeTab()).toBe(true);
    saveDraft(null, 'v-casa', 'n1', { text: '', re: null });
    expect(closeTab()).toBe(false);
  });
});

it('L3: the outbox sends a book asked for while another one is being sent', async () => {
  for (const [v, n] of [['v-casa', 'n1'], ['v-lab', 'n2']]) {
    down = false;
    fakeServer.seed(`${n}/sync`, 'base');
    const s = await openNote(v, n);
    cut(last());
    s.ytext.insert(4, ' ' + n);
    editorPool.release(s);
    await soon(() => expect(s.isDestroyed).toBe(true));
  }
  await offline.refreshAllDirty();
  down = false;
  await Promise.all([flushPending('v-casa'), flushPending('v-lab')]);
  expect(fakeServer.text('n1/sync')).toBe('base n1');
  expect(fakeServer.text('n2/sync')).toBe('base n2');
  expect(tickets.slice(-2)).toEqual([ANA, EVA]); // each as its own account
});

it('a held headless edit survives, and the pane that takes it over shows the person (L5)', async () => {
  fakeServer.seed('n1/sync', 'base');
  noWrites();
  const edit = editHeadless('v-casa', 'n1', (text) => ({ from: text.length, to: text.length, insert: ' x' }));
  await soon(() => expect(fakeServer.providers.length).toBe(1));
  await soon(() => expect(last().synced).toBe(true));
  cut(last());
  expect(await edit).toEqual({ text: 'base x' });
  await wait(50);
  const held = editorPool.peek('v-casa', 'n1');
  expect(held?.atRisk).toBe(true);
  expect(held!.provider.awareness.getLocalState()).toBeNull();
  const s = await acquireEditorSession('v-casa', 'n1');
  expect(s).toBe(held);
  expect(held!.provider.awareness.getLocalState()).toMatchObject({ user: { name: 'ana' } });
  down = false;
  last().connect();
  await soon(() => expect(fakeServer.text('n1/sync')).toBe('base x'));
});
