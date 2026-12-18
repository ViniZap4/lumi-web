// @vitest-environment jsdom
//
// Ciclo's data (SPEC-NAVEGACAO-PROJETOS §6.1.1): the summary and the viewed
// cycle's report come from the executor; a refresh waits at least 2 s and
// never runs while the window is hidden; offline, the same cores run over
// the persisted index rows.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  readCycleSummary: vi.fn(),
  readCycleReport: vi.fn(),
  readProjectStatus: vi.fn(),
}));
vi.mock('./p2api.ts', () => ({ ...api, P2Error: class extends Error {} }));
const idx = vi.hoisted(() => ({ cachedRows: vi.fn() }));
vi.mock('./issue-index.ts', () => idx);

import { CycleData, closeCount } from './cycles.svelte.ts';
import type { Row } from './types.ts';

const summary = { project: 'P.md', total: 1, max_points: 3, more: false, cycles: [{ path: 'C/S1.md', title: 'S1', status: 'active', start: '2026-12-14', end: '2026-12-20', planned: 3, done: 0, issues: 1, done_issues: 0, carried_out: 0 }] };
const rows: Row[] = [{ path: 'I/a.md', key: 'L-1', title: 'a', type: 'task', status: 'todo', category: 'todo', rank: 'a', projects: ['P.md'], cycle: 'C/S1.md', est: 3 }];
const src = { vaultID: 'v', project: 'P.md', rows, cycles: [{ path: 'C/S1.md', title: 'S1', status: 'active', start: '2026-12-14', end: '2026-12-20' }], today: '2026-12-17' };

let hidden = false;
beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  api.readCycleSummary.mockReset().mockResolvedValue(summary);
  api.readCycleReport.mockReset().mockResolvedValue({ cycle: { path: 'C/S1.md', status: 'active' }, points: { planned: 3, done: 0, open: 3, carried_out: 0 }, issues: { total: 1, done: 0, open: 1, by_category: { todo: 1 } }, burndown: [], by_assignee: [] });
  api.readProjectStatus.mockReset().mockResolvedValue({ issues: { total: 1 } });
});
afterEach(() => vi.useRealTimers());

describe('CycleData', () => {
  it('reads the summary, then the viewed cycle report', async () => {
    const d = new CycleData(src);
    await d.load('C/S1.md');
    expect(d.calculating).toBe(false);
    expect(d.cycles.map((c) => c.path)).toEqual(['C/S1.md']);
    expect(api.readCycleReport).toHaveBeenCalledWith('v', 'C/S1.md', 'P.md', expect.anything());
    expect(d.report?.points.planned).toBe(3);
    expect(d.local).toBe(false);
    d.destroy();
  });
  it('refreshes at most once per 2 s', async () => {
    const d = new CycleData(src);
    await d.load();
    d.refresh();
    d.refresh();
    await vi.advanceTimersByTimeAsync(1999);
    expect(api.readCycleSummary).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(api.readCycleSummary).toHaveBeenCalledTimes(2);
    d.destroy();
  });
  it('never reads while the window is hidden; catches up when it shows', async () => {
    const d = new CycleData(src);
    await d.load();
    hidden = true;
    d.refresh();
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.readCycleSummary).toHaveBeenCalledTimes(1);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.readCycleSummary).toHaveBeenCalledTimes(2);
    d.destroy();
  });
  it('offline: the same numbers from the index rows', async () => {
    api.readCycleSummary.mockRejectedValue(Object.assign(new Error('offline'), { offline: true }));
    const d = new CycleData(src);
    await d.load('C/S1.md');
    expect(d.local).toBe(true);
    expect(d.error).toBeNull();
    expect(d.cycles[0]).toMatchObject({ path: 'C/S1.md', planned: 3, issues: 1 });
    expect(d.report?.points).toEqual({ planned: 3, done: 0, open: 3, carried_out: 0 });
    d.destroy();
  });
  it('counts load once Relatórios asks', async () => {
    const d = new CycleData(src);
    await d.wantCounts();
    expect(d.status).toEqual({ issues: { total: 1 } });
    await d.wantCounts();
    expect(api.readProjectStatus).toHaveBeenCalledTimes(1);
    d.destroy();
  });
  it('TestCycleData_ReportRace: a slow report for an old cycle never lands over the viewed one', async () => {
    let release: (v: unknown) => void = () => {};
    api.readCycleReport.mockImplementationOnce(() => new Promise((r) => (release = r)));
    const d = new CycleData(src);
    const first = d.load('C/S1.md');
    await vi.advanceTimersByTimeAsync(0);
    (d as unknown as { reportFor: string }).reportFor = 'C/S2.md';
    release({ cycle: { path: 'C/S1.md' }, points: {}, issues: {}, burndown: [], by_assignee: [] });
    await first;
    expect(d.report).toBeNull();
    d.destroy();
  });
});

describe('closeCount', () => {
  it('TestCycleClose_CountsEveryProject: asks cycle.report for the whole book', async () => {
    api.readCycleReport.mockResolvedValueOnce({ issues: { open: 7 } });
    expect(await closeCount('v', 'C/S1.md')).toBe(7);
    expect(api.readCycleReport).toHaveBeenCalledWith('v', 'C/S1.md', 'all');
  });
  it('offline: counts the whole persisted index, every project', async () => {
    api.readCycleReport.mockRejectedValueOnce(new Error('offline'));
    idx.cachedRows.mockResolvedValueOnce([
      { ...rows[0], projects: ['P.md'] },
      { ...rows[0], path: 'I/b.md', projects: ['Q.md'] },
    ]);
    expect(await closeCount('v', 'C/S1.md')).toBe(2);
  });
});
