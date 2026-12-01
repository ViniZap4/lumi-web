import { describe, it, expect } from 'vitest';
import { locateTable, planOnText } from './table-reader.ts';
import { setCell, applyPlan } from './table-ops.ts';

const BODY = '# T\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\ntext\n\n| a | b |\n|---|---|\n| 1 | 2 |\n';

describe('table-reader', () => {
  it('finds the table rendered at a line, and re-finds it after edits elsewhere', () => {
    expect(locateTable(BODY, 2)?.from).toBe(BODY.indexOf('| a'));
    expect(locateTable(BODY, 8)?.from).toBe(BODY.lastIndexOf('| a'));
    expect(locateTable(BODY, 4)).toBeNull();
    // A collaborator added two lines above: the source hint still finds it.
    const moved = 'new\nlines\n' + BODY.replace('text', 'texto');
    const hint = '| a | b |\n|---|---|\n| 1 | 2 |';
    expect(locateTable(moved, 8, hint)?.from).toBe(moved.lastIndexOf('| a'));
  });

  it('plans on the text it is given (optimistic body and CRDT text)', () => {
    const req = { line: 8, hint: '', plan: (t: string, m: Parameters<typeof setCell>[1]) => setCell(t, m, 1, 0, 'x'), edits: [] };
    const edits = planOnText(BODY, req)!;
    const out = applyPlan(BODY, { edits });
    expect(out.slice(out.lastIndexOf('|---|---|'))).toBe('|---|---|\n| x | 2 |\n');
    expect(out.indexOf('| 1 | 2 |')).toBe(BODY.indexOf('| 1 | 2 |'));
    expect(planOnText('no tables', req)).toBeNull();
  });

  it('never edits a table inside a quote or list', () => {
    const src = '> | a |\n> |---|\n\n- x\n  | a |\n  |---|\n';
    expect(locateTable(src, 0)).toBeNull();
    expect(locateTable(src, 4)).toBeNull();
  });
});
