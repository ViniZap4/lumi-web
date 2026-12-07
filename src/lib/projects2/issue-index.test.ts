import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newIssueRegistry, type IssueRegistry } from '../ops/projects2-parse.ts';
import type { Row } from './types.ts';

const api = vi.hoisted(() => ({ readSince: vi.fn(), readAllRows: vi.fn() }));
vi.mock('./p2api.ts', () => ({
  readSince: api.readSince,
  readAllRows: api.readAllRows,
  P2Error: class extends Error {
    constructor(readonly code: string, m: string) {
      super(m);
    }
  },
}));
vi.mock('../offline.svelte.ts', () => ({ offline: { scopeForVault: () => null } }));

import { normalizeRow, resetIssueIndex, syncIssueIndex } from './issue-index.ts';

const reg = (newIssueRegistry(null, null) as { reg: IssueRegistry }).reg;
const row = (id: string, key: string, extra: Partial<Row> = {}): Row => ({ id, path: `Issues/${key}.md`, key, title: key, type: 'task', status: 'todo', category: 'todo', rank: 'K', projects: ['Projetos/Web.md'], ...extra });
const err = (code: string) => Object.assign(new Error(code), { code });

describe('issue index sync (SPEC-PROJECTS-V2 §3.5)', () => {
  beforeEach(() => {
    resetIssueIndex();
    api.readSince.mockReset();
    api.readAllRows.mockReset();
  });

  it('builds from since 0, then only brings the delta and forgets removed ids', async () => {
    api.readSince.mockResolvedValueOnce({ rows: [row('1', 'A-1'), row('2', 'A-2')], removed: [], head: 5 });
    expect((await syncIssueIndex('v', reg, [])).map((r) => r.key).sort()).toEqual(['A-1', 'A-2']);
    api.readSince.mockResolvedValueOnce({ rows: [row('3', 'A-3')], removed: ['1'], head: 9 });
    const out = await syncIssueIndex('v', reg, []);
    expect(api.readSince).toHaveBeenLastCalledWith('v', 5, undefined);
    expect(out.map((r) => r.key).sort()).toEqual(['A-2', 'A-3']);
  });

  it('pages while more, and drops rows that stopped being issues', async () => {
    api.readSince
      .mockResolvedValueOnce({ rows: [row('1', 'A-1')], removed: [], head: 3, more: true })
      .mockResolvedValueOnce({ rows: [{ ...row('1', 'A-1'), kind: 'project' }, row('2', 'A-2')], removed: [], head: 4 });
    expect((await syncIssueIndex('v', reg, [])).map((r) => r.key)).toEqual(['A-2']);
  });

  it('falls back to the full list when the server has no since', async () => {
    api.readSince.mockRejectedValue(err('invalid_args'));
    api.readAllRows.mockResolvedValue([row('1', 'A-1')]);
    expect(await syncIssueIndex('v', reg, [])).toHaveLength(1);
    await syncIssueIndex('v', reg, []);
    expect(api.readSince).toHaveBeenCalledTimes(1);
    expect(api.readAllRows).toHaveBeenCalledTimes(2);
  });

  it('rebuilds on resync_required', async () => {
    api.readSince.mockResolvedValueOnce({ rows: [row('1', 'A-1')], removed: [], head: 5 });
    await syncIssueIndex('v', reg, []);
    api.readSince.mockRejectedValueOnce(err('resync_required')).mockResolvedValueOnce({ rows: [row('9', 'B-1')], removed: [], head: 20 });
    expect((await syncIssueIndex('v', reg, [])).map((r) => r.key)).toEqual(['B-1']);
  });

  it('derives the category and resolves wikilink references of a raw row', () => {
    const names = new Map([['web', 'Projetos/Web.md']]);
    const n = normalizeRow({ ...row('1', 'A-1'), category: '', status: 'done', projects: ['[[Web]]'], parent: '[[Projetos/Web]]' }, reg, names);
    expect(n.category).toBe('done');
    expect(n.projects).toEqual(['Projetos/Web.md']);
    expect(n.parent).toBe('Projetos/Web.md');
  });
});
