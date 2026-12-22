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
let during: Partial<Record<'read' | 'create', () => void>> = {};
vi.mock('../../lib/api.ts', async (orig) => ({ ...(await orig<object>()), getNoteContent: async () => (during.read?.(), { body, frontmatter: '' }), updateNote: async (v: string, _id: string, p: { path: string }) => (at.push(`${v}:${p.path}`), { id: 'c', path: p.path }) }));
vi.mock('../../lib/attachments/store.ts', async (orig) => ({ ...(await orig<object>()), fileStore: () => ({ files: () => files() }) }));
vi.mock('../../lib/vaults.svelte.ts', async (orig) => ({ ...(await orig<object>()), vaults: book }));
const src = { id: 's', path: 'P/n.md', title: 'N' };
vi.mock('../../lib/notes.svelte.ts', async (orig) => ({
  ...(await orig<object>()),
  notes: {
    list: [src, { id: 'o', path: 'P/outra.md', title: 'Outra' }],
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
  it('another book opened once it was created: it still goes to its folder, in its own book', async () => {
    during.create = () => void (book.selectedID = 'w');
    await paste('Q/r');
    expect(at).toEqual(['v:Q/r/c.md']);
  });
});
