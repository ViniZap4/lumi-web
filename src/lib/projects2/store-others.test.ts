// @vitest-environment jsdom
//
// Somebody else changes issues while this person drags or writes: nothing is
// taken out of the hand, painted over, or lost without a word.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ write: vi.fn(), rows: [] as unknown[] }));
vi.mock('./p2api.ts', async (orig) => ({ ...(await orig<object>()), write: api.write, readProjects: vi.fn(async () => []), readRoadmap: vi.fn(async () => ({ cycles: [], releases: [] })) }));
vi.mock('./issue-index.ts', async (orig) => ({ ...(await orig<object>()), syncIssueIndex: vi.fn(async () => api.rows), cachedRows: vi.fn(async () => null) }));

import { toasts } from '../toasts.svelte.ts';
import { ProjectsStore2 } from './store.svelte.ts';
import { Others } from './others.ts';
import type { Row } from './types.ts';

const NAMES: Record<string, string> = { todo: 'A fazer', doing: 'Fazendo', done: 'Feito' };
const row = (key: string, status: string): Row => ({ path: `T/${key}.md`, key, title: key, type: 'task', status, category: status, rank: key, projects: ['P.md'] });
const said = vi.spyOn(toasts, 'push');
const words = () => said.mock.calls.map((c) => String(c[0]));
const flush = () => new Promise((r) => setTimeout(r, 0));

let s: ProjectsStore2;
let others: Others;
beforeEach(async () => {
  said.mockClear();
  api.write.mockReset().mockResolvedValue({ changeset: 'cs', results: [{ ok: true, result: {} }] });
  s = new ProjectsStore2('v', 'P.md', 'me');
  others = new Others(s);
  s.model = { reg: { status: (id: string) => (NAMES[id] ? { id, name: NAMES[id], category: id } : undefined) } } as never;
  api.rows = [row('A', 'todo'), row('B', 'todo')];
  await s.reload();
});
const status = (k: string) => s.rows.find((r) => r.key === k)?.status;

describe('somebody else changes issues meanwhile', () => {
  it('TestStore_HoldWhileDragging: the rows stay under the hand, and are there when it lets go', async () => {
    s.hold();
    api.rows = [row('B', 'doing')];
    const before = s.rows;
    await s.reload();
    expect(s.rows).toBe(before);
    s.letGo();
    expect(s.rows.map((r) => r.key)).toEqual(['B']);
    expect(status('B')).toBe('doing');
  });

  it('two move one issue: the last one stands and is told, the first one is told too', async () => {
    s.hold();
    api.rows = [row('A', 'done'), row('B', 'todo')];
    await s.reload();
    const r = others.drop('T/A.md', 'doing')!;
    expect(r.status).toBe('done');
    expect(words()).toEqual(['A: outra pessoa tinha movido para Feito; ficou o seu movimento']);
    api.rows = [row('A', 'doing'), row('B', 'todo')];
    await s.move(r, { status: 'doing' }, 'moved');
    await flush();
    said.mockClear();
    api.rows = [row('A', 'todo'), row('B', 'todo')];
    await s.reload();
    expect(words()).toEqual(['A: outra pessoa moveu para A fazer depois de você']);
    await s.reload();
    expect(words().length).toBe(1);
  });

  it('nothing is said of my own next move, or of an issue moved to the same place', async () => {
    api.rows = [row('A', 'doing'), row('B', 'todo')];
    await s.move(s.rows[0]!, { status: 'doing' }, 'moved');
    await flush();
    api.rows = [row('A', 'done'), row('B', 'todo')];
    await s.move(s.rows[0]!, { status: 'done' }, 'moved');
    await flush();
    expect(words()).toEqual(['moved', 'moved']);
  });

  it('TestStore_ReadDuringWrite: what is read while my move is on its way does not paint it back', async () => {
    let done!: (x: unknown) => void;
    api.write.mockReturnValue(new Promise((ok) => (done = ok)));
    const p = s.move(s.rows[0]!, { status: 'doing' }, 'moved');
    expect(status('A')).toBe('doing');
    await s.reload(); // somebody else's change; the server has not mine yet
    expect(status('A')).toBe('doing');
    api.rows = [row('A', 'doing'), row('B', 'done')];
    done({ changeset: 'cs', results: [{ ok: true, result: {} }] });
    await p;
    await flush();
    expect(status('A')).toBe('doing');
    expect(status('B')).toBe('done');
  });

  it('TestStore_ReadBeforeTheWriteIsNotPainted: another card is lifted when my move ends', async () => {
    let done!: (x: unknown) => void;
    api.write.mockReturnValue(new Promise((ok) => (done = ok)));
    const p = s.move(s.rows[0]!, { status: 'doing' }, 'moved');
    others.wrote('T/A.md', 'doing');
    others.hand(true, false);
    await s.reload(); // still says "todo" of A
    api.rows = new Promise(() => {}) as never; // the next read is slow
    done({ changeset: 'cs', results: [{ ok: true, result: {} }] });
    await p; // the next read is on its way
    said.mockClear();
    others.hand(false, false);
    expect(status('A')).toBe('doing');
    expect(words()).toEqual([]);
  });

  it('TestOthers_LetGoWithoutTheRight: a role lost in the middle of a drag does not freeze the rows', async () => {
    expect(others.hand(true, true)).toBe(false);
    others.hand(true, false);
    api.rows = [row('B', 'todo')];
    await s.reload();
    expect(s.rows).toHaveLength(2);
    others.hand(false, true);
    expect(s.rows.map((r) => r.key)).toEqual(['B']);
  });

  it('a refused move: my paint goes, what the others did meanwhile stays', async () => {
    api.write.mockRejectedValue(new Error('no'));
    api.rows = [row('A', 'todo'), row('B', 'done')];
    await s.move(s.rows[0]!, { status: 'doing' }, 'moved');
    await flush();
    expect(status('A')).toBe('todo');
    expect(status('B')).toBe('done');
  });

  it('an issue that went away while it was dragged: a word, and no move', async () => {
    s.hold();
    api.rows = [row('B', 'todo')];
    await s.reload();
    expect(others.drop('T/A.md', 'doing')).toBeNull();
    expect(words()[0]).toContain('apagou este cartão');
  });
});
