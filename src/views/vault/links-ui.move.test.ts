// "Só mover" is about links in OTHER notes: the moved notes' own links (their
// images) always keep working, or the person is told (SPEC-OPS §7.8). Run
// against a server that knows `relink` and one that does not.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../lib/types.ts';

type Count = { note: string; count: number };
type Call = { args: { path: string; to: string; relink?: string } };
let rewritten: Record<string, Count[]> = {}; // by the path a note leaves
let left: Record<string, Count[]> = {};
let knowsRelink = true;
let missing = false; // a server without the executor
/** Failures to answer with, one per request, before the server runs it. */
let first: Array<ApiError | null> = [];
/** Notes whose move fails inside a request that runs (207). */
let fails = new Set<string>();
/** The write runs, and what it left behind has a changeset or not. */
let noChangeset = false;
const busy = (s?: number) => Object.assign(new ApiError(429, { error: 'rate_limited' } as never), s == null ? {} : { retryAfter: s });
/** The dry run or the write answers with one result less. */
let short: 'dry' | 'write' | null = null;
const keys: Array<string | undefined> = [];
let refreshed = 0;
const runs: Array<{ dry: boolean; relink?: string; n: number }> = [];
const said: string[] = [];
const undone: string[] = [];
vi.mock('../../lib/api.ts', async (orig) => ({
  ...(await orig<object>()),
  ops: async (_v: string, calls: Call[], o?: { dryRun?: boolean; key?: string }) => {
    const relink = calls[0].args.relink;
    const dry = !!o?.dryRun;
    runs.push({ dry, ...(relink ? { relink } : {}), n: calls.length });
    if (!dry) keys.push(o?.key);
    if (calls.length > 100) throw new ApiError(422, { error: 'invalid_args' } as never);
    if (relink && !knowsRelink) throw new ApiError(422, { error: 'invalid_args', details: { errors: [{ op: 0, path: '/relink', message: 'unknown property' }] }, results: [] } as never);
    if (missing) throw new ApiError(404, { error: 'not_found' } as never);
    const no = first.shift();
    if (no) throw no;
    const bad = (c: Call) => !dry && fails.has(c.args.path);
    return {
      changeset_id: dry || noChangeset ? undefined : `cs${runs.length}`,
      partial: calls.some(bad),
      results: calls.slice(short === (dry ? 'dry' : 'write') ? 1 : 0).map((c) => bad(c) ? { ok: false, op: 'note.move', error: { code: 'conflict', message_pt: 'Já existe uma nota nesse caminho.' } } : ({ ok: true, result: { from: c.args.path, to: c.args.to, rewritten: rewritten[c.args.path] ?? [], ...(relink === 'own' || left[c.args.path] ? { left: left[c.args.path] ?? [] } : {}) } })),
    };
  },
  revertChangeset: async (_v: string, id: string) => (undone.push(id), { results: [{ ok: true }], partial: false }),
}));
vi.mock('../../lib/vaults.svelte.ts', async (orig) => ({ ...(await orig<object>()), vaults: { selectedID: 'outro' } }));
vi.mock('../../lib/notes.svelte.ts', async (orig) => ({ ...(await orig<object>()), notes: { list: [], refresh: async () => void refreshed++ } }));

const { moveWithLinks } = await import('./links-ui.ts');
const { LinksController } = await import('./links.svelte.ts');
const { isSaving } = await import('../../lib/unsaved.ts');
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
  keys.length = refreshed = 0;
  short = null;
  runs.length = asked.length = said.length = undone.length = 0;
  rewritten = {};
  left = {};
  answers = [];
  knowsRelink = true;
  first = [];
  missing = noChangeset = false;
  fails = new Set();
  toasts.list = [];
});

describe('no link in another note', () => {
  it('no question, through note.move, without relink', async () => {
    rewritten = { 'a.md': [{ note: 'b/a.md', count: 3 }] };
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('done');
    expect(asked).toEqual([]);
    expect(runs).toEqual([{ dry: true, n: 1 }, { dry: false, n: 1 }]);
  });
  it('a folder whose notes link to each other: no question either', async () => {
    rewritten = { 'p/a.md': [{ note: 'q/a.md', count: 1 }, { note: 'p/b.md', count: 1 }], 'p/b.md': [{ note: 'q/b.md', count: 1 }, { note: 'q/a.md', count: 1 }] };
    expect(await moveWithLinks(ws(), 'v', [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')], 'x')).toBe('done');
    expect(asked).toEqual([]);
  });
});

describe('transclusions that nothing can write to the new path', () => {
  it('every link followed but those: said with the rest, however many notes move', async () => {
    rewritten = { 'x.md': [{ note: 'c.md', count: 2 }] };
    left = { 'x.md': [{ note: 'c.md', count: 1 }, { note: 'y.md', count: 1 }] };
    answers = ['rewrite'];
    // y.md moves later in the request: its own move does not bring those back.
    expect(await moveWithLinks(ws(), 'v', [move('x.md', 'x [1].md'), move('y.md', 'z.md')], 'x')).toBe('done');
    expect(writes()).toEqual([{ dry: false, n: 2 }]);
    expect(toasts.list.at(-1)!.text).toBe('2 notas movidas · 2 links atualizados · 2 links em 2 notas ainda apontam para o caminho antigo');
  });
  it('a move in part says them too', async () => {
    left = { 'x.md': [{ note: 'c.md', count: 1 }] };
    fails = new Set(['y.md']);
    expect(await moveWithLinks(ws(), 'v', [move('x.md', 'x [1].md'), move('y.md', 'z.md')], 'x')).toBe('cancel');
    expect(toasts.list.at(-1)!.text).toBe('1 de 2 notas movidas. Já existe uma nota nesse caminho. 1 link em 1 nota ainda aponta para o caminho antigo.');
  });
});

describe('"Só mover"', () => {
  beforeEach(() => {
    rewritten = { 'a.md': [{ note: 'b/a.md', count: 3 }, { note: 'c.md', count: 2 }] };
    left = { 'a.md': [{ note: 'c.md', count: 2 }] };
    answers = ['skip'];
  });
  it('asks about the links of other notes, sends own, and says what was left', async () => {
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('done');
    expect(asked).toEqual([{ kind: 'move', links: 2, notes: 1 }]);
    expect(writes()).toEqual([{ dry: false, relink: 'own', n: 1 }]);
    expect(toasts.list.at(-1)!.text).toBe('Nota movida · 2 links em 1 nota ainda apontam para o caminho antigo');
  });
  it('a folder: one request; links of a note that moves later in it are not left', async () => {
    rewritten = { 'p/a.md': [{ note: 'q/a.md', count: 1 }, { note: 'p/b.md', count: 1 }, { note: 'c.md', count: 1 }], 'p/b.md': [{ note: 'q/b.md', count: 1 }] };
    left = { 'p/a.md': [{ note: 'p/b.md', count: 1 }, { note: 'c.md', count: 1 }], 'p/b.md': [] };
    expect(await moveWithLinks(ws(), 'v', [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')], 'x')).toBe('done');
    expect(writes()).toEqual([{ dry: false, relink: 'own', n: 2 }]);
    expect(toasts.list.at(-1)!.text).toBe('2 notas movidas · 1 link em 1 nota ainda aponta para o caminho antigo');
  });

  describe('a server that does not know relink', () => {
    beforeEach(() => void (knowsRelink = false));
    it('says so and offers every link or nothing; cancelled, nothing else is sent', async () => {
      answers = ['skip', 'cancel'];
      expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
      expect(asked.map((a) => a.kind)).toEqual(['move', 'moveAll']);
      expect(writes()).toEqual([{ dry: false, relink: 'own', n: 1 }]);
    });
    it('every link, when the person says so', async () => {
      answers = ['skip', 'rewrite'];
      expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('done');
      expect(writes()).toEqual([{ dry: false, relink: 'own', n: 1 }, { dry: false, n: 1 }]);
    });
    it('the moved note has no link of its own: the plain rename is the same', async () => {
      rewritten = { 'a.md': [{ note: 'c.md', count: 2 }] };
      expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('fallback');
      expect(asked.map((a) => a.kind)).toEqual(['move']);
    });
    it('another bad argument is not taken for it', async () => {
      knowsRelink = true;
      first = [null, new ApiError(422, { error: 'invalid_args', details: { errors: [{ op: 0, path: '/to', message: 'invalid path' }] } } as never)];
      expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
      expect(toasts.list.at(-1)!.text).toBe('Não foi possível mover a nota.');
      expect(asked.map((a) => a.kind)).toEqual(['move']);
    });
  });
});

describe('a request that runs only in part (207)', () => {
  const two = [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')];
  it('says how many moved and why, and "Desfazer" undoes those; the caller does nothing more', async () => {
    fails = new Set(['p/b.md']);
    expect(await moveWithLinks(ws(), 'v', two, 'x')).toBe('cancel');
    const last = toasts.list.at(-1)!;
    expect(last).toMatchObject({ text: '1 de 2 notas movidas. Já existe uma nota nesse caminho.', tone: 'warn' });
    last.action!.run();
    await vi.waitFor(() => expect(undone).toEqual(['cs2']));
  });
  it('one note, stopped half way: what was written can be undone', async () => {
    fails = new Set(['a.md']);
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
    expect(toasts.list.at(-1)!.text).toBe('A mudança parou no meio. Já existe uma nota nesse caminho.');
    expect(toasts.list.at(-1)!.action).toBeTruthy();
  });
  it('nothing was written: an error, nothing to undo', async () => {
    fails = new Set(['a.md']);
    noChangeset = true;
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
    expect(toasts.list).toMatchObject([{ text: 'Já existe uma nota nesse caminho.', tone: 'warn' }]);
    expect(toasts.list[0].action).toBeUndefined();
  });
  it('"Só mover": counts the links of a note that did not move after all, and says so', async () => {
    rewritten = { 'p/a.md': [{ note: 'c.md', count: 1 }] };
    left = { 'p/a.md': [{ note: 'p/b.md', count: 2 }, { note: 'c.md', count: 1 }] };
    fails = new Set(['p/b.md']);
    answers = ['skip'];
    expect(await moveWithLinks(ws(), 'v', two, 'x')).toBe('cancel');
    expect(toasts.list.at(-1)!.text).toBe('1 de 2 notas movidas. Já existe uma nota nesse caminho. 3 links em 2 notas ainda apontam para o caminho antigo. Links das notas que não foram movidas podem apontar para o lugar antigo.');
  });
});

describe('no answer to the write', () => {
  it.each([['no connection', 0, 'network_error'], ['a server error', 500, 'internal'], ['a proxy', 504, 'unknown']])('%s: says it is not known', async (_n, status, error) => {
    first = [null, new ApiError(status, { error } as never)];
    vi.useFakeTimers();
    try {
      // A toast, for as long as it takes to read: the explorer may be closed.
      expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
      await vi.advanceTimersByTimeAsync(15_000);
      expect(toasts.list.map((x) => x.text)).toEqual(['O servidor não confirmou a mudança: ela pode ter sido feita. Confira antes de repetir.']);
    } finally {
      vi.useRealTimers();
    }
    expect(writes()).toHaveLength(1);
  });
  it.each([['of the server', { results: [] }], ['without results', {}]])('a 404 %s after it was sent again: not known either, never "no converter"', async (_n, body) => {
    first = [null, Object.assign(new ApiError(404, { error: 'not_found', ...body } as never), { replay: true })];
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
    expect(toasts.list.map((x) => x.text)).toEqual(['O servidor não confirmou a mudança: ela pode ter sido feita. Confira antes de repetir.']);
  });
  it('a 404 of the write that says nothing of the note: no "no converter"', async () => {
    first = [null, new ApiError(404, { error: 'not_found' } as never)];
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
    expect(toasts.list.map((x) => x.text)).toEqual(['Não foi possível mover a nota.']);
  });
  it('fewer results than moves: an error, in the dry run and in the write', async () => {
    const two = [move('p/a.md', 'q/a.md'), move('p/b.md', 'q/b.md')];
    short = 'dry';
    await expect(moveWithLinks(ws(), 'v', two, 'x')).rejects.toThrow('Não foi possível mover a nota.');
    expect(writes()).toEqual([]);
    short = 'write';
    expect(await moveWithLinks(ws(), 'v', two, 'x')).toBe('cancel');
    expect(toasts.list.map((x) => x.text)).toEqual(['O servidor não confirmou a mudança: ela pode ter sido feita. Confira antes de repetir.']);
  });
});

describe('a note that is not there any more', () => {
  const STALE = 'Uma das notas não está mais onde a lista mostrava. A lista foi atualizada: confira e tente de novo.';
  it('the executor says 404: reads the list again and says so, never the plain rename', async () => {
    first = [new ApiError(404, { error: 'not_found', message_pt: 'Não encontrado.', results: [] } as never)];
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
    expect(toasts.list.map((x) => x.text)).toEqual([STALE]);
    expect(refreshed).toBe(1);
    expect(writes()).toEqual([]);
  });
  it('in the write too', async () => {
    first = [null, new ApiError(404, { error: 'not_found', message_pt: 'Não encontrado.', results: [] } as never)];
    expect(await moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x')).toBe('cancel');
    expect(toasts.list.map((x) => x.text)).toEqual([STALE]);
    expect(refreshed).toBe(1);
  });
});

describe('too many operations a minute', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const go = async (p: Promise<unknown>, ms: number) => {
    const r = p.then((v) => ({ v }), (e: Error) => ({ e: e.message }));
    await vi.advanceTimersByTimeAsync(ms);
    return r;
  };
  it('a short pause is waited for once, in the dry run and in the write', async () => {
    first = [busy(3), null, busy(40)];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 43_100)).toEqual({ v: 'done' });
    expect(runs.map((r) => r.dry)).toEqual([true, true, false, false]);
    expect(said).toContain('O servidor pediu uma pausa: a mudança continua em 40 segundos.');
  });
  it('a long one, or a second one, says when to try again', async () => {
    first = [busy(45)];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 100)).toEqual({ e: 'Muitas operações seguidas. Tente de novo em 45 segundos.' });
    expect(runs).toHaveLength(1);
    runs.length = 0;
    first = [null, busy(5), busy(5)];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 6000)).toEqual({ v: 'cancel' });
    expect(toasts.list.at(-1)!.text).toBe('Muitas operações seguidas. Tente de novo em 5 segundos.');
    expect(runs).toHaveLength(3);
  });
  it('after a wait of the dry run, what fails is a toast too', async () => {
    first = [busy(5), busy(5)];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 6000)).toEqual({ v: 'cancel' });
    expect(toasts.list.at(-1)!.text).toBe('Muitas operações seguidas. Tente de novo em 5 segundos.');
  });
  it('a lost answer, then a 429: the same key after the wait, and the move can be undone', async () => {
    first = [null, Object.assign(busy(40), { replay: true })];
    expect(await go(moveWithLinks(ws(), 'v', many(50), 'x'), 40_100)).toEqual({ v: 'done' });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(toasts.list.at(-1)!.action).toBeTruthy();
  });
  it('a lost answer, a 429, then a refusal: it may have run', async () => {
    first = [null, Object.assign(busy(40), { replay: true }), new ApiError(404, { error: 'not_found', results: [] } as never)];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 40_100)).toEqual({ v: 'cancel' });
    expect(toasts.list.at(-1)!.text).toBe('O servidor não confirmou a mudança: ela pode ter sido feita. Confira antes de repetir.');
  });
  it('every link after relink was refused is another write: another key', async () => {
    knowsRelink = false;
    rewritten = { 'a.md': [{ note: 'b/a.md', count: 3 }, { note: 'c.md', count: 2 }] };
    answers = ['skip', 'rewrite'];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 100)).toEqual({ v: 'done' });
    expect(new Set(keys).size).toBe(2);
  });
  it('while it waits, a reload would lose it', async () => {
    first = [null, busy(40)];
    const p = moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x');
    await vi.advanceTimersByTimeAsync(1000);
    expect(isSaving()).toBe(true);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(await p).toBe('done');
    expect(isSaving()).toBe(false);
  });
  it('without a time from the server: in a minute', async () => {
    first = [busy()];
    expect(await go(moveWithLinks(ws(), 'v', [move('a.md', 'b/a.md')], 'x'), 100)).toEqual({ e: 'Muitas operações seguidas. Tente de novo em um minuto.' });
  });
});

describe('more notes than the server moves at once', () => {
  it('refused, with how many there are and the limit; nothing is written', async () => {
    await expect(moveWithLinks(ws(), 'v', many(101), 'x')).rejects.toThrow('São 101 notas, e o limite é mover 100 de uma vez. Mova em partes menores.');
    expect(asked).toEqual([]);
    expect(writes()).toEqual([]);
    expect(runs).toEqual([{ dry: true, n: 1 }]);
  });
  it('100 go in one request', async () => {
    expect(await moveWithLinks(ws(), 'v', many(100), 'x')).toBe('done');
    expect(runs).toEqual([{ dry: true, n: 100 }, { dry: false, n: 100 }]);
  });
  it('a server without the executor moves them one by one, as before', async () => {
    missing = true;
    expect(await moveWithLinks(ws(), 'v', many(101), 'x')).toBe('fallback');
  });
});
