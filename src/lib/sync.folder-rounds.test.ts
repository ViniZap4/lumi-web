// @vitest-environment jsdom
//
// SPEC-ENTERPRISE §8.8 when refreshes overlap: whatever replaces the list of
// a folder resync, a hidden note closes without its name and every pane says
// "sem acesso". Real notes store, sync coordinator and workspace hook.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./api.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api.ts')>();
  return { ...actual, listNotes: vi.fn(), getNote: vi.fn(), getNoteContent: vi.fn() };
});
const forgetRecents = vi.hoisted(() => vi.fn());
vi.mock('./home/recents.ts', async (importOriginal) => ({ ...(await importOriginal<object>()), forgetRecents }));

import * as api from './api.ts';
import './folder-rules.ts';
import { notes } from './notes.svelte.ts';
import { noteAccess } from './note-access.svelte.ts';
import { offline } from './offline.svelte.ts';
import { vaults } from './vaults.svelte.ts';
import { SyncCoordinator } from './sync.svelte.ts';
import { Workspace } from '../views/vault/workspace.svelte.ts';
import { ApiError, type NoteSummary } from './types.ts';

const n = (id: string): NoteSummary => ({ id, vault_id: 'v1', path: `${id}.md`, title: `Title ${id}`, created_at: '', updated_at: '' });
const page = (...ids: string[]) => ({ notes: ids.map(n), limit: 200, offset: 0 }) as never;
const EV = { type: 'vault.updated', vault_id: 'v1', fields: ['folders'] } as never;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

let bound = 'k';
let sync: SyncCoordinator;
let flash: ReturnType<typeof vi.fn>;
const onFullList = vi.fn(async (_v: string, _l: NoteSummary[], _o?: { rules?: boolean; ruled?: () => void }) => [] as NoteSummary[]);
const client = {
  listNotes: vi.fn(async () => page('a')),
  getNote: vi.fn(async () => { throw new ApiError(404, { error: 'not_found' }); }),
  getVault: vi.fn(async () => { throw new ApiError(500, { error: 'internal' }); }),
  getChanges: vi.fn(async () => ({ notes: [], deleted: [], files: [], head: 1, more: false })),
  request: vi.fn(async () => []),
};

beforeEach(async () => {
  bound = 'k';
  forgetRecents.mockClear();
  onFullList.mockClear();
  client.listNotes.mockReset().mockImplementation(async () => page('a'));
  for (const f of [api.listNotes, api.getNote, api.getNoteContent]) vi.mocked(f).mockReset();
  vi.mocked(api.getNoteContent).mockImplementation(async (_v, id) => ({ id, vault_id: 'v1', path: `${id}.md`, frontmatter: {}, body: 'secret' }));
  vi.mocked(api.getNote).mockRejectedValue(new ApiError(404, { error: 'not_found' }));
  vi.mocked(api.listNotes).mockResolvedValue(page('a', 'hid', 'pane'));
  noteAccess.forget();
  notes.offlineHooks = { loadNotesCache: async () => null, saveNotesCache: async () => {}, onFullList, replicaText: async () => null };
  await notes.openVault(null);
  await notes.openVault('v1');
  await notes.select('hid');
  vaults.selectedID = 'v1';
  // The hidden note holds unsent edits: a plain refresh would keep it open.
  vi.spyOn(offline, 'pendingNotes').mockReturnValue(['hid']);
  const ws = new Workspace();
  ws.pane = 'note';
  flash = vi.spyOn(ws, 'flash').mockImplementation(() => {}) as never;
  notes.onSelectedGone = ws.onSelectedGone;
  const book = { id: 'b1', vault_id: 'v1' };
  sync = new SyncCoordinator({
    headless: true, notes,
    accounts: { client: () => client, list: [], get: () => null } as never,
    books: { bookForVault: () => book, accountKeyOf: () => bound, list: [book], applyVaultUpdate: () => {} } as never,
    offline: { onFoldersChanged: async () => {}, onFullList, loadNotesCache: async () => null } as never,
  });
});
afterEach(async () => {
  notes.onSelectedGone = null;
  notes.onOwedRules = null;
  notes.offlineHooks = null;
  vaults.selectedID = null;
  await notes.openVault(null);
  vi.restoreAllMocks();
});

function expectHidden(): void {
  expect(notes.selectedID).toBeNull();
  expect(notes.content).toBeNull();
  expect(noteAccess.isLost('v1', 'hid')).toBe(true);
  expect(noteAccess.isLost('v1', 'pane')).toBe(true);
  expect(noteAccess.isLost('v1', 'a')).toBe(false);
  expect(noteAccess.resyncing('v1')).toBe(false);
  expect(flash).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(flash.mock.calls)).not.toContain('Title hid');
}

describe('a folder resync and other refreshes', () => {
  it('(a) a plain refresh that replaces the round keeps the folder rule', async () => {
    vi.mocked(api.listNotes).mockResolvedValue(page('a'));
    vi.mocked(api.getNote).mockReturnValueOnce(new Promise(() => {})).mockReturnValueOnce(new Promise(() => {}));
    const done = sync.onEvent('k', EV);
    await vi.waitFor(() => expect(api.getNote).toHaveBeenCalledTimes(2)); // the rule's round is asking
    await notes.refresh();
    await done;
    expectHidden();
    expect(onFullList.mock.calls.slice(1).map((c) => c[2]?.rules)).toEqual([true, true]);
  });

  it('(a) a plain refresh that replaces the list still loading keeps the folder rule', async () => {
    const first = deferred<never>();
    const second = deferred<never>();
    vi.mocked(api.listNotes).mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const done = sync.onEvent('k', EV);
    await vi.waitFor(() => expect(api.listNotes).toHaveBeenCalledTimes(1));
    void notes.refresh();
    first.resolve(page('a'));
    await new Promise((r) => setTimeout(r, 10));
    second.resolve(page('a'));
    await done;
    expectHidden();
  });

  it('(b) a second rule change before the first list lands: its round runs under the rule', async () => {
    const first = deferred<never>();
    const second = deferred<never>();
    vi.mocked(api.listNotes).mockReset().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const one = sync.onEvent('k', EV);
    await vi.waitFor(() => expect(api.listNotes).toHaveBeenCalledTimes(1));
    const two = sync.onEvent('k', EV);
    await vi.waitFor(() => expect(api.listNotes).toHaveBeenCalledTimes(2));
    first.resolve(page('a'));
    await new Promise((r) => setTimeout(r, 10));
    expect(noteAccess.resyncing('v1')).toBe(true);
    second.resolve(page('a'));
    await Promise.all([one, two]);
    expectHidden();
    expect(onFullList.mock.calls.at(-1)?.[2]?.rules).toBe(true);
  });

  it('the list of the resync fails: the next refresh still runs under the rule, once', async () => {
    notes.onOwedRules = sync.onOwedRules;
    vi.mocked(api.listNotes).mockRejectedValueOnce(new ApiError(0, { error: 'network_error' }));
    await sync.onEvent('k', EV);
    expect(notes.selectedID).toBe('hid');
    vi.mocked(api.listNotes).mockResolvedValue(page('a'));
    await notes.refresh();
    await vi.waitFor(() => expect(flash).toHaveBeenCalled());
    expectHidden();
    expect(forgetRecents).toHaveBeenLastCalledWith('k', 'v1', ['a']);
    await notes.refresh();
    expect(onFullList.mock.calls.slice(-2).map((c) => c[2]?.rules)).toEqual([true, false]);
  });

  it('a closed book whose list failed: the next open reads it under the rule', async () => {
    await notes.openVault(null);
    client.listNotes.mockRejectedValueOnce(new ApiError(0, { error: 'network_error' }));
    await sync.onEvent('k', EV);
    onFullList.mockClear();
    await notes.openVault('v1');
    expect(onFullList.mock.calls.map((c) => c[2]?.rules)).toEqual([true]);
  });

  it('a closed book listed after an earlier failure owes nothing more', async () => {
    await notes.openVault(null);
    client.listNotes.mockRejectedValueOnce(new ApiError(0, { error: 'network_error' }));
    await sync.onEvent('k', EV);
    await sync.onEvent('k', EV);
    onFullList.mockClear();
    await notes.openVault('v1');
    expect(onFullList.mock.calls.map((c) => c[2]?.rules)).toEqual([false]);
  });

  it('a resync ends only its own token', () => {
    const one = noteAccess.beginResync('v1');
    const two = noteAccess.beginResync('v1');
    one();
    one();
    expect(noteAccess.resyncing('v1')).toBe(true);
    two();
    expect(noteAccess.resyncing('v1')).toBe(false);
  });

  it('the book left during the round: listed again as a closed one, recents cleaned', async () => {
    vi.mocked(api.listNotes).mockResolvedValue(page('a'));
    vi.mocked(api.getNote).mockReturnValue(new Promise(() => {}));
    const done = sync.onEvent('k', EV);
    await vi.waitFor(() => expect(api.getNote).toHaveBeenCalledTimes(2));
    await notes.openVault('v2');
    await done;
    expect(client.listNotes).toHaveBeenCalledTimes(1);
    expect(onFullList.mock.calls.at(-1)).toMatchObject(['v1', [{ id: 'a' }], { rules: true }]);
    expect(forgetRecents).toHaveBeenCalledWith('k', 'v1', ['a']);
    expect(noteAccess.isLost('v1', 'pane')).toBe(true);
  });

  it('W3: the rule is only remembered by the device (page loaded again): the open book\'s recents are cleaned', async () => {
    notes.onOwedRules = sync.onOwedRules;
    vi.mocked(api.listNotes).mockResolvedValue(page('a'));
    onFullList.mockImplementationOnce(async (_v, _l, o) => (o?.ruled?.(), []));
    await notes.refresh();
    await vi.waitFor(() => expect(forgetRecents).toHaveBeenCalledWith('k', 'v1', expect.arrayContaining(['a'])));
    expect(forgetRecents.mock.calls.at(-1)![2]).not.toContain('pane');
    expect(noteAccess.isLost('v1', 'pane')).toBe(true);
    // An ordinary list cleans nothing.
    forgetRecents.mockClear();
    await notes.refresh();
    await new Promise((r) => setTimeout(r, 20));
    expect(forgetRecents).not.toHaveBeenCalled();
  });

  it('W3: the same for a book that is not open', async () => {
    await notes.openVault(null);
    onFullList.mockImplementationOnce(async (_v, _l, o) => (o?.ruled?.(), []));
    await (sync as unknown as { listClosed(k: string, v: string, r: boolean): Promise<unknown> }).listClosed('k', 'v1', false);
    expect(forgetRecents).toHaveBeenCalledWith('k', 'v1', ['a']);
  });

  it('bound to another account while the closed book was listed: no replica is touched', async () => {
    await notes.openVault(null);
    onFullList.mockClear();
    client.listNotes.mockImplementation(async () => ((bound = 'other'), page('a')));
    await sync.onEvent('k', EV);
    expect(client.listNotes).toHaveBeenCalled();
    expect(onFullList).not.toHaveBeenCalled();
  });
});
