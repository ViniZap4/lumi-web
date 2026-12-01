// The shared table-editor vectors (spec/vectors/tables, SPEC-LFM §3.15):
// the web and the Mac must write the same text for every operation, or
// they would keep re-formatting each other's tables.
import { describe, expect, it } from 'vitest';
import { applyPlan, cellNumber, displayWidth, formatTable, moveCell, parseTable, planCommand, setAlign, tableAt, type TableCommand } from './table-ops.ts';

interface Case {
  id: string;
  input: string;
  op: string;
  args?: { row?: number; col?: number; where?: string; dir?: string; align?: string; order?: string };
  expect: string;
  cursor?: { row: number; col: number };
}
interface Vectors {
  cases: Case[];
  numbers: Array<{ input: string; expect: number | null }>;
  widths: Array<{ input: string; expect: number }>;
}

const fromSubmodule = import.meta.glob('/spec/vectors/tables/tables.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../spec/vectors/tables/tables.cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const vectors = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Vectors | undefined;

describe.skipIf(!vectors)('spec/vectors/tables', () => {
  const v = vectors as Vectors;
  for (const c of v?.cases ?? []) {
    it(c.id, () => {
      const t = tableAt(c.input, Math.max(0, c.input.indexOf('|'))) ?? parseTable(c.input.split('\n'), 0)!;
      const a = c.args ?? {};
      let p;
      if (c.op === 'table.format') p = formatTable(c.input, t);
      else if (c.op === 'table.align') p = setAlign(c.input, t, a.col!, a.align as never);
      else if (c.op === 'table.nav') p = moveCell(c.input, t, a.row!, a.col!, a.dir as never);
      else {
        const cmd = { id: c.op, ...(a.where ? { where: a.where } : {}), ...(a.dir ? { dir: a.dir } : {}), ...(a.order ? { order: a.order } : {}) } as TableCommand;
        p = planCommand(c.input, t, a.row ?? 0, a.col ?? 0, cmd);
      }
      expect(p ? applyPlan(c.input, p) : c.input).toBe(c.expect);
      if (c.cursor) expect({ row: p!.cursor!.row, col: p!.cursor!.col }).toEqual(c.cursor);
    });
  }
  it('numbers', () => {
    for (const n of v.numbers) expect(cellNumber(n.input), n.input).toBe(n.expect);
  });
  it('display widths', () => {
    for (const w of v.widths) expect(displayWidth(w.input), w.input).toBe(w.expect);
  });
});
