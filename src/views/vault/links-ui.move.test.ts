// "Só mover" is about links in OTHER notes: the moved notes' own links (their
// images) always keep working, or the person is told (SPEC-OPS §7.8). Run
// against a server that knows `relink` and one that does not.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/types.ts';

type Count = { note: string; count: number };
type Call = { args: { path: string; to: string; relink?: string } };
let rewritten: Record<string, Count[]> = {}; // by the path a note leaves
let left: Record<string, Count[]> = {};
let knowsRelink = true;
let failAt = Infinity; // the write that fails
let failure = () => new ApiError(500, { error: 'internal' } as never);
const runs: Array<{ dry: boolean; relink?: string; n: number }> = [];
const said: string[] = [];
const undone: string[] = [];
vi.mock('../../lib/api.ts', async (orig) => ({
  ...(await orig<object>()),
  ops: async (_v: string, calls: Call[], o?: { dryRun?: boolean }) => {
    const relink = calls[0].args.relink;
    const dry = !!o?.dryRun;
    runs.push({ dry, ...(relink ? { relink } : {}), n: calls.length });
    if (calls.length > 100) throw new ApiError(422, { error: 'invalid_args' } as never);
    if (relink && !knowsRelink) throw new ApiError(422, { error: 'invalid_args', details: { errors: [{ op: 0, path: '/relink', message: 'unknown property' }] }, results: [] } as never);
    if (!dry && runs.filter((r) => !r.dry).length === failAt) throw failure();
    return {
      changeset_id: dry ? undefined : `cs${runs.length}`,
      results: calls.map((c) => ({ ok: true, result: { from: c.args.path, to: c.args.to, rewritten: rewritten[c.args.path] ?? [], ...(relink === 'own' ? { left: left[c.args.path] ?? [] } : {}) } })),
      partial: false,
    };
  },
  revertChangeset: async (_v: string, id: string) => (undone.push(id), { results: [{ ok: true }], partial: false }),
}));
vi.mock('../../lib/vaults.svelte.ts', async (orig) => ({ ...(await orig<object>()), vaults: { selectedID: 'v' } }));
vi.mock('../../lib/notes.svelte.ts', async (orig) => ({ ...(await orig<object>()), notes: { list: [], refresh: async () => {} } }));

const { moveWithLinks } = await import('./links-ui.ts');
const { LinksController } = await import('./links.svelte.ts');
const { toasts } = await import('../../lib/toasts.svelte.ts');

const move = (path: string, to: string) => ({ note: { id: path, path } as never, to });
const many = (n: number) => Array.from({ length: n }, (_, i) => move(`p/${i}.md`, `q/${i}.md`));

/** Every dialog shown and what the person answers, in order. */
const asked: Array<{ kind: string; links?: number; notes?: number }> = [];
let answers: string[] = [];
function ws(): never {
  const ctl = new LinksController({} as never);
  let dialog: { kind: string; links?: number; notes?: number; resolve(c: string | null): void } | null = null;
  Object.defineProperty(ctl, 'dialog', {
    get: () => dialog,
    set: (d) => {
      dialog = d;
      if (!d) return;
      asked.push({ kind: d.kind, ...(d.links != null ? { links: d.links, notes: d.notes } : {}) });
      queueMicrotask(() => {
        const a = answers.shift();
        d.resolve(a === 'cancel' ? null : (a ?? null));
      });
    },
  });
  return { flash: (t: string) => void said.push(t), links: ctl } as never;
}
const writes = () => runs.filter((r) => !r.dry);

beforeEach(() => {
  runs.length = asked.length = said.length = undone.length = 0;
  rewritten = {};
  left = {};
  answers = [];
  knowsRelink = true;
  failAt = Infinity;
  toasts.list = [];
});

describe('no link in another note', () => {
  it('no question, through note.move, without relink', async () => {
    rewritten = { 'a.md': [{ note: 'b/a.md', count: 3 }] };
    expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('done');
    expect(asked).toEqual([]);
    expect(runs).toEqual([{ dry: true, n: 1 }, { dry: false, n: 1 }]);
  });
  it('a folder whose notes link to each other: no question either', async () => {
    rewritten = { 'p/a.md': [{ note: 'q/a.md', count: 1 }, { note: 'p/b.md', count: 1 }], 'p/b.md': [{ note: 'q/b.md', count: 1 }, { note: 'q/a.md', count: 1 }] };
    expect(await moveWithLinks(ws(), [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')], 'x')).toBe('done');
    expect(asked).toEqual([]);
  });
});

describe('"Só mover"', () => {
  beforeEach(() => {
    rewritten = { 'a.md': [{ note: 'b/a.md', count: 3 }, { note: 'c.md', count: 2 }] };
    left = { 'a.md': [{ note: 'c.md', count: 2 }] };
    answers = ['skip'];
  });
  it('asks about the links of other notes, sends own, and says what was left', async () => {
    expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('done');
    expect(asked).toEqual([{ kind: 'move', links: 2, notes: 1 }]);
    expect(writes()).toEqual([{ dry: false, relink: 'own', n: 1 }]);
    expect(toasts.list.at(-1)!.text).toBe('Nota movida · 2 links em 1 nota ainda apontam para o caminho antigo');
  });
  it('a folder: one request; links of a note that moves later in it are not left', async () => {
    rewritten = { 'p/a.md': [{ note: 'q/a.md', count: 1 }, { note: 'p/b.md', count: 1 }, { note: 'c.md', count: 1 }], 'p/b.md': [{ note: 'q/b.md', count: 1 }] };
    left = { 'p/a.md': [{ note: 'p/b.md', count: 1 }, { note: 'c.md', count: 1 }], 'p/b.md': [] };
    expect(await moveWithLinks(ws(), [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')], 'x')).toBe('done');
    expect(writes()).toEqual([{ dry: false, relink: 'own', n: 2 }]);
    expect(toasts.list.at(-1)!.text).toBe('2 notas movidas · 1 link em 1 nota ainda aponta para o caminho antigo');
  });

  describe('a server that does not know relink', () => {
    beforeEach(() => void (knowsRelink = false));
    it('says so and offers every link or nothing; cancelled, nothing else is sent', async () => {
      answers = ['skip', 'cancel'];
      expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
      expect(asked.map((a) => a.kind)).toEqual(['move', 'moveAll']);
      expect(writes()).toEqual([{ dry: false, relink: 'own', n: 1 }]);
    });
    it('every link, when the person says so', async () => {
      answers = ['skip', 'rewrite'];
      expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('done');
      expect(writes()).toEqual([{ dry: false, relink: 'own', n: 1 }, { dry: false, n: 1 }]);
    });
    it('the moved note has no link of its own: the plain rename is the same', async () => {
      rewritten = { 'a.md': [{ note: 'c.md', count: 2 }] };
      expect(await moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).toBe('fallback');
      expect(asked.map((a) => a.kind)).toEqual(['move']);
    });
    it.each([
      ['a server error', 500, { error: 'internal' }],
      ['another bad argument', 422, { error: 'invalid_args', details: { errors: [{ op: 0, path: '/to', message: 'invalid path' }] } }],
    ])('%s is not taken for it', async (_n, status, body) => {
      knowsRelink = true;
      failAt = 1;
      failure = () => new ApiError(status, body as never);
      await expect(moveWithLinks(ws(), [move('a.md', 'b/a.md')], 'x')).rejects.toThrow();
      expect(asked.map((a) => a.kind)).toEqual(['move']);
    });
  });
});

describe('more notes than one request takes', () => {
  beforeEach(() => void (rewritten = { 'p/0.md': [{ note: 'q/0.md', count: 1 }, { note: 'c.md', count: 1 }] }));
  it('every link: in parts, and "Desfazer" undoes them all, the last first', async () => {
    answers = ['rewrite'];
    expect(await moveWithLinks(ws(), many(230), 'x')).toBe('done');
    expect(runs.map((r) => [r.dry, r.n])).toEqual([[true, 100], [true, 100], [true, 30], [false, 100], [false, 100], [false, 30]]);
    toasts.list.at(-1)!.action!.run();
    await vi.waitFor(() => expect(undone).toEqual(['cs6', 'cs5', 'cs4']));
  });
  it('only the own links: never in parts; it says so', async () => {
    answers = ['skip', 'cancel'];
    expect(await moveWithLinks(ws(), many(101), 'x')).toBe('cancel');
    expect(asked.map((a) => a.kind)).toEqual(['move', 'moveAll']);
    expect(writes()).toEqual([]);
  });
  it('a part fails: says how many went', async () => {
    answers = ['rewrite'];
    failAt = 2;
    await expect(moveWithLinks(ws(), many(150), 'x')).rejects.toThrow('100 de 150 notas movidas');
  });
});
