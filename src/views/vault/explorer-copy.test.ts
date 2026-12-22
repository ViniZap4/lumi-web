// A note copied into another folder (yank, paste) keeps its images and
// links: their paths are relative to the note (LUMI-337).
import { beforeEach, describe, expect, it, vi } from 'vitest';

let body = '';
let files: () => Promise<Array<{ path: string }>>;
const made: string[] = [];
const said: string[] = [];
const at: string[] = [];
const book = { selectedID: 'v' };
/** Runs as the server answers the call of that name. */
let during: Partial<Record<'read' | 'create' | 'rules', () => void>> = {};
vi.mock('../../lib/api.ts', async (orig) => ({ ...(await orig<object>()), getNoteContent: async () => (during.read?.(), { body, frontmatter: '' }), updateNote: async (v: string, _id: string, p: { path: string }) => (at.push(`${v}:${p.path}`), { id: 'c', path: p.path }) }));
vi.mock('../../lib/attachments/store.ts', async (orig) => ({ ...(await orig<object>()), fileStore: () => ({ files: () => files() }) }));
vi.mock('../../lib/vaults.svelte.ts', async (orig) => ({ ...(await orig<object>()), vaults: book }));
let rule = false;
vi.mock('../../lib/templates/templates.ts', () => ({
  templateConfig: async () => (during.rules?.(), {}),
  folderHasRule: () => rule,
  createNote: async (v: string) => (at.push(`rule ${v}`), during.create?.(), { id: 'r', path: 'P/r.md' }),
  createInFolder: async (v: string, folder: string, i: { body?: string }) => (made.push(i.body ?? ''), at.push(`${v}:${folder}/c.md`), during.create?.(), { id: 'c', path: `${folder}/c.md` }),
  opMessage: () => 'x',
}));
const src = { id: 's', vault_id: 'v', path: 'P/n.md', title: 'N' };
vi.mock('../../lib/notes.svelte.ts', async (orig) => ({
  ...(await orig<object>()),
  notes: {
    vaultID: 'v',
    list: [src, { id: 'o', path: 'P/outra.md', title: 'Outra' }],
    refresh: async () => {},
    select: async (id: string) => void at.push(`select ${id}`),
    create: async (i: { body?: string }) => (made.push(i.body ?? ''), during.create?.(), { id: 'c', path: 'c.md' }),
    patch: async (_id: string, p: { path: string }) => (at.push(`${book.selectedID}:${p.path}`), { id: 'c', path: p.path }),
  },
}));

const { ExplorerController } = await import('./explorer.svelte.ts');

async function paste(dir: string): Promise<string> {
  made.length = said.length = at.length = 0;
  book.selectedID = 'v';
  const x = new ExplorerController({ structuralOffline: false, flash: (m: string) => void said.push(m) } as never);
  await x.ops.paste({ kind: 'note', name: 'n', note: src } as never, { dir, reveal: () => {}, removeFolder: () => {} } as never);
  return made[0];
}

describe('a copy in another folder', () => {
  beforeEach(() => {
    during = {};
    body = '![x 1.png](<../attachments/x 1.png>) [o](outra.md#Fim) ![[attachments/y.png]] [fora](https://a.b/c.md) ![nada](nada.png)\n';
    files = async () => [{ path: 'attachments/x 1.png' }];
  });
  it('its relative paths follow; anything else is the same text', async () => {
    expect(await paste('Q/r')).toBe('![x 1.png](<../../attachments/x 1.png>) [o](../../P/outra.md#Fim) ![[attachments/y.png]] [fora](https://a.b/c.md) ![nada](nada.png)\n');
    expect(said).toEqual([]); // one of them is missing, but the list was read
    expect(await paste('')).toBe('![x 1.png](<attachments/x 1.png>) [o](P/outra.md#Fim) ![[attachments/y.png]] [fora](https://a.b/c.md) ![nada](nada.png)\n');
  });
  it('in the same folder it is the same text', async () => {
    expect(await paste('P')).toBe(body);
    expect(said).toEqual([]);
  });
  it('the files cannot be listed: the copy is made, its note links follow', async () => {
    files = () => Promise.reject(new Error('sem conexão'));
    expect(await paste('Q/r')).toContain('[o](../../P/outra.md#Fim)');
    expect(said).toEqual(['Não foi possível ler os arquivos do livro: confira as imagens da cópia.']);
  });
  it('the files cannot be listed and no image needs them: nothing to say', async () => {
    files = () => Promise.reject(new Error('sem conexão'));
    body = '[o](outra.md) [fora](https://a.b/c.png) ![r](/attachments/x.png) [nada](nada.md)\n';
    await paste('Q/r');
    expect(said).toEqual([]);
  });
  it.each(['read', 'files'] as const)('another book opened during the %s: no note there, and it says so', async (when) => {
    const go = () => void (book.selectedID = 'w');
    if (when === 'read') during.read = go;
    else files = async () => (go(), []);
    await expect(paste('Q/r')).rejects.toThrow('O livro mudou: a nota não foi colada.');
    expect(made).toEqual([]);
    expect(said).toEqual(['O livro mudou: a nota não foi colada.']);
  });
  it('another book opened once it was created: it is in its folder, in its own book, and not opened in the other', async () => {
    during.create = () => void (book.selectedID = 'w');
    await paste('Q/r');
    expect(at).toEqual(['v:Q/r/c.md']);
  });
});

describe('another book is opened while a move or a new note waits', () => {
  const links = (how: string) => ({ moveWithLinks: async (v: string) => (at.push(`ask ${v}`), (book.selectedID = 'w'), how) });
  const nav = { dir: 'P', extraDirs: new Set(), current: {}, reveal: () => {}, removeFolder: () => {}, goTo: () => {} } as never;
  const make = (how = 'fallback') => new ExplorerController({ structuralOffline: false, flash: (m: string) => void said.push(m), links: links(how) } as never);
  beforeEach(() => {
    made.length = said.length = at.length = 0;
    book.selectedID = 'v';
    during = {};
    rule = false;
  });
  it('dragged onto a folder: the plain rename goes to its own book', async () => {
    await make().ops.move!('n:s', { kind: 'folder', path: 'Q' } as never);
    expect(at).toEqual(['ask v', 'v:Q/n.md']);
  });
  it('renamed: the same', async () => {
    await make().runPlan({ kind: 'rename', entry: { kind: 'note', note: src } } as never, { kind: 'note', path: 'Q/x.md' } as never, nav);
    expect(at).toEqual(['ask v', 'v:Q/x.md']);
  });
  it('a folder: every note of it', async () => {
    await make().runPlan({ kind: 'rename' } as never, { kind: 'folder', from: 'P', to: 'Q' } as never, nav);
    expect(at).toEqual(['ask v', 'v:Q/n.md', 'v:Q/outra.md']);
  });
  it('a new note: not made in the other book, and it says so', async () => {
    during.rules = () => void (book.selectedID = 'w');
    await expect(make().runPlan({ kind: 'new' } as never, { kind: 'note', title: 'X', folder: 'P' } as never, nav)).rejects.toThrow('O livro mudou: a nota não foi criada.');
    expect(made).toEqual([]);
    expect(said).toEqual(['O livro mudou: a nota não foi criada.']);
  });
  it('the same with a folder rule: nothing was asked of the server yet', async () => {
    rule = true;
    during.rules = () => void (book.selectedID = 'w');
    await expect(make().runPlan({ kind: 'new' } as never, { kind: 'note', title: 'X', folder: 'P' } as never, nav)).rejects.toThrow('O livro mudou: a nota não foi criada.');
    expect(at).toEqual([]);
  });
  it.each([true, false])('another book opened as the note is made (by a folder rule: %s): it is in its own book, not opened in the other, and nothing says it was not made', async (by) => {
    rule = by;
    during.create = () => void (book.selectedID = 'w');
    await make().runPlan({ kind: 'new' } as never, { kind: 'note', title: 'X', folder: 'P' } as never, nav);
    expect(at).toEqual([by ? 'rule v' : 'v:P/c.md']);
    expect(said).toEqual([]);
  });
});
