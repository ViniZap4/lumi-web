import { describe, expect, it } from 'vitest';
import { newIssueRegistry } from '../ops/projects2-parse.ts';
import { filterRows, type MatchCtx } from './filter.ts';
import { boardColumns, groupRows, placeRank, treeLines } from './rows.ts';
import type { Row } from './types.ts';

const reg = (newIssueRegistry(null, null) as { reg: import('../ops/projects2-parse.ts').IssueRegistry }).reg;
const row = (o: Partial<Row> & { key: string }): Row => ({ path: `Issues/${o.key}.md`, title: o.key, type: 'task', status: 'todo', category: 'todo', rank: 'M', projects: ['Projetos/Web.md'], ...o });
const rows = [
  row({ key: 'L-1', type: 'epic', rank: 'F' }),
  row({ key: 'L-2', type: 'feature', parent: 'Issues/L-1.md', rank: 'G', status: 'doing', category: 'active' }),
  row({ key: 'L-3', parent: 'Issues/L-2.md', rank: 'H', status: 'done', category: 'done', est: 3 }),
  row({ key: 'L-4', parent: 'Issues/L-2.md', rank: 'I', est: 1 }),
  row({ key: 'L-5', type: 'bug', rank: 'J', assignee: 'ana', status: 'canceled', category: 'canceled' }),
];
const ctx = (): MatchCtx => ({ me: 'ana', today: '2026-12-06', reg, byPath: new Map(rows.map((r) => [r.path, r])), projects: new Map(), cycles: new Map(), releases: new Map(), current: '', next: '' });

describe('filter', () => {
  it('defaults to open and takes status terms, negation and text', () => {
    expect(filterRows(ctx(), rows, '').map((r) => r.key)).toEqual(['L-1', 'L-2', 'L-4']);
    expect(filterRows(ctx(), rows, 'status:all').length).toBe(5);
    expect(filterRows(ctx(), rows, 'type:!epic,bug status:all').map((r) => r.key)).toEqual(['L-2', 'L-3', 'L-4']);
    expect(filterRows(ctx(), rows, 'assignee:me status:all').map((r) => r.key)).toEqual(['L-5']);
    expect(filterRows(ctx(), rows, 'parent:L-2 status:all').map((r) => r.key)).toEqual(['L-3', 'L-4']);
  });
  it('filters 5 000 rows well inside the 50 ms budget', () => {
    const big = Array.from({ length: 5000 }, (_, i) => row({ key: `X-${i}`, title: `issue ${i}`, rank: 'M' }));
    const c = { ...ctx(), byPath: new Map(big.map((r) => [r.path, r])) };
    const t0 = performance.now();
    filterRows(c, big, 'type:task status:open issue 49');
    expect(performance.now() - t0).toBeLessThan(50);
  });
});

describe('views', () => {
  it('groups by status in registry order and drops empty groups', () => {
    const g = groupRows(rows, 'status', reg, new Map(), { none: '-', other: 'o', noProject: 'n', noCycle: 'c' });
    expect(g.map((x) => x.id)).toEqual(['todo', 'doing', 'done', 'canceled']);
  });
  it('board: no canceled column, backlog collapsed', () => {
    const cols = boardColumns(rows, reg, 'Outros');
    expect(cols.map((c) => c.id)).toEqual(['backlog', 'todo', 'doing', 'review', 'done']);
    expect(cols[0].collapsed).toBe(true);
  });
  it('tree: depth, ghosts and leaf rollup', () => {
    const hit = new Set(['Issues/L-3.md']);
    const lines = treeLines(rows, hit, new Set());
    expect(lines.map((l) => [l.row.key, l.depth, l.ghost])).toEqual([['L-1', 0, true], ['L-2', 1, true], ['L-3', 2, false]]);
    const all = treeLines(rows, new Set(rows.map((r) => r.path)), new Set());
    expect(all[1].rollup).toMatchObject({ leaves: 2, done: 1, est: 4, doneEst: 3, percent: 75 });
    expect(treeLines(rows, new Set(rows.map((r) => r.path)), new Set(['Issues/L-2.md'])).map((l) => l.row.key)).toEqual(['L-1', 'L-2', 'L-5']);
  });
  it('placeRank lands between the neighbours', () => {
    const r = placeRank(rows, rows[3], { before: 'Issues/L-3.md' })!;
    expect(r > 'G' && r < 'H').toBe(true);
  });
});
