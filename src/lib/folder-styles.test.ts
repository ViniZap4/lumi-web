// Folder styles (SPEC-CORES-TIPOS §7): the picker's list edits, the move
// rewrite that runs with a folder move (§7.4), and the kind index's live
// preview and CT3 `meta` feed (§3.1).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ calls: [] as Array<{ path: string; method?: string; body?: unknown }>, stored: [] as unknown[], status: 200 }));
vi.mock('./books.svelte.ts', () => ({
  books: {
    isReadOnly: () => false,
    clientForVault: () => ({
      request: async (path: string, init?: { method?: string; body?: unknown }) => {
        h.calls.push({ path, method: init?.method, body: init?.body });
        if (init?.method === 'PATCH') {
          if (h.status !== 200) {
            const { ApiError } = await import('./types.ts');
            throw new ApiError(h.status, { error: 'capability_missing' });
          }
          h.stored = (init.body as { explorer: { folders: unknown[] } }).explorer.folders;
        }
        return { timezone: 'UTC', daily: { folder: '' }, explorer: { folders: h.stored } };
      },
    }),
  },
}));

import { setFolderStyle, ownEntry, existingFolders, saveFolderStyles, followFolderMove, folderStylesAfterMove } from './folder-styles.ts';
import { kinds } from './kind-index.svelte.ts';
import type { FolderStyleEntry } from './kindstyle.ts';

const L: FolderStyleEntry[] = [
  { path: 'Projetos', tone: 'primary', icon: 'folder.star' },
  { path: 'Projetos/Arquivo', icon: 'folder.archive' },
  { path: 'Diário', tone: 'info', inherit: false },
];

beforeEach(() => {
  h.calls = [];
  h.stored = [];
  h.status = 200;
  kinds.forget();
});

describe('setFolderStyle', () => {
  it('replaces in place, appends new, removes empty drafts', () => {
    expect(setFolderStyle(L, 'Projetos', { tone: 'accent', icon: 'folder' })[0]).toEqual({ path: 'Projetos', tone: 'accent' });
    expect(setFolderStyle(L, 'Notas', { icon: 'folder.journal' }).at(-1)).toEqual({ path: 'Notas', icon: 'folder.journal' });
    expect(setFolderStyle(L, 'Projetos/Arquivo', { tone: null, icon: 'folder' }).map((e) => e.path)).toEqual(['Projetos', 'Diário']);
    expect(setFolderStyle(L, 'Diário', null)).toHaveLength(2);
  });
  it('stores inherit only when false and only with a tone', () => {
    expect(setFolderStyle([], 'A', { tone: 'warning', inherit: false })).toEqual([{ path: 'A', tone: 'warning', inherit: false }]);
    expect(setFolderStyle([], 'A', { tone: 'warning', inherit: true })).toEqual([{ path: 'A', tone: 'warning' }]);
    expect(setFolderStyle([], 'A', { icon: 'folder.code', inherit: false })).toEqual([{ path: 'A', icon: 'folder.code' }]);
  });
  it('ownEntry and existingFolders', () => {
    expect(ownEntry(L, 'Diário')?.tone).toBe('info');
    expect(ownEntry(L, 'Nada')).toBeNull();
    expect([...existingFolders(['a/b/c.md', 'x.md', 'a/d.md'])].sort()).toEqual(['a', 'a/b']);
  });
});

describe('folderStylesAfterMove (fileops, §7.4)', () => {
  it('a move carries the folder and everything under it', () => {
    const r = folderStylesAfterMove(L, 'Projetos', 'Trabalho/Projetos');
    expect(r.changed).toBe(true);
    expect(r.list.map((e) => e.path)).toEqual(['Trabalho/Projetos', 'Trabalho/Projetos/Arquivo', 'Diário']);
    expect(r.list[0]).toMatchObject({ tone: 'primary', icon: 'folder.star' });
  });
  it('a delete drops them; a prefix that is not a folder boundary is untouched', () => {
    expect(folderStylesAfterMove(L, 'Projetos', null).list.map((e) => e.path)).toEqual(['Diário']);
    expect(folderStylesAfterMove(L, 'Proj', 'X')).toEqual({ list: L, changed: false });
  });
});

describe('kind index: folder styles', () => {
  it('a preview recolours folders until it is dropped', async () => {
    kinds.configure('v1', { explorer: { folders: L } });
    expect(kinds.styleOf('v1', 'Projetos/Arquivo', true)).toMatchObject({ icon: 'folder.archive', tone: 'primary' });
    kinds.previewFolders('v1', setFolderStyle(L, 'Projetos', { tone: 'danger', icon: 'folder.star' }));
    expect(kinds.styleOf('v1', 'Projetos/Arquivo', true).tone).toBe('danger');
    expect(kinds.folders('v1')).toEqual(L);
    kinds.previewFolders('v1', null);
    expect(kinds.styleOf('v1', 'Projetos/Arquivo', true).tone).toBe('primary');
  });
  it('the note list meta feeds the index; once a book sends meta, absent means none', () => {
    kinds.learnList('v1', [{ path: 'a.md' }]);
    expect(kinds.metaOf('v1', 'a.md')).toBeUndefined();
    kinds.learnList('v1', [{ path: 'a.md', meta: { lumi: 'project' } }, { path: 'b.md' }]);
    expect(kinds.styleOf('v1', 'a.md').kind).toBe('project');
    expect(kinds.metaOf('v1', 'b.md')).toBeNull();
    kinds.learnList('v1', [{ path: 'a.md' }]);
    expect(kinds.styleOf('v1', 'a.md').kind).toBe('note');
  });
});

describe('writes', () => {
  it('saveFolderStyles validates, PATCHes explorer.folders only and stores the answer', async () => {
    expect(await saveFolderStyles('v1', [{ path: 'A', tone: '#ff0000' }])).toMatchObject({ ok: false });
    expect(h.calls).toHaveLength(0);
    const r = await saveFolderStyles('v1', [{ path: 'A', tone: 'accent' }]);
    expect(r).toEqual({ ok: true });
    expect(h.calls[0]).toMatchObject({ path: '/api/vaults/v1/settings', method: 'PATCH', body: { explorer: { folders: [{ path: 'A', tone: 'accent' }] } } });
    expect(kinds.styleOf('v1', 'A', true).tone).toBe('accent');
  });
  it('a 403 reads as denied', async () => {
    h.status = 403;
    expect(await saveFolderStyles('v1', [{ path: 'A', tone: 'accent' }])).toMatchObject({ ok: false, denied: true });
  });
  it('followFolderMove: rows follow at once; the server answer wins when it already rewrote', async () => {
    kinds.configure('v1', { explorer: { folders: L } });
    h.stored = [{ path: 'Trabalho', tone: 'primary', icon: 'folder.star' }];
    await followFolderMove('v1', 'Projetos', 'Trabalho');
    expect(h.calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
    expect(kinds.folders('v1')).toEqual([{ path: 'Trabalho', tone: 'primary', icon: 'folder.star' }]);
  });
});
