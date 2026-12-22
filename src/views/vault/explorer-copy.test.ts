// A note copied into another folder (yank, paste) keeps its images and
// links: their paths are relative to the note (LUMI-337).
import { beforeEach, describe, expect, it, vi } from 'vitest';

let body = '';
let files: () => Promise<Array<{ path: string }>>;
const made: string[] = [];
vi.mock('../../lib/api.ts', async (orig) => ({ ...(await orig<object>()), getNoteContent: async () => ({ body, frontmatter: '' }) }));
vi.mock('../../lib/attachments/store.ts', async (orig) => ({ ...(await orig<object>()), fileStore: () => ({ files: () => files() }) }));
vi.mock('../../lib/vaults.svelte.ts', async (orig) => ({ ...(await orig<object>()), vaults: { selectedID: 'v' } }));
const src = { id: 's', path: 'P/n.md', title: 'N' };
vi.mock('../../lib/notes.svelte.ts', async (orig) => ({
  ...(await orig<object>()),
  notes: {
    list: [src, { id: 'o', path: 'P/outra.md', title: 'Outra' }],
    create: async (i: { body?: string }) => (made.push(i.body ?? ''), { id: 'c', path: 'c.md' }),
    patch: async (_id: string, p: { path: string }) => ({ id: 'c', path: p.path }),
  },
}));

const { ExplorerController } = await import('./explorer.svelte.ts');

async function paste(dir: string): Promise<string> {
  made.length = 0;
  const x = new ExplorerController({ structuralOffline: false } as never);
  await x.ops.paste({ kind: 'note', name: 'n', note: src } as never, { dir, reveal: () => {}, removeFolder: () => {} } as never);
  return made[0];
}

describe('a copy in another folder', () => {
  beforeEach(() => {
    body = '![x 1.png](<../attachments/x 1.png>) [o](outra.md#Fim) ![[attachments/y.png]] [fora](https://a.b/c.md) ![nada](nada.png)\n';
    files = async () => [{ path: 'attachments/x 1.png' }];
  });
  it('its relative paths follow; anything else is the same text', async () => {
    expect(await paste('Q/r')).toBe('![x 1.png](<../../attachments/x 1.png>) [o](../../P/outra.md#Fim) ![[attachments/y.png]] [fora](https://a.b/c.md) ![nada](nada.png)\n');
    expect(await paste('')).toBe('![x 1.png](<attachments/x 1.png>) [o](P/outra.md#Fim) ![[attachments/y.png]] [fora](https://a.b/c.md) ![nada](nada.png)\n');
  });
  it('in the same folder it is the same text', async () => {
    expect(await paste('P')).toBe(body);
  });
  it('the files cannot be listed: the copy is made, its note links follow', async () => {
    files = () => Promise.reject(new Error('sem conexão'));
    expect(await paste('Q/r')).toContain('[o](../../P/outra.md#Fim)');
  });
});
