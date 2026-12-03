import { describe, expect, it } from 'vitest';
import { cellOf, DEFAULT_COLUMNS, isTableView, rowOf, sortRows, tableDef, tableSources } from './table-view-model.ts';

describe('table view', () => {
  it('detects the view', () => {
    expect(isTableView({ 'lumi-view': 'table' })).toBe(true);
    expect(isTableView({ 'lumi-view': ' Table ' })).toBe(true);
    expect(isTableView({ 'lumi-view': 'board' })).toBe(false);
    expect(isTableView(null)).toBe(false);
  });
  it('reads columns (list or comma string), validated and deduped', () => {
    expect(tableDef({ columns: ['title', 'status', 'title', 'bad key!'] }, 'a/T.md')).toEqual({ folder: 'a', columns: ['title', 'status'] });
    expect(tableDef({ columns: 'est, due' }, 'T.md').columns).toEqual(['est', 'due']);
    expect(tableDef({}, 'a/b/T.md')).toEqual({ folder: 'a/b', columns: DEFAULT_COLUMNS });
  });
  it('folder: the note folder unless a hand-written folder (no ..)', () => {
    expect(tableDef({ folder: '/x/y/' }, 'a/T.md').folder).toBe('x/y');
    expect(tableDef({ folder: '../etc' }, 'a/T.md').folder).toBe('a');
  });
  it('lists markdown notes under the folder, excluding itself', () => {
    const paths = ['a/T.md', 'a/n2.md', 'a/n10.md', 'a/sub/x.md', 'a/c.canvas', 'b/y.md', 'ab/z.md'];
    expect(tableSources(paths, { folder: 'a', columns: [] }, 'a/T.md')).toEqual(['a/n2.md', 'a/n10.md', 'a/sub/x.md']);
    expect(tableSources(paths, { folder: '', columns: [] }, 'a/T.md')).toHaveLength(5);
  });
  it('formats cells', () => {
    expect(cellOf(['a', 'b'])).toBe('a, b');
    expect(cellOf('[Beta](../m/Beta.md)')).toBe('Beta');
    expect(cellOf('[[epicos/Auth|Autenticação]]')).toBe('Autenticação');
    expect(cellOf('[[epicos/Auth]]')).toBe('Auth');
    expect(cellOf(3)).toBe('3');
    expect(cellOf(null)).toBe('');
  });
  it('builds rows with virtual columns and sorts them', () => {
    const r1 = rowOf('1', 'a/APP-2 X.md', { est: 3 }, ['title', 'est', 'name', 'updated_at'], { updated_at: '2026-12-01T10:00:00Z' });
    expect(r1.cells).toEqual({ title: 'APP-2 X', est: '3', name: 'APP-2 X', updated_at: '2026-12-01' });
    const r2 = rowOf('2', 'a/b.md', { est: 10, title: 'B' }, ['title', 'est']);
    const r3 = rowOf('3', 'a/c.md', {}, ['title', 'est']);
    expect(sortRows([r1, r2, r3], 'est', 1).map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(sortRows([r1, r2, r3], 'est', -1).map((r) => r.id)).toEqual(['2', '1', '3']);
  });
});
