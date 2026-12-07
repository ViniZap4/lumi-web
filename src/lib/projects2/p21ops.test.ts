import { describe, expect, it } from 'vitest';
import { buildRules, folderPatternOk, rulesOf } from './p21ops.ts';

describe('project rules form (SPEC-PROJECTS-V2 §3.6)', () => {
  it('builds the rules object without empty fields; nothing left is null', () => {
    const empty = { folder: '', template: '', type: '', status: '', priority: '', labels: [], parent: '' };
    expect(buildRules(empty)).toBeNull();
    expect(buildRules({ ...empty, folder: '/Issues/{{project}}/YYYY/MM/', labels: ['web'], priority: 'p2' })).toEqual({
      folder: 'Issues/{{project}}/YYYY/MM',
      defaults: { priority: 'p2', labels: ['web'] },
    });
  });
  it('reads only the known shape from a frontmatter', () => {
    expect(rulesOf({ rules: { folder: 'A', template: 'T', defaults: { type: 'task' }, junk: 1 } })).toEqual({ folder: 'A', template: 'T', defaults: { type: 'task' } });
    expect(rulesOf({ rules: 'x' })).toEqual({});
    expect(rulesOf(null)).toEqual({});
  });
  it('checks a folder pattern like the server does', () => {
    expect(folderPatternOk('Issues/{{project}}/YYYY/MM')).toBe(true);
    expect(folderPatternOk('')).toBe(true);
    expect(folderPatternOk('../x')).toBe(false);
    expect(folderPatternOk('a/.hidden')).toBe(false);
    expect(folderPatternOk('a//b')).toBe(false);
  });
});
