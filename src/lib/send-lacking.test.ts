// A note only this device has goes to a restored server as a new note: back to
// its folder, once, and only what was sent leaves the device.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { OfflineStore, scopeKey, type ReplicaKey } from './offline-store.ts';
import { sendAsNew, type SendHost } from './send-lacking.ts';
import type { LackingNote } from './note-loss.ts';
import { ApiError } from './types.ts';

const KEY: ReplicaKey = { origin: 'https://lumi.example', userID: 'u1', vaultID: 'v1', noteID: 'n1' };
const SCOPE = scopeKey(KEY.origin, KEY.userID);
const LOST = () => new ApiError(0, { error: 'network_error' });
const refused = (code: string, status = 422) => new ApiError(status, { error: code, results: [{ ok: false, op: 'note.create', error: { code } }] } as never);

let store: OfflineStore;
let lacks: LackingNote[];
let host: SendHost;
const ops = vi.fn();
const createNote = vi.fn();
const updateNote = vi.fn();
const listNotes = vi.fn();
const withhold = vi.fn();
const client = { ops, createNote, updateNote, listNotes } as never;
const put = (text: string, s = store) => s.saveReplica(KEY, { localClients: [1], merge: () => ({ state: new Uint8Array(4), text, dirty: true }) });
const left = async () => (await store.loadReplica(KEY, false))?.text ?? null;
/** The person said yes to its folder, unless `to` says another. */
const send = (to = 'RH') => sendAsNew(host, client, KEY, lacks[0], to);
const first = () => sendAsNew(host, client, KEY, lacks[0]);
const listed = (...p: string[]) => listNotes.mockResolvedValue({ notes: p.map((path) => ({ id: path, path })) });
const paths = () => ops.mock.calls.map((c) => c[1].ops[0].args.path);
const keys = () => new Set(ops.mock.calls.map((c) => c[1].idempotency_key)).size;

beforeEach(async () => {
  for (const f of [ops, createNote, updateNote, listNotes, withhold]) f.mockReset();
  listed('RH/outra.md');
  withhold.mockImplementation(async (s: string, v: string, ids: string[]) => void (await store.markWithheld(s, v, ids)));
  ops.mockResolvedValue({ results: [{ ok: true, op: 'note.create', steps: [{ note: '', id: 'new', create: true }] }] });
  store = new OfflineStore(new IDBFactory());
  lacks = [{ noteID: 'n1', title: 'Salários', path: 'RH/Salários.md' }];
  host = {
    store,
    loadNotesCache: async () => ({ list: [{ path: 'RH/outra.md' }] as never }),
    setLacks: async (_s, _v, next) => void (lacks = next(lacks)),
    withhold,
  };
  await put('texto');
});

describe('where it goes', () => {
  it('its folder is named and asked about first: the restore may have taken its rule', async () => {
    expect(await first()).toEqual({ kind: 'ask', folder: 'RH' });
    expect([ops.mock.calls, createNote.mock.calls, await left()]).toEqual([[], [], 'texto']);
  });

  it('back to its folder, under its name, without the folder rules writing over it', async () => {
    expect(await send()).toEqual({ kind: 'sent' });
    expect(ops.mock.calls[0][1].ops).toEqual([{ op: 'note.create', args: { path: 'RH/Salários.md', text: 'texto', meta: { title: 'Salários' }, rules: false } }]);
    expect([await left(), lacks, createNote.mock.calls]).toEqual([null, [], []]);
  });

  it('a folder it may not write in any more: nothing is sent to the root before a yes', async () => {
    ops.mockRejectedValueOnce(refused('folder_denied'));
    expect(await send()).toEqual({ kind: 'ask', folder: '' });
    expect([await left(), lacks.length, createNote.mock.calls]).toEqual(['texto', 1, []]);
    expect(await send('')).toEqual({ kind: 'sent' });
    expect(paths()).toEqual(['RH/Salários.md', 'Salários.md']);
  });

  it('a folder the server does not have is asked about as such, and one nobody knows as the root', async () => {
    host.loadNotesCache = async () => ({ list: [] });
    expect(await first()).toEqual({ kind: 'ask', folder: 'RH', missing: true });
    lacks = [{ noteID: 'n1', title: 'Salários' }];
    expect(await first()).toEqual({ kind: 'ask', folder: '' });
    expect([ops.mock.calls, createNote.mock.calls]).toEqual([[], []]);
  });

  it('a note of the root goes back to it with no question', async () => {
    lacks = [{ noteID: 'n1', title: 'Salários', path: 'Salários.md' }];
    expect(await first()).toEqual({ kind: 'sent' });
    expect(paths()).toEqual(['Salários.md']);
  });

  it.each([['the cached list did not show', []], ['the cached list still shows', [{ path: 'RH/outra.md' }]]])('N3: a refused folder the server hides, which %s, never leads to the root: the note is withheld', async (_n, cached) => {
    host.loadNotesCache = async () => ({ list: cached as never });
    listed('Geral/a.md', 'RHx/b.md');
    ops.mockRejectedValueOnce(refused('folder_denied'));
    expect(await send()).toEqual({ kind: 'hidden', folder: 'RH' });
    expect(withhold.mock.calls).toEqual([[SCOPE, 'v1', ['n1']]]);
    expect([createNote.mock.calls, ops.mock.calls.length, await left()]).toEqual([[], 1, 'texto']);
    await expect(send('')).rejects.toThrow();
    expect(ops).toHaveBeenCalledTimes(1);
  });

  it('N3: when the server does not say whether it shows the folder, the root is not offered', async () => {
    listNotes.mockRejectedValue(LOST());
    ops.mockRejectedValueOnce(refused('folder_denied'));
    await expect(send()).rejects.toThrow();
    expect([await left(), lacks.length, createNote.mock.calls]).toEqual(['texto', 1, []]);
  });

  it('N3: too large for a folder says so, sends nothing and offers no root', async () => {
    await put('x'.repeat(3 * 1024 * 1024));
    expect(await send()).toEqual({ kind: 'large' });
    expect([ops.mock.calls, createNote.mock.calls, lacks.length]).toEqual([[], [], 1]);
  });

  it('a server without operations: only the root, and only after a yes', async () => {
    ops.mockRejectedValue(new ApiError(404, { error: 'not_found' }));
    expect(await send()).toEqual({ kind: 'ask', folder: '' });
    expect(createNote).not.toHaveBeenCalled();
    expect(await send('')).toEqual({ kind: 'sent' });
    expect(createNote).toHaveBeenCalledWith('v1', { title: 'Salários', body: 'texto' });
  });

  it('nor the root there, when the server does not show the folder', async () => {
    ops.mockRejectedValue(new ApiError(404, { error: 'not_found' }));
    listed();
    expect(await send()).toEqual({ kind: 'noFolders' });
    expect([createNote.mock.calls, await left(), lacks.length]).toEqual([[], 'texto', 1]);
  });

  it('a name in use gets a number', async () => {
    ops.mockRejectedValueOnce(refused('conflict', 409));
    await send();
    expect(paths()).toEqual(['RH/Salários.md', 'RH/Salários-2.md']);
  });

  it('a canvas gets its text after', async () => {
    lacks = [{ noteID: 'n1', title: 'Mapa', path: 'RH/mapa.canvas', canvas: true }];
    await send();
    expect(ops.mock.calls[0][1].ops[0].args).toEqual({ path: 'RH/mapa.canvas', kind: 'canvas', rules: false });
    expect(updateNote).toHaveBeenCalledWith('v1', 'new', { body: 'texto' });
  });
});

describe('once, and nothing newer is erased', () => {
  it('an answer that never came: the next click repeats the same request', async () => {
    ops.mockRejectedValueOnce(LOST());
    await expect(send()).rejects.toThrow();
    expect([await left(), lacks[0].sending?.path]).toEqual(['texto', 'RH/Salários.md']);
    await send();
    expect([paths(), keys()]).toEqual([['RH/Salários.md', 'RH/Salários.md'], 1]);
  });

  it('text written since that request goes under another name', async () => {
    ops.mockRejectedValueOnce(LOST());
    await expect(send()).rejects.toThrow();
    await put('mais novo');
    ops.mockRejectedValueOnce(new ApiError(409, { error: 'idempotency_mismatch' }));
    await send();
    expect(ops.mock.calls.at(-1)![1].ops[0].args).toMatchObject({ path: 'RH/Salários-2.md', text: 'mais novo' });
  });

  it('a second tab writes while it is sent: the newer text stays, and is still asked about', async () => {
    const factory = new IDBFactory();
    store = new OfflineStore(factory);
    host = { ...host, store };
    const tab2 = new OfflineStore(factory);
    await put('texto');
    ops.mockImplementationOnce(async () => {
      await put('da outra aba', tab2);
      return { results: [{ ok: true, op: 'note.create' }] };
    });
    expect(await send()).toEqual({ kind: 'newer' });
    expect([await left(), lacks.map((l) => l.noteID)]).toEqual(['da outra aba', ['n1']]);
  });

  it('a session that just ended writes first', async () => {
    const detach = store.attach(KEY, { kill: () => null });
    ops.mockImplementationOnce(async () => {
      detach(new Promise((r) => setTimeout(r, 20)).then(() => put('do editor')));
      return { results: [{ ok: true, op: 'note.create' }] };
    });
    expect(await send()).toEqual({ kind: 'newer' });
    expect(await left()).toBe('do editor');
  });

  it('two tabs at once make one request, and one note', async () => {
    const l = lacks[0];
    const both = await Promise.all([1, 2].map(() => sendAsNew(host, client, KEY, l, 'RH')));
    expect(both).toEqual([{ kind: 'sent' }, { kind: 'sent' }]);
    expect([keys(), new Set(paths()).size, await left()]).toEqual([1, 1, null]);
    // A tab whose question is older than that.
    expect(await sendAsNew(host, client, KEY, l, 'RH')).toEqual({ kind: 'sent' });
    expect(keys()).toBe(1);
  });

  it('a withheld note is not sent, whatever still lists it', async () => {
    await store.markWithheld(SCOPE, 'v1', ['n1']);
    await expect(send('')).rejects.toThrow();
    expect([ops.mock.calls, createNote.mock.calls, await left()]).toEqual([[], [], 'texto']);
  });
});
