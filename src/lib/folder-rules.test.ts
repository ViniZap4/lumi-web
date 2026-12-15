// SPEC-ENTERPRISE §8 (E8 remainder for E5): the lock on restricted folders,
// read defensively from `GET …/folders`, and the "sem acesso" bookkeeping
// of a folder resync.
import { describe, expect, it, vi } from 'vitest';
import { parseFolderRules, loadFolderRules, renameFolder, touchesRestricted, hasFolderRoutes } from './folder-rules.ts';
import { errorMessage } from './error-message.ts';
import { isRestricted, kindOf } from './kindstyle.ts';
import { noteAccess } from './note-access.svelte.ts';
import { kinds } from './kind-index.svelte.ts';
import { ApiError } from './types.ts';
import type { ApiClient } from './api.ts';

describe('parseFolderRules', () => {
  it('reads a bare array, {folders}, {rules}; prefix or path; NFC; trims slashes', () => {
    expect(parseFolderRules([{ prefix: 'RH/' }, { prefix: 'RH/Salários/' }])).toEqual(['RH', 'RH/Salários']);
    expect(parseFolderRules({ folders: [{ path: '/Diretoria/' }] })).toEqual(['Diretoria']);
    expect(parseFolderRules({ rules: [{ prefix: 'Fin/', restricted: true, folder_level: 'write' }] })).toEqual(['Fin']);
    expect(parseFolderRules([{ prefix: 'Salários/' }])).toEqual(['Salários']);
  });
  it('skips unrestricted, none-level and malformed entries; never a traversal', () => {
    expect(parseFolderRules([{ prefix: 'A/', restricted: false }, { prefix: 'B/', level: 'none' }, { prefix: 'C/', folder_level: 'none' }])).toEqual([]);
    expect(parseFolderRules([{ prefix: '../x/' }, { prefix: 'a//b/' }, { prefix: 42 }, null, 'RH/'])).toEqual([]);
    expect(parseFolderRules(null)).toEqual([]);
    expect(parseFolderRules({ error: 'x' })).toEqual([]);
  });
  it('an older server without the route has no restricted folders; other errors keep the last set', async () => {
    const set = vi.spyOn(kinds, 'setRestricted');
    const fail = (status: number) => ({ request: () => Promise.reject(new ApiError(status, { error: 'not_found' })) }) as unknown as ApiClient;
    await loadFolderRules(fail(404), 'v-old');
    expect(set).toHaveBeenLastCalledWith('v-old', []);
    set.mockClear();
    await loadFolderRules(fail(0), 'v-old');
    expect(set).not.toHaveBeenCalled();
    const ok = { request: (p: string) => Promise.resolve(p === '/api/vaults/v1/folders' ? [{ prefix: 'RH/' }] : []) } as unknown as ApiClient;
    await loadFolderRules(ok, 'v1');
    expect(set).toHaveBeenLastCalledWith('v1', ['RH']);
    set.mockRestore();
    kinds.forget('v1');
    kinds.forget('v-old');
  });
});

describe('the lock on a restricted folder (kind icon + tone, never hex)', () => {
  it('the rule folder itself, case-folded; its style yields to the lock', () => {
    const book = { restricted: ['RH'], folders: [{ path: 'RH', icon: 'folder.star', tone: 'danger' }] };
    expect(kindOf({ path: 'RH', is_dir: true }, book)).toEqual({ kind: 'folder.restricted', icon: 'folder.lock', tone: 'warning', restricted: true });
    expect(kindOf({ path: 'rh/', is_dir: true }, book).icon).toBe('folder.lock');
    expect(kindOf({ path: 'RH/Contratos', is_dir: true }, book).icon).toBe('folder');
    expect(kindOf({ path: 'RH', is_dir: true }, {}).icon).toBe('folder');
    // A note named like the folder is still a note.
    expect(kindOf({ path: 'RH.md' }, book).kind).toBe('note');
    expect(isRestricted('/RH/', ['RH'])).toBe(true);
    expect(isRestricted('', ['RH'])).toBe(false);
  });
});

describe('noteAccess (a rule hid the open note)', () => {
  it('marks what left the list, unmarks what came back, per book', () => {
    noteAccess.forget();
    noteAccess.settle('v1', ['a', 'b', 'c'], ['a', 'c']);
    expect(noteAccess.isLost('v1', 'b')).toBe(true);
    expect(noteAccess.isLost('v1', 'a')).toBe(false);
    expect(noteAccess.isLost('v2', 'b')).toBe(false);
    noteAccess.settle('v1', ['a', 'c'], ['a', 'b', 'c']);
    expect(noteAccess.isLost('v1', 'b')).toBe(false);
    noteAccess.settle('v1', ['x'], []);
    noteAccess.forget('v1');
    expect(noteAccess.isLost('v1', 'x')).toBe(false);
  });
});

describe('folder rename over restricted folders (E5 POST …/folders/rename)', () => {
  it('touchesRestricted: the rule folder, one under it, or one it sits in (case-folded)', () => {
    expect(touchesRestricted(['RH'], 'rh')).toBe(true);
    expect(touchesRestricted(['Empresa/RH'], 'Empresa')).toBe(true);
    expect(touchesRestricted(['RH'], 'RH/Contratos')).toBe(true);
    expect(touchesRestricted(['RH'], 'RHX')).toBe(false);
    expect(touchesRestricted([], 'RH')).toBe(false);
  });
  it('posts {from, to} as prefixes; reads the moved count', async () => {
    const calls: Array<[string, unknown]> = [];
    const client = { request: (p: string, o: { body?: unknown }) => (calls.push([p, o.body]), Promise.resolve({ notes: 3, rules: 1 })) } as unknown as ApiClient;
    expect(await renameFolder(client, 'v1', 'RH', 'Pessoas/RH')).toEqual({ kind: 'done', notes: 3 });
    expect(calls).toEqual([['/api/vaults/v1/folders/rename', { from: 'RH/', to: 'Pessoas/RH/' }]]);
  });
  const fail = (status: number, error = 'not_found') => ({ request: () => Promise.reject(new ApiError(status, { error })) }) as unknown as ApiClient;
  const code = async (p: Promise<unknown>) => p.then(() => null, (e: ApiError) => e.code);

  it('a server without the folders routes (GET …/folders 404) is unsupported: the caller moves note by note', async () => {
    await loadFolderRules(fail(404), 'v-old2');
    expect(hasFolderRoutes('v-old2')).toBe(false);
    // Not even asked: the per-note moves run.
    const never = { request: () => Promise.reject(new Error('must not be called')) } as unknown as ApiClient;
    expect(await renameFolder(never, 'v-old2', 'RH', 'X')).toEqual({ kind: 'unsupported' });
    expect(await renameFolder(fail(405), 'v-unknown', 'RH', 'X')).toEqual({ kind: 'unsupported' });
    kinds.forget('v-old2');
  });

  it('a server with the folders routes: a 404 means nothing moved (never the per-note fallback); codes are kept', async () => {
    await loadFolderRules({ request: () => Promise.resolve({ folders: [{ prefix: 'RH/', level: 'write' }] }) } as unknown as ApiClient, 'v-e5');
    expect(hasFolderRoutes('v-e5')).toBe(true);
    expect(await code(renameFolder(fail(404), 'v-e5', 'RH', 'X'))).toBe('folder_nothing');
    expect(await code(renameFolder(fail(409, 'conflict'), 'v-e5', 'RH', 'X'))).toBe('folder_conflict');
    for (const c of ['folder_declassify', 'folder_denied', 'folder_has_files', 'rule_exists', 'invalid_folder']) {
      expect(await code(renameFolder(fail(c === 'invalid_folder' ? 422 : c.startsWith('folder_d') ? 403 : 409, c), 'v-e5', 'RH', 'X'))).toBe(c);
    }
    kinds.forget('v-e5');
  });

  it('every rename error reads as plain copy', () => {
    for (const c of ['folder_has_files', 'rule_exists', 'folder_conflict', 'invalid_folder', 'folder_nothing']) {
      const m = errorMessage(new ApiError(409, { error: c }));
      expect(m, c).not.toBe(c);
      expect(m.length, c).toBeGreaterThan(10);
    }
    expect(errorMessage(new ApiError(409, { error: 'rule_exists' }))).toBe('Já existe uma pasta restrita com esse nome.');
  });
  it('folder_declassify and folder_denied read as plain pt-BR', () => {
    expect(errorMessage(new ApiError(403, { error: 'folder_declassify' }))).toContain('pasta restrita');
    expect(errorMessage(new ApiError(403, { error: 'folder_denied' }))).toBe('Você não pode escrever nesta pasta.');
  });
});
