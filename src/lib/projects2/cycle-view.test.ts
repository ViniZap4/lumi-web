// Ciclo's view model (SPEC-NAVEGACAO-PROJETOS §6, §6.2.1): the columns,
// the client-side refusals of L / H, the `C` suggestion and the chart
// series; plus the local fallback of cycle.summary over index rows, which
// must agree with the planner (one shared core).

import { describe, expect, it } from 'vitest';
import { averageOf, cycleColumns, flowBands, nextOpenCycle, openInCycle, parseNewCycle, planRefusal, planTargets, suggestNext, velocity } from './cycle-view.ts';
import { localReport, localSummary, pointRows } from './cycles.svelte.ts';
import { runMulti } from '../ops/run.ts';
import type { SummaryRow } from '../ops/projects2-cycles.ts';
import type { Row } from './types.ts';

const row = (path: string, o: Partial<Row> = {}): Row => ({ path, key: path.toUpperCase(), title: path, type: 'task', status: 'todo', category: 'todo', rank: 'a', projects: ['P/Web.md'], ...o });
const cy = (path: string, o: Partial<SummaryRow> = {}): SummaryRow => ({ path, status: 'planned', planned: 0, done: 0, issues: 0, done_issues: 0, carried_out: 0, ...o });

describe('cycle columns', () => {
  const rows = [row('a'), row('b', { cycle: 'C/S2.md' }), row('c', { cycle: 'C/S3.md', carried: ['C/S2.md'] }), row('d', { category: 'done' }), row('e', { cycle: 'C/S2.md', category: 'done' })];
  it('backlog holds open issues without a cycle; the cycle its own, then the carried', () => {
    const c = cycleColumns(rows, 'C/S2.md');
    expect(c.backlog.map((r) => r.path)).toEqual(['a']);
    expect(c.cycle.map((r) => r.path)).toEqual(['b', 'e']);
    expect(c.carried.map((r) => r.path)).toEqual(['c']);
  });
  it('L and H refuse at the edges before any request', () => {
    const s2 = cy('C/S2.md');
    expect(planRefusal([rows[1]], s2, 'in')).toBe('inCycle');
    expect(planRefusal([rows[0]], s2, 'out')).toBe('inBacklog');
    expect(planRefusal([rows[0]], cy('C/S1.md', { status: 'closed' }), 'in')).toBe('closed');
    expect(planRefusal([rows[2]], s2, 'out')).toBe('notHere');
    expect(planRefusal([rows[0], rows[1]], s2, 'in')).toBeNull();
    expect(planTargets([rows[0], rows[1]], 'C/S2.md', 'in').map((r) => r.path)).toEqual(['a']);
  });
  it('C offers the next number and the span after the last dated cycle', () => {
    const cs = [cy('C/S90.md', { title: 'S90', start: '2026-12-07', end: '2026-12-20' })];
    expect(suggestNext(cs, '2026-12-17')).toEqual({ title: 'S91', start: '2026-12-21', end: '2027-01-03' });
    expect(suggestNext([], '2026-12-17')).toEqual({ title: '', start: '2026-12-17', end: '2026-12-30' });
    expect(parseNewCycle('Sprint A', { start: '2026-12-21', end: '2027-01-03' })).toEqual({ title: 'Sprint A', start: '2026-12-21', end: '2027-01-03' });
    expect(parseNewCycle('S9 2027-01-04', { start: '2026-12-21', end: '2027-01-03' })).toEqual({ title: 'S9', start: '2027-01-04', end: '2027-01-17' });
    expect(parseNewCycle('S9 2027-01-04 2027-01-01', { start: '2026-12-21', end: '2027-01-03' })).toBeNull();
    expect(parseNewCycle('  ', { start: '2026-12-21', end: '2027-01-03' })).toBeNull();
  });
  it('TestCycleClose_NextTarget: the not-closed cycle starting first after the end (the planner rule)', () => {
    const cs = [
      cy('a', { status: 'active', start: '2026-12-07', end: '2026-12-20' }),
      cy('b', { status: 'closed', start: '2026-12-21', end: '2027-01-03' }),
      cy('o', { start: '2026-12-14', end: '2026-12-27' }), // overlaps: starts before a ends
      cy('c', { start: '2027-01-04', end: '2027-01-17' }),
      cy('u'), // undated: never a target
    ];
    expect(nextOpenCycle(cs, 'a')?.path).toBe('c');
    expect(nextOpenCycle(cs, 'c')).toBeNull();
    expect(nextOpenCycle(cs, 'missing')).toBeNull();
  });
  it('TestCycleClose_CountsEveryProject: N counts the book, not the project', () => {
    const rows = [row('a', { cycle: 'C/S2.md', projects: ['P/Web.md'] }), row('b', { cycle: 'C/S2.md', projects: ['P/Mac.md'] }), row('c', { cycle: 'C/S2.md', category: 'done' }), row('d', { cycle: 'C/S3.md' })];
    expect(openInCycle(rows, 'C/S2.md')).toBe(2);
  });
});

describe('Relatórios series', () => {
  it('velocity reads closed cycles; averages of the last n', () => {
    const bars = velocity([cy('a', { status: 'closed', planned: 10, done: 6 }), cy('b', { status: 'active', planned: 5 }), cy('c', { status: 'closed', planned: 4, done: 4 })]);
    expect(bars.map((b) => [b.path, b.under])).toEqual([['a', true], ['c', false]]);
    expect(averageOf(bars, 3)).toBe(5);
    expect(averageOf([], 3)).toBeNull();
  });
  it('flow counts created and closed per week, cumulative', () => {
    const f = flowBands([row('a', { created: '2026-12-01' }), row('b', { created: '2026-12-09', category: 'done', closed_at: '2026-12-15' })], '2026-12-17', 3);
    expect(f).toEqual([
      { week: '2026-11-30', created: 1, closed: 0 },
      { week: '2026-12-07', created: 2, closed: 0 },
      { week: '2026-12-14', created: 2, closed: 1 },
    ]);
    expect(flowBands([row('a')], '2026-12-17')).toEqual([]);
  });
});

describe('the local fallback agrees with the planner', () => {
  const notes = {
    'Projetos/Web.md': { text: '# x\n', meta: { lumi: 'project', title: 'Web' } },
    'C/S1.md': { text: '# x\n', meta: { lumi: 'cycle', title: 'S1', start: '2026-12-01', end: '2026-12-07', status: 'closed', capacity: 5 } },
    'C/S2.md': { text: '# x\n', meta: { lumi: 'cycle', title: 'S2', start: '2026-12-08', end: '2026-12-14', status: 'active' } },
    'I/A.md': { text: '# x\n', meta: { lumi: 'issue', key: 'L-1', title: 'A', type: 'task', status: 'done', closed_at: '2026-12-05', cycle: 'C/S1.md', est: 3, projects: ['Projetos/Web.md'], rank: 'a' } },
    'I/B.md': { text: '# x\n', meta: { lumi: 'issue', key: 'L-2', title: 'B', type: 'task', status: 'todo', cycle: 'C/S2.md', carried: ['C/S1.md'], est: 2, assignee: 'ana', projects: ['Projetos/Web.md'], rank: 'b' } },
  };
  const rows: Row[] = [
    row('I/A.md', { category: 'done', closed_at: '2026-12-05', cycle: 'C/S1.md', est: 3, projects: ['Projetos/Web.md'] }),
    row('I/B.md', { cycle: 'C/S2.md', carried: ['C/S1.md'], est: 2, assignee: 'ana', projects: ['Projetos/Web.md'] }),
  ];
  const ctx = { today: '2026-12-10', me: 'ana', projects: { model: 2, prefix: 'L' } };
  it('cycle.summary', () => {
    const r = runMulti('cycle.summary', { notes }, { project: 'Projetos/Web.md' }, ctx);
    if (!r.ok) throw r.error;
    const want = r.out.result as { cycles: SummaryRow[] };
    const got = localSummary('Projetos/Web.md', rows, want.cycles);
    expect(JSON.parse(JSON.stringify(got))).toEqual(want);
  });
  it('cycle.report', () => {
    const r = runMulti('cycle.report', { notes }, { project: 'Projetos/Web.md', cycle: 'C/S1.md' }, ctx);
    if (!r.ok) throw r.error;
    const s = runMulti('cycle.summary', { notes }, { project: 'Projetos/Web.md' }, ctx);
    if (!s.ok) throw s.error;
    const cs = (s.out.result as { cycles: SummaryRow[] }).cycles;
    expect(JSON.parse(JSON.stringify(localReport(cs[0], rows, cs.map((c) => c.path), ctx.today)))).toEqual(r.out.result);
  });
  it('a reference to a cycle not listed (hidden) counts nowhere', () => {
    expect(pointRows([row('x', { cycle: 'C/Hidden.md', carried: ['C/Hidden.md'] })], new Set(['C/S1.md']))[0]).toMatchObject({ cycle: '', carried: [] });
  });
});
