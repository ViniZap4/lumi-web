// @vitest-environment jsdom
//
// `u` / `.` coverage in the pane views (SPEC-KEYMAP history.undo /
// history.repeat): the shared journal, the board's and the canvas's
// `.`, the project view's journal of tab writes, the calendar's `.` and
// `u`, and the undo a calendar / agenda / Início write hands back.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mount, unmount, flushSync, tick } from 'svelte';

const api = vi.hoisted(() => ({
  ops: vi.fn(),
  revert: vi.fn(),
}));
vi.mock('./api.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api.ts')>()),
  ops: api.ops,
  revertChangeset: api.revert,
}));

import { VerbHistory } from './verb-history.ts';
import { KanbanKeys, type KanbanCursor } from './kanban/kanban-keys.ts';
import { CanvasKeys } from './canvas/canvas-keys.ts';
import { ProjectActions } from './projects/actions.ts';
import { runItemOp } from './dates/agenda.svelte.ts';
import { HomeKeymap } from './home/home-keymap.ts';
import CalendarView from '../components/dates/CalendarView.svelte';
import type { AgendaItem } from './ops/dates-ops.ts';
import type { NoteSummary } from './types.ts';

beforeEach(() => {
  api.ops.mockReset();
  api.revert.mockReset();
});

describe('VerbHistory', () => {
  it('u pops the newest undo; . runs the last verb on the new target', async () => {
    const h = new VerbHistory<string>();
    const log: string[] = [];
    expect(await h.undo()).toBe('Nada para desfazer.');
    expect(h.repeat('a')).toBe('Nada para repetir.');
    h.record(() => (log.push('undo 1'), true), (t) => log.push('again ' + t));
    h.record(() => (log.push('undo 2'), true), (t) => log.push('again2 ' + t));
    expect(h.repeat(null)).toBe('Nenhum item sob o cursor.');
    expect(h.repeat('b')).toBeNull();
    expect(await h.undo()).toBeNull();
    expect(await h.undo()).toBeNull();
    expect(log).toEqual(['again2 b', 'undo 2', 'undo 1']);
  });

  it('a write that cannot repeat clears `.`; a failed undo has its own toast: nothing is said twice', async () => {
    const h = new VerbHistory<string>();
    h.record(() => true, () => {});
    h.record(() => false);
    expect(h.canRepeat).toBe(false);
    expect(await h.undo()).toBeNull();
  });
});

it('an undo that worked in part shows one message, not two', async () => {
  const { toasts } = await import('./toasts.svelte.ts');
  toasts.clear();
  api.revert.mockResolvedValue({ partial: true, results: [{ ok: true }, { ok: false, error: { code: 'x', message_pt: 'Mudou.' } }] });
  const a = new ProjectActions('v', 'P.md', () => {});
  a.record('cs');
  expect(await a.undo()).toBeNull();
  expect(toasts.list.map((x) => x.text)).toEqual(['Desfeito só em parte: 1 de 2 notas voltaram. Mudou.']);
});

describe('board `.` (kanban-keys)', () => {
  const shape = [3, 2, 1];
  const feed = (k: KanbanKeys, key: string, cur: KanbanCursor, shiftKey = false) => k.feed({ key, shiftKey }, cur, shape);

  it('repeats the last move, toggle, delete or column move from the cursor as it is now', () => {
    const k = new KanbanKeys();
    expect(feed(k, '.', { lane: 0, card: 0 })).toBeNull();
    expect(feed(k, 'L', { lane: 0, card: 1 })).toEqual({ kind: 'moveCard', toLane: 1, toIndex: 1 });
    // Moving the cursor is not a change: `.` still means L.
    expect(feed(k, 'j', { lane: 0, card: 0 })).toMatchObject({ kind: 'cursor' });
    expect(feed(k, '.', { lane: 1, card: 0 })).toEqual({ kind: 'moveCard', toLane: 2, toIndex: 0 });
    // Shift+→ is L too.
    feed(k, 'x', { lane: 0, card: 0 });
    expect(feed(k, '.', { lane: 0, card: 2 })).toEqual({ kind: 'advance' });
    // dd (a two-key change) replays whole.
    expect(feed(k, 'd', { lane: 0, card: 0 })).toBeNull();
    expect(feed(k, 'd', { lane: 0, card: 0 })).toEqual({ kind: 'delete' });
    expect(feed(k, '.', { lane: 1, card: 1 })).toEqual({ kind: 'delete' });
    expect(k.pending).toBeNull();
    feed(k, 'g', { lane: 0, card: 0 });
    expect(feed(k, 't', { lane: 0, card: 0 })).toEqual({ kind: 'advance' });
    expect(feed(k, '.', { lane: 2, card: 0 })).toEqual({ kind: 'advance' });
    feed(k, '>', { lane: 0, card: 0 });
    expect(feed(k, '.', { lane: 1, card: 0 })).toEqual({ kind: 'moveLane', toIndex: 2 });
    // Out of room: nothing (never another verb).
    expect(feed(k, '.', { lane: 2, card: 0 })).toBeNull();
    expect(feed(k, 'ArrowRight', { lane: 0, card: 0 }, true)).toEqual({ kind: 'moveCard', toLane: 1, toIndex: 0 });
    expect(feed(k, '.', { lane: 1, card: 1 })).toEqual({ kind: 'moveCard', toLane: 2, toIndex: 1 });
  });

  it('a new card, a rename or the filter are not repeated', () => {
    const k = new KanbanKeys();
    feed(k, 'x', { lane: 0, card: 0 });
    feed(k, 'a', { lane: 0, card: 0 });
    feed(k, '/', { lane: 0, card: 0 });
    expect(feed(k, '.', { lane: 0, card: 1 })).toEqual({ kind: 'advance' });
  });
});

describe('canvas `.` (canvas-keys)', () => {
  it('repeats the last nudge, delete or color on the selection; nothing in Reading', () => {
    const k = new CanvasKeys();
    expect(k.feed({ key: '.' }, true)).toBeNull();
    const nudge = k.feed({ key: 'L' }, true);
    expect(nudge).toMatchObject({ kind: 'nudge' });
    expect(k.feed({ key: 'l' }, true)).toMatchObject({ kind: 'pan' });
    expect(k.feed({ key: '.' }, true)).toEqual(nudge);
    expect(k.feed({ key: '.' }, false)).toBeNull();
    k.feed({ key: 'c' }, true);
    expect(k.feed({ key: '3' }, true)).toEqual({ kind: 'color', color: '3' });
    expect(k.feed({ key: '.' }, true)).toEqual({ kind: 'color', color: '3' });
    expect(k.feed({ key: '.' }, true, true)).toBeNull();
    k.feed({ key: 'd' }, true);
    expect(k.feed({ key: '.' }, true)).toEqual({ kind: 'delete' });
  });
});

describe('project view journal (ProjectActions)', () => {
  const list: NoteSummary[] = [{ id: 'b1', vault_id: 'v', path: 'P/backlog.md', title: 'b', created_at: '', updated_at: '' }];
  const okOps = (cs: string) => ({ results: [{ ok: true }], changeset_id: cs });

  it('tab writes join u (newest first) and their own `.` (on that tab only)', async () => {
    api.ops.mockResolvedValue(okOps('cs-x'));
    api.revert.mockResolvedValue({ results: [] });
    const a = new ProjectActions('v', 'P/project.md', () => {}, () => list);
    const card = { kind: 'card' as const, board: 'P/backlog.md', addr: { id: 'c' }, done: false, label: 'c' };
    expect(await a.run('toggle', card)).toBeNull();
    let shifted = 0;
    a.record('cs-date', { tab: 'roadmap', run: () => { shifted++; } });
    expect(await a.repeat(card, 'issues')).toBe('Nada para repetir nesta aba.');
    expect(await a.repeat(null, 'roadmap')).toBeNull();
    expect(shifted).toBe(1);
    // A tab that is gone answers false.
    a.record('cs-date2', { tab: 'roadmap', run: () => false });
    expect(await a.repeat(null, 'roadmap')).toBe('Nada para repetir nesta aba.');
    expect(await a.undo()).toBeNull();
    expect(await a.undo()).toBeNull();
    expect(await a.undo()).toBeNull();
    expect(api.revert.mock.calls.map((c) => c[1])).toEqual(['cs-date2', 'cs-date', 'cs-x']);
    expect(await a.undo()).toBe('Nada para desfazer.');
    // x then a plan (not repeatable): `.` has nothing.
    await a.run('toggle', card);
    a.record('cs-plan');
    expect(await a.repeat(card, 'backlog')).toBe('Nada para repetir.');
  });
});

describe('agenda writes hand back their undo', () => {
  it('an executor write: u reverts its changeset', async () => {
    api.ops.mockResolvedValue({ results: [{ ok: true }], changeset_id: 'cs-1' });
    api.revert.mockResolvedValue({ results: [] });
    const it: AgendaItem = { kind: 'task', note: 'n.md', note_id: 'n', order: 0, title: 't', date: '2026-12-03', done: false, addr: { h: 'a', n: 0 } } as AgendaItem;
    const r = await runItemOp('v', it, 'task.toggle', { task: it.addr, checked: true }, 'ok');
    expect(r.ok).toBe(true);
    expect(r.ok && r.undo).toBeTypeOf('function');
    expect(await (r as { undo: () => Promise<boolean> }).undo()).toBe(true);
    expect(api.revert).toHaveBeenCalledWith('v', 'cs-1', expect.anything());
  });
});

describe('A-116: a key held in the calendar', () => {
  it('x, > and . write once; l goes on', () => {
    const today = '2026-12-03';
    const target = document.body.appendChild(document.createElement('div'));
    const [onmove, ontoggle, onundo, onanchor] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const it1 = { kind: 'task', note: 'd.md', note_id: 'd', order: 0, title: 'A', date: today, time: '09:00', done: false, addr: { h: 'A', n: 0 } } as AgendaItem;
    const cmp = mount(CalendarView, { target, props: { items: [it1], today, anchor: today, mode: 'day', onanchor, onmode: () => {}, onmove, ontoggle, onundo } });
    flushSync();
    const root = target.querySelector<HTMLElement>('[data-testid=calendar-view]')!;
    const key = (k: string, repeat = false) => (root.dispatchEvent(new KeyboardEvent('keydown', { key: k, repeat, bubbles: true, cancelable: true })), flushSync());
    const hold = (k: string) => (key(k), [1, 2, 3, 4].forEach(() => key(k, true)));
    key('Tab');
    hold('x');
    expect(ontoggle).toHaveBeenCalledTimes(1);
    hold('.');
    expect(ontoggle).toHaveBeenCalledTimes(2);
    hold('>');
    expect(onmove).toHaveBeenCalledTimes(1);
    hold('u');
    expect(onundo).toHaveBeenCalledTimes(1);
    onanchor.mockClear();
    hold('l');
    expect(onanchor).toHaveBeenCalledTimes(5);
    void unmount(cmp);
    target.remove();
  });
});

describe('calendar `.` and `u` (CalendarView)', () => {
  const today = '2026-12-03';
  const item = (title: string, time: string, order: number): AgendaItem =>
    ({ kind: 'task', note: 'd.md', note_id: 'd', order, title, date: today, time, done: false, addr: { h: title, n: 0 } }) as AgendaItem;

  it('. repeats > / + / x on the focused item; a count replaces the old one; u asks the host', async () => {
    const moves: string[] = [];
    const toggles: string[] = [];
    let undos = 0;
    const target = document.createElement('div');
    document.body.appendChild(target);
    const cmp = mount(CalendarView, {
      target,
      props: {
        items: [item('A', '09:00', 0), item('B', '10:00', 1)],
        today,
        anchor: today,
        mode: 'day',
        onanchor: () => {},
        onmode: () => {},
        onmove: (it: AgendaItem, d: string, t?: string) => moves.push(`${it.title} ${d} ${t ?? ''}`.trim()),
        ontoggle: (it: AgendaItem) => toggles.push(it.title),
        onundo: () => undos++,
      },
    });
    flushSync();
    await tick();
    const root = target.querySelector<HTMLElement>('[data-testid=calendar-view]') ?? target.firstElementChild as HTMLElement;
    const key = (k: string) => {
      root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      flushSync();
    };
    key('Tab'); // A
    key('+');
    expect(moves).toEqual([`A ${today} 09:15`]);
    key('Tab'); // B
    key('.');
    expect(moves[1]).toBe(`B ${today} 10:15`);
    key('3');
    key('.');
    expect(moves[2]).toBe(`B ${today} 10:45`);
    key('x');
    key('Tab');
    key('.');
    expect(toggles).toEqual(['B', 'A']);
    key('u');
    expect(undos).toBe(1);
    unmount(cmp);
    target.remove();
  });
});
