import { describe, expect, it } from 'vitest';
import { cellText, editValue, facets, filterIssues, groupIssues, nextSort, patchIssue, sortIssues } from './issues-table.ts';
import type { Issue } from './api.ts';

const P = 'p/notas/';
const L: Issue[] = [
  { path: P + 'APP-10 Z.md', key: 'APP-10', title: 'Zeta', status: 'A fazer', done: false, est: 2, assignee: 'bia', board: 'p/backlog.md', lane: 'A fazer', labels: ['ui'] },
  { path: P + 'APP-2 B.md', key: 'APP-2', title: 'beta', status: 'Feito', done: true, est: 3, assignee: 'ana', sprint: 'p/sprints/S1.md', epic: 'p/epicos/Auth.md' },
  { path: P + 'APP-3 C.md', key: 'APP-3', title: 'Ceta', status: 'Fazendo', done: false, est: 5, sprint: 'p/sprints/S2.md', epic: 'p/epicos/Auth.md', due: '2026-12-04', labels: ['ui', 'sync'] },
];

describe('issues table', () => {
  it('sorts keys naturally and both ways', () => {
    expect(sortIssues(L, 'key', 1).map((i) => i.key)).toEqual(['APP-2', 'APP-3', 'APP-10']);
    expect(sortIssues(L, 'key', -1).map((i) => i.key)).toEqual(['APP-10', 'APP-3', 'APP-2']);
    expect(sortIssues(L, 'title', 1).map((i) => i.title)).toEqual(['beta', 'Ceta', 'Zeta']);
    expect(sortIssues(L, 'est', -1).map((i) => i.est)).toEqual([5, 3, 2]);
  });
  it('keeps empty cells last in both directions', () => {
    expect(sortIssues(L, 'due', 1)[0].key).toBe('APP-3');
    expect(sortIssues(L, 'due', -1)[0].key).toBe('APP-3');
    expect(sortIssues(L, 'assignee', -1).map((i) => i.key)).toEqual(['APP-10', 'APP-2', 'APP-3']);
  });
  it('cycles the sort column', () => {
    expect(nextSort('key')).toBe('title');
    expect(nextSort('due')).toBe('key');
  });
  it('filters by state, facets and text', () => {
    expect(filterIssues(L, { state: 'open' }).map((i) => i.key)).toEqual(['APP-10', 'APP-3']);
    expect(filterIssues(L, { state: 'closed' }).map((i) => i.key)).toEqual(['APP-2']);
    expect(filterIssues(L, { state: 'all', epic: 'p/epicos/Auth.md' }).length).toBe(2);
    expect(filterIssues(L, { state: 'all', label: 'sync' }).map((i) => i.key)).toEqual(['APP-3']);
    expect(filterIssues(L, { state: 'all', assignee: 'bia' }).map((i) => i.key)).toEqual(['APP-10']);
    expect(filterIssues(L, { state: 'all', text: 'CET' }).map((i) => i.key)).toEqual(['APP-3']);
  });
  it('groups in order, the empty group last, with sums', () => {
    const g = groupIssues(L, 'epic');
    expect(g.map((x) => x.label)).toEqual(['Auth', 'Sem épico']);
    expect(g[0].est).toBe(8);
    expect(g[0].done).toBe(1);
    expect(groupIssues(L, 'sprint').map((x) => x.label)).toEqual(['Backlog', 'S1', 'S2']);
    expect(groupIssues(L, 'assignee').map((x) => x.label)).toEqual(['@bia', '@ana', 'Sem responsável']);
    expect(groupIssues(L, 'none')).toHaveLength(1);
  });
  it('renders cells', () => {
    expect(cellText(L[0], 'sprint')).toBe('Backlog');
    expect(cellText(L[1], 'sprint')).toBe('S1');
    expect(cellText(L[1], 'epic')).toBe('Auth');
    expect(cellText(L[0], 'assignee')).toBe('@bia');
  });
  it('facets', () => {
    expect(facets(L)).toEqual({ assignees: ['ana', 'bia'], labels: ['sync', 'ui'], statuses: ['A fazer', 'Fazendo', 'Feito'] });
  });
  it('parses edit values for issue.set', () => {
    expect(editValue('est', '2,5')).toEqual({ ok: true, value: 2.5 });
    expect(editValue('est', 'muito').ok).toBe(false);
    expect(editValue('est', '')).toEqual({ ok: true, value: null });
    expect(editValue('due', '2026-12-31')).toEqual({ ok: true, value: '2026-12-31' });
    expect(editValue('due', '31/12').ok).toBe(false);
    expect(editValue('labels', 'ui, #a11y,')).toEqual({ ok: true, value: ['ui', 'a11y'] });
    expect(editValue('assignee', '@bia')).toEqual({ ok: true, value: 'bia' });
    expect(editValue('title', '  T ')).toEqual({ ok: true, value: 'T' });
  });
  it('patches optimistically', () => {
    expect(patchIssue(L[0], 'status', 'Fazendo')).toMatchObject({ status: 'Fazendo', lane: 'Fazendo' });
    expect(patchIssue(L[1], 'sprint', null).sprint).toBeUndefined();
    expect(patchIssue(L[2], 'due', null).due).toBeUndefined();
  });
});
