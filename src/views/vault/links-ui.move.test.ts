// "Só mover" is about links in OTHER notes: a move that only rewrites the
// moved notes' own links (their images) never asks.
import { beforeEach, describe, expect, it, vi } from 'vitest';

let rewritten: Array<Array<{ note: string; count: number }>> = [];
const runs: boolean[] = [];
vi.mock('../../lib/api.ts', async (orig) => ({
  ...(await orig<object>()),
  ops: async (_v: string, calls: Array<{ args: { path: string; to: string } }>, o?: { dryRun?: boolean }) => {
    runs.push(!!o?.dryRun);
    return { changeset_id: 'cs', results: calls.map((c, i) => ({ ok: true, result: { from: c.args.path, to: c.args.to, rewritten: rewritten[i] } })) };
  },
}));
vi.mock('../../lib/vaults.svelte.ts', async (orig) => ({ ...(await orig<object>()), vaults: { selectedID: 'v' } }));
vi.mock('../../lib/notes.svelte.ts', async (orig) => ({ ...(await orig<object>()), notes: { refresh: async () => {} } }));

const { moveWithLinks } = await import('./links-ui.ts');
const { LinksController } = await import('./links.svelte.ts');

const move = (path: string, to: string) => ({ note: { id: path, path } as never, to });

describe('LUMI-337: moving a note keeps its own images', () => {
  const asked: unknown[] = [];
  const ws = () => {
    const links = { dialog: null as { resolve: (c: string) => void } | null };
    return { flash: () => {}, links: { confirmMove: (l: string, c: { links: number; notes: number }) => {
      const p = LinksController.prototype.confirmMove.call(links as never, l, c);
      if (links.dialog) (asked.push(c), links.dialog.resolve('skip'));
      return p;
    } } } as never;
  };
  beforeEach(() => { asked.length = 0; runs.length = 0; });

  it('only its own links change: no question, through note.move', async () => {
    rewritten = [[{ note: 'b/a.md', count: 3 }]];
    expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('done');
    expect(asked).toEqual([]);
    expect(runs).toEqual([true, false]);
  });
  it('a folder whose notes link to each other: no question either', async () => {
    rewritten = [[{ note: 'q/a.md', count: 1 }, { note: 'p/b.md', count: 1 }], [{ note: 'q/b.md', count: 1 }, { note: 'q/a.md', count: 1 }]];
    expect(await moveWithLinks(ws(), [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')], 'x')).toBe('done');
    expect(asked).toEqual([]);
  });
  it('links in other notes: asks about those, not its own', async () => {
    rewritten = [[{ note: 'b/a.md', count: 3 }, { note: 'c.md', count: 2 }]];
    expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('fallback');
    expect(asked).toEqual([{ links: 2, notes: 1 }]);
    expect(runs).toEqual([true]);
  });
});
