// @vitest-environment jsdom
//
// What the writing keys of a project write on: only issues the person picked
// or stands on, one write per press, whatever the write, a reload or somebody
// else does to the list meanwhile.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';
import type { Row } from '../../lib/projects2/types.ts';

type Call = { op: string; args: Record<string, unknown> };
const h = vi.hoisted(() => ({ cat: (s: string) => ({ doing: 'active', review: 'active' })[s] ?? s, rows: [] as unknown[], sent: [] as unknown[][], fail: false, notes: () => [] as unknown[] }));

vi.mock('../../lib/projects2/p2book.ts', async (orig) => {
  const m = await orig<typeof import('../../lib/projects2/p2book.ts')>();
  return { ...m, loadBookModel: async () => m.modelOf({ projects: { model: 2 }, issues: {} } as never, 'v') };
});
vi.mock('../../lib/projects2/issue-index.ts', async (orig) => ({ ...(await orig<object>()), syncIssueIndex: vi.fn(async () => [...h.rows]), cachedRows: vi.fn(async () => null) }));
vi.mock('../../lib/projects2/p2api.ts', async (orig) => {
  const cycle = { path: 'S1.md', title: 'S1', status: 'active', start: '2026-12-14', end: '2026-12-27', planned: 0, done: 0, issues: 0, done_issues: 0, carried_out: 0 };
  return {
    ...(await orig<object>()),
    readProjects: async () => [{ path: 'P.md', title: 'Web', status: 'active' }],
    readRoadmap: async () => ({ cycles: [], releases: [] }),
    readCycleSummary: async () => ({ project: 'P.md', cycles: [cycle], total: 1, max_points: 1, more: false }),
    readCycleReport: async () => { throw new Error('none'); },
    write: async (_v: string, calls: Call[]) => {
      h.sent.push(calls);
      if (h.fail) throw new Error('refused');
      for (const c of calls) {
        if (c.op === 'issue.create') {
          h.rows = [...h.rows, { path: 'T/N.md', key: 'N', title: 'N', type: 'bug', status: 'todo', category: 'todo', rank: 'N', projects: ['P.md'] }];
          return { changeset: 'csN', results: [{ ok: true, result: { path: 'T/N.md', key: 'N' } }] };
        }
        const keys = (c.args.issues as string[] | undefined) ?? [c.args.issue as string];
        h.rows = (h.rows as Row[]).map((r) => {
          if (!keys.includes(r.key)) return r;
          if (c.op === 'cycle.plan') return { ...r, cycle: c.args.mode === 'add' ? 'S1.md' : undefined };
          const status = c.op === 'issue.move' ? c.args.status : c.args.field === 'status' ? c.args.value : null;
          return status ? { ...r, status: String(status), category: h.cat(String(status)) } : r;
        });
      }
      return { changeset: 'cs' + h.sent.length, results: calls.map(() => ({ ok: true, result: {} })) };
    },
  };
});
vi.mock('../../lib/pane-notes.ts', async (orig) => ({ ...(await orig<object>()), usePaneNotes: () => () => h.notes() }));
vi.mock('../../lib/note-content.ts', async (orig) => ({ ...(await orig<object>()), loadNote: async () => ({ content: { body: '', frontmatter: {} } }) }));

import ProjectPaneView2 from './ProjectPaneView2.svelte';
import { syncIssueIndex } from '../../lib/projects2/issue-index.ts';

const EP = Element.prototype as unknown as Record<string, unknown>;
EP.getAnimations ??= () => [];
EP.animate ??= () => ({ cancel() {}, finish() {}, play() {}, finished: Promise.resolve() });
(globalThis as { CSS?: unknown }).CSS ??= { escape: (x: string) => x.replace(/[^\w-]/g, '\\$&') };

const TODO = 'todo';
const DOING = 'doing';
const DONE = 'done';
const row = (key: string, status: string, cycle?: string): Row => ({ path: `T/${key}.md`, key, title: key, type: 'task', status, category: h.cat(status), rank: key, projects: ['P.md'], ...(cycle ? { cycle } : {}) });

let notes = $state.raw<unknown[]>([]);
let cmp: Record<string, unknown> | null = null;
let el: HTMLElement;

async function settle(n = 12): Promise<void> {
  for (let i = 0; i < n; i++) {
    await tick();
    await new Promise((r) => setTimeout(r, 0));
  }
  flushSync();
}
async function open(tab: string, rows: Row[]): Promise<void> {
  h.rows = rows;
  document.body.innerHTML = '<div id="t"></div>';
  cmp = mount(ProjectPaneView2, { target: document.getElementById('t')!, props: { view: 'project', vaultID: 'v', noteID: 'p', notePath: 'P.md', body: '', active: true, tab, openLink: () => {}, acquireSession: async () => 'no', releaseSession: () => {} } as never });
  await settle(40);
  el = document.querySelector<HTMLElement>('[data-testid="project2-view"]')!;
}
async function key(k: string, repeat = false): Promise<void> {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, repeat, bubbles: true, cancelable: true }));
  await settle();
}
const keys = async (...ks: string[]) => { for (const k of ks) await key(k); };
/** The issues each write named. */
const wrote = (from = 0): string[][] => (h.sent.slice(from) as Call[][]).map((cs) => cs.flatMap((c) => (c.args.issues as string[] | undefined) ?? [c.args.issue as string]).sort());
const at = (): string | undefined => (document.querySelector<HTMLElement>('.ir.cur')?.dataset.path ?? '').slice(2, -3);
const picked = (): string[] => [...document.querySelectorAll<HTMLElement>('.ir.sel')].map((x) => x.dataset.path!.slice(2, -3)).sort();
const notice = (): string => document.querySelector('[data-testid="p2-notice"]')?.textContent ?? '';
/** Somebody else writes; the feed tells and the rows are read again. */
async function others(f: (r: Row) => Row): Promise<void> {
  h.rows = (h.rows as Row[]).map(f);
  const n = vi.mocked(syncIssueIndex).mock.calls.length;
  notes = [{ id: 'x', path: 'x.md', updated_at: String(n) }];
  flushSync();
  await vi.waitFor(() => expect(vi.mocked(syncIssueIndex).mock.calls.length).toBeGreaterThan(n), { timeout: 4000 });
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  h.sent = [];
  h.fail = false;
  notes = [];
  h.notes = () => notes;
});
afterEach(async () => {
  if (cmp) await unmount(cmp);
  cmp = null;
});

describe('B-97: a selection holds the issues that were picked, never what lies between them', () => {
  const mixed = () => [row('A', TODO), row('B', DOING), row('C', TODO), row('D', DOING), row('E', TODO)];

  it('a second L writes the same issues, with strangers between them now (Lista)', async () => {
    await open('list', mixed());
    await keys('g', 'g', 'j', 'V', 'j');
    expect(picked()).toEqual(['A', 'C']);
    await key('L');
    expect(picked()).toEqual(['A', 'C']);
    await key('L');
    expect(wrote()).toEqual([['A', 'C'], ['A', 'C']]);
  });

  it('the same on the Quadro', async () => {
    await open('board', mixed());
    await keys('g', 'g');
      document.querySelector<HTMLElement>('[id="p2-r-T/A.md"]')!.click();
    await settle();
    await keys('V', 'j', 'L', 'L');
    expect(wrote()).toEqual([['A', 'C'], ['A', 'C']]);
  });

  it('what somebody else moves in between is not picked, and what they take away is not written', async () => {
    await open('list', mixed());
    await keys('g', 'g', 'j', 'V', 'j', 'j');
    expect(picked()).toEqual(['A', 'C', 'E']);
    await others((r) => (r.key === 'B' ? { ...r, status: TODO, category: TODO } : r));
    expect(picked()).toEqual(['A', 'C', 'E']);
    await others((r) => (r.key === 'C' ? { ...r, projects: ['Other.md'] } : r));
    expect(picked()).toEqual(['A', 'E']);
    await key('L');
    expect(wrote()).toEqual([['A', 'E']]);
  });

  it('a selection with nothing left writes to nobody', async () => {
    await open('list', mixed());
    await keys('g', 'g', 'j', 'V');
    await others((r) => (r.key === 'A' ? { ...r, projects: [] } : r));
    expect(picked()).toEqual([]);
    await key('L');
    expect(wrote()).toEqual([]);
    expect(notice()).toContain('escolha outra');
  });

  it('a movement takes the range again; done and delete name the picked ones only', async () => {
    await open('list', mixed());
    await keys('g', 'g', 'j', 'V', 'j', 'j', 'k');
    expect(picked()).toEqual(['A', 'C']);
    await keys('d', 'd', 'y');
    expect(wrote()).toEqual([['A', 'C']]);
  });

  it('a click on the status of another issue is for that one alone', async () => {
    await open('list', mixed());
    await keys('g', 'g', 'j', 'V', 'j');
    document.querySelector<HTMLElement>('[data-path="T/D.md"] .ir-st')!.click();
    await settle();
    expect(picked()).toEqual([]);
    expect(at()).toBe('D');
  });
});

describe('B-98: the cursor stays with its issue; one that left hands its keys to nobody', () => {
  it('Lista: L follows the issue, and stops when it leaves the list', async () => {
    await open('list', [row('A', TODO), row('B', TODO), row('C', DOING)]);
    await keys('g', 'g', 'j');
    expect(at()).toBe('A');
    for (let i = 0; i < 7; i++) await key('L');
    expect(new Set(wrote().flat())).toEqual(new Set(['A']));
    expect(at()).not.toBe('A');
    expect(notice()).toContain('escolha outra');
    const n = h.sent.length;
    await keys('x', 'H', 'm');
    expect(h.sent.length).toBe(n);
  });

  it('the first step after that takes the row that came into its place', async () => {
    await open('list', [row('A', TODO), row('B', TODO), row('C', TODO)]);
    await keys('g', 'g', 'j', 'x', 'x');
    expect(wrote()).toEqual([['A']]);
    expect(at()).toBe('B');
    await keys('j', 'x');
    expect(wrote()).toEqual([['A'], ['B']]);
  });

  it('somebody else takes the issue away: x writes to no neighbour', async () => {
    await open('list', [row('A', TODO), row('B', TODO)]);
    await keys('g', 'g', 'j');
    await others((r) => (r.key === 'A' ? { ...r, status: DONE, category: DONE } : r));
    expect(at()).toBe('B');
    await key('x');
    expect(wrote()).toEqual([]);
    document.querySelector<HTMLElement>('[data-path="T/B.md"]')!.click();
    await settle();
    await key('x');
    expect(wrote()).toEqual([['B']]);
  });

  it('a refused write brings the issue back, and the cursor with it', async () => {
    await open('list', [row('A', TODO), row('B', TODO)]);
    await keys('g', 'g', 'j');
    h.fail = true;
    await key('x');
    expect(at()).toBe('A');
  });

  it('Ciclo: the cursor goes with the planned issue; h goes on where it was', async () => {
    await open('cycle', [row('A', TODO), row('B', TODO), row('C', TODO), row('D', TODO)]);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="cycle-backlog"] .ir')).toBeTruthy());
    await settle(20);
    await keys('g', 'g', 'j');
    expect(at()).toBe('B');
    await keys('L', 'L', 'L');
    expect(wrote()).toEqual([['B']]);
    expect(at()).toBe('B');
    await key('h');
    expect(at()).toBe('C');
    await keys('L', 'h', 'L');
    expect(wrote()).toEqual([['B'], ['C'], ['D']]);
    await key('H');
    expect(wrote().at(-1)).toEqual(['D']);
    expect(at()).toBe('D');
  });
});

describe('the cursor on a row nobody chose', () => {
  const inBacklog = async (rows: Row[]) => {
    await open('cycle', rows);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="cycle-backlog"] .ir')).toBeTruthy());
    await settle(20);
    await keys('g', 'g');
  };

  it('Ciclo: with the cursor\'s issue taken away, L plans the rest of the selection, a second L nobody', async () => {
    await inBacklog([row('A', TODO), row('C', TODO), row('E', TODO)]);
    await keys('V', 'j');
    expect(picked()).toEqual(['A', 'C']);
    await others((r) => (r.key === 'C' ? { ...r, projects: [] } : r));
    await keys('L', 'L');
    expect(wrote()).toEqual([['A']]);
  });

  it('a list that emptied: what somebody else adds is not in hand', async () => {
    await open('list', [row('A', TODO), row('B', DONE)]);
    await keys('g', 'g', 'j', 'x');
    expect(wrote()).toEqual([['A']]);
    await others((r) => (r.key === 'B' ? { ...r, status: TODO, category: TODO } : r));
    expect(at()).toBe('B');
    await key('x');
    expect(wrote()).toEqual([['A']]);
  });

  it('a new issue the filter hides leaves the cursor on nobody', async () => {
    await open('list', [row('A', TODO), row('B', TODO)]);
    const f = document.querySelector<HTMLInputElement>('[data-testid="p2-filter"]')!;
    f.value = 'type:task';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await keys('g', 'g', 'j', 'a');
    const cap = document.querySelector<HTMLInputElement>('[data-testid="p2-capture"]')!;
    cap.value = 'Falha nova';
    cap.dispatchEvent(new Event('input', { bubbles: true }));
    cap.form!.requestSubmit();
    await settle();
    expect(wrote().length).toBe(1);
    await others((r) => r);
    await key('x');
    expect(wrote().length).toBe(1);
    await keys('j', 'x');
    expect(wrote().length).toBe(2);
  });

  it('e, A and C do not take the neighbour either', async () => {
    await open('list', [row('A', TODO), row('B', TODO)]);
    await keys('g', 'g', 'j', 'x', 'e');
    expect(document.querySelector('[data-testid="p2-capture"]')).toBeNull();
    expect(notice()).toContain('escolha outra');
    await keys('A', 'C');
    expect(document.querySelector('[data-testid="p2-capture"]')).toBeNull();
  });

  it('a filter that changes nothing on screen hides no departure', async () => {
    await open('list', [row('A', TODO), row('B', TODO)]);
    await keys('g', 'g', 'j');
    const f = document.querySelector<HTMLInputElement>('[data-testid="p2-filter"]')!;
    f.value = 'status:open';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    await others((r) => (r.key === 'A' ? { ...r, status: DONE, category: DONE } : r));
    await key('x');
    expect(wrote()).toEqual([]);
  });
});

describe('B-99: a held key writes once', () => {
  const hold = async (k: string) => { await key(k); for (let i = 0; i < 11; i++) await key(k, true); };

  it.each(['L', 'x', 'J'])('Lista: %s', async (k) => {
    await open('list', [row('A', TODO), row('B', TODO), row('C', TODO)]);
    await keys('g', 'g', 'j');
    await hold(k);
    expect(h.sent.length).toBe(1);
  });

  it('Ciclo: L; and j goes on when held', async () => {
    await open('cycle', [row('A', TODO), row('B', TODO), row('C', TODO)]);
    await vi.waitFor(() => expect(document.querySelector('[data-testid="cycle-backlog"] .ir')).toBeTruthy());
    await settle(20);
    await keys('g', 'g', 'j', 'j', 'g', 'g');
    await key('j', true);
    await key('j', true);
    expect(at()).toBe('C');
    await hold('L');
    expect(wrote()).toEqual([['C']]);
  });

  it('a key still held does not answer the question it opened', async () => {
    await open('list', [row('A', TODO), row('B', TODO)]);
    await keys('g', 'g', 'j', 'd', 'd');
    await key('d', true);
    await key('Enter', true);
    expect(document.querySelector('[data-testid="p2-confirm"]')).toBeTruthy();
    expect(h.sent.length).toBe(0);
    await key('y');
    expect(wrote()).toEqual([['A']]);
  });
});
