import { describe, it, expect } from 'vitest';
import {
  applyPlan,
  cellAt,
  cellNumber,
  deleteColumn,
  deleteRow,
  displayWidth,
  duplicateRow,
  escapeCellText,
  findTables,
  formatTable,
  insertColumn,
  insertRow,
  invertEdits,
  moveCell,
  moveColumn,
  moveRow,
  parseTable,
  parseTableEx,
  planCommand,
  setAlign,
  setCell,
  sortRows,
  tableAt,
  tableExOf,
  TABLE_CHORDS,
  type TableModel,
  type TablePlan,
} from './table-ops.ts';
import { editCost } from './text-diff.ts';

function table(text: string, pos = text.indexOf('|')): TableModel {
  const t = tableAt(text, pos);
  if (!t) throw new Error('no table');
  return t;
}

/** Applying the plan then its inverse gives the original text back, and
 *  edits are disjoint and ordered. */
function roundTrip(text: string, plan: TablePlan): string {
  const after = applyPlan(text, plan);
  expect(applyPlan(after, { edits: plan.inverse })).toBe(text);
  const asc = [...plan.edits].sort((a, b) => a.from - b.from);
  for (let i = 1; i < asc.length; i++) expect(asc[i].from).toBeGreaterThanOrEqual(asc[i - 1].to);
  return after;
}

const T1 = ['intro', '', '| a | b |', '|---|:-:|', '| 1 | 2 |', '| x | longer |', '', 'outro'].join('\n');

describe('displayWidth', () => {
  it('counts ASCII, CJK, emoji and combining marks', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('日本')).toBe(4);
    expect(displayWidth('한국어')).toBe(6);
    expect(displayWidth('ｶﾀｶﾅ')).toBe(4); // halfwidth katakana are narrow
    expect(displayWidth('😀')).toBe(2);
    expect(displayWidth('👍🏽')).toBe(2);
    expect(displayWidth('👨‍👩‍👧')).toBe(2);
    expect(displayWidth('❤️')).toBe(2);
    expect(displayWidth('🇧🇷')).toBe(2);
    expect(displayWidth('é')).toBe(1);
    expect(displayWidth('ação')).toBe(4);
  });
});

describe('parse', () => {
  it('parses header, delimiter, body and alignments', () => {
    const t = table(T1);
    expect(t.cols).toBe(2);
    expect(t.aligns).toEqual(['none', 'center']);
    expect(t.header.cells.map((c) => c.text)).toEqual(['a', 'b']);
    expect(t.body.map((r) => r.cells.map((c) => c.text))).toEqual([['1', '2'], ['x', 'longer']]);
    expect(T1.slice(t.from, t.to)).toBe('| a | b |\n|---|:-:|\n| 1 | 2 |\n| x | longer |');
    expect(t.outer).toBe(true);
  });

  it('keeps escaped pipes and pipes inside code spans per GFM', () => {
    const src = '| a | b |\n|---|---|\n| x \\| y | `c\\|d` |';
    const t = table(src);
    expect(t.body[0].cells.map((c) => c.text)).toEqual(['x \\| y', '`c\\|d`']);
    // An unescaped pipe in backticks splits the cell (GFM), and the
    // source still round-trips byte for byte.
    const g = table('| a | b |\n|---|---|\n| `p|q` | z |');
    expect(g.body[0].cells.map((c) => c.text)).toEqual(['`p', 'q`', 'z']);
  });

  it('needs a delimiter row with the header cell count', () => {
    expect(parseTable(['| a | b |', '|---|'], 0)).toBeNull();
    expect(parseTable(['| a | b |', '| x | y |'], 0)).toBeNull();
    expect(parseTable(['a | b', '--|--'], 0)).not.toBeNull();
  });

  it('ends at a blank line or a line without a pipe', () => {
    const t = table('| a |\n|---|\n| 1 |\nplain\n| 2 |');
    expect(t.body.length).toBe(1);
  });

  it('skips fenced code, frontmatter and nested quote/list tables', () => {
    const src = [
      '---', 'title: x', '---',
      '```', '| a |', '|---|', '```',
      '> | q |', '> |---|',
      '- item', '  | l |', '  |---|',
      '',
      '| top |', '|-----|',
    ].join('\n');
    const ts = findTables(src);
    const top = ts.filter((t) => !t.nested);
    expect(top.length).toBe(1);
    expect(top[0].header.cells[0].text).toBe('top');
    expect(ts.some((t) => t.nested)).toBe(true);
  });

  it('maps positions to cells (delimiter row = header row)', () => {
    const t = table(T1);
    const p = (s: string, k = 0) => {
      let i = -1;
      for (let n = 0; n <= k; n++) i = T1.indexOf(s, i + 1);
      return i;
    };
    expect(cellAt(t, p('a'))).toEqual({ row: 0, col: 0 });
    expect(cellAt(t, p('longer'))).toEqual({ row: 2, col: 1 });
    expect(cellAt(t, p(':-:'))).toEqual({ row: 0, col: 1 });
    expect(cellAt(t, p('| 1') )).toEqual({ row: 1, col: 0 });
  });
});

describe('format', () => {
  it('aligns pipes and padding, touching only changed spans', () => {
    const t = table(T1);
    const plan = formatTable(T1, t);
    const out = roundTrip(T1, plan);
    // Padding always trails the text, also in a centred column.
    expect(out).toBe(['intro', '', '| a   | b      |', '| --- | :----: |', '| 1   | 2      |', '| x   | longer |', '', 'outro'].join('\n'));
    // No edit rewrites cell content: only whitespace and dashes move.
    for (const e of plan.edits) expect(T1.slice(e.from, e.to) + e.insert).toMatch(/^[ \-:|]*$/);
  });

  it('is idempotent', () => {
    const once = applyPlan(T1, formatTable(T1, table(T1)));
    expect(formatTable(once, table(once)).edits).toEqual([]);
  });

  it('measures CJK and emoji as wide', () => {
    const src = '| 名前 | x |\n|---|---|\n| 😀 | y |\n| ab | z |';
    const out = applyPlan(src, formatTable(src, table(src)));
    expect(out).toBe('| 名前 | x   |\n| ---- | --- |\n| 😀   | y   |\n| ab   | z   |');
  });

  it('pads ragged rows and keeps extra cells verbatim', () => {
    const src = '| a | b | c |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 |';
    const out = roundTrip(src, formatTable(src, table(src)));
    expect(out).toBe('| a   | b   | c   |\n| --- | --- | --- |\n| 1   |     |     |\n| 1   | 2   | 3   | 4 |');
  });

  it('normalises pipe-less and indented tables to the canonical form', () => {
    const src = 'a | bb\n--|--\nccc | d';
    const out = roundTrip(src, formatTable(src, table(src, 0)));
    expect(out).toBe('| a   | bb  |\n| --- | --- |\n| ccc | d   |');
    const ind = '  | a |\n  |-|\n  | bbbb |';
    const t = parseTable(ind.split('\n'), 0)!;
    expect(applyPlan(ind, formatTable(ind, t))).toBe('| a    |\n| ---- |\n| bbbb |');
  });

  it('preserves escaped pipes and code spans byte for byte', () => {
    const src = '| a | b |\n|-|-|\n| x \\| y | `c\\|d` |';
    const out = roundTrip(src, formatTable(src, table(src)));
    expect(out).toContain('x \\| y');
    expect(out).toContain('`c\\|d`');
    expect(out).toBe('| a      | b      |\n| ------ | ------ |\n| x \\| y | `c\\|d` |');
  });

  it('a change in one cell re-aligns without touching other cells content', () => {
    const base = applyPlan(T1, formatTable(T1, table(T1)));
    const grown = base.replace('| 1   |', '| 12345 |');
    const plan = formatTable(grown, table(grown));
    roundTrip(grown, plan);
    // Edits are whitespace/dash only (the cells' text is not rewritten).
    for (const e of plan.edits) expect(grown.slice(e.from, e.to) + e.insert).toMatch(/^[ \-:]*$/);
    expect(plan.edits.length).toBeGreaterThan(1);
  });
});

describe('Tab / Shift-Tab / Enter', () => {
  const src = '| a | b |\n|---|---|\n| 1 | 2 |';
  it('Tab goes to the next cell and wraps to the next row', () => {
    const t = table(src);
    let p = moveCell(src, t, 0, 0, 'next');
    expect(p.cursor).toMatchObject({ row: 0, col: 1 });
    p = moveCell(src, t, 0, 1, 'next');
    expect(p.cursor).toMatchObject({ row: 1, col: 0 });
    const out = applyPlan(src, p);
    expect(out.slice(p.cursor!.pos - 1, p.cursor!.pos)).toBe('1');
  });

  it('Tab in the last cell appends a row', () => {
    const t = table(src);
    const p = moveCell(src, t, 1, 1, 'next');
    const out = roundTrip(src, p);
    expect(out).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |\n|     |     |');
    expect(p.cursor).toMatchObject({ row: 2, col: 0 });
    expect(out.slice(p.cursor!.pos - 2, p.cursor!.pos + 1)).toBe('|  ');
  });

  it('Shift-Tab goes back and stops at the first cell', () => {
    const t = table(src);
    expect(moveCell(src, t, 1, 0, 'prev').cursor).toMatchObject({ row: 0, col: 1 });
    expect(moveCell(src, t, 0, 0, 'prev').cursor).toMatchObject({ row: 0, col: 0 });
  });

  it('Enter goes down and appends a row on the last one', () => {
    const t = table(src);
    expect(moveCell(src, t, 0, 1, 'down').cursor).toMatchObject({ row: 1, col: 1 });
    const p = moveCell(src, t, 1, 1, 'down');
    expect(p.cursor).toMatchObject({ row: 2, col: 1 });
    expect(applyPlan(src, p).split('\n').length).toBe(4);
  });
});

describe('cell edits', () => {
  it('a typed character is a one-character ranged edit', () => {
    const t = table(T1);
    const p = setCell(T1, t, 2, 1, 'longer!!');
    expect(p.edits).toEqual([{ from: T1.indexOf('longer') + 6, to: T1.indexOf('longer') + 6, insert: '!!' }]);
    roundTrip(T1, p);
  });

  it('fills an empty cell, keeping padding', () => {
    const src = '| a | b |\n|---|---|\n|| x |';
    const out = roundTrip(src, setCell(src, table(src), 1, 0, 'new'));
    expect(out).toBe('| a | b |\n|---|---|\n| new | x |');
    const src2 = '| a | b |\n|---|---|\n|   | x |';
    expect(applyPlan(src2, setCell(src2, table(src2), 1, 0, 'n'))).toBe('| a | b |\n|---|---|\n| n  | x |');
  });

  it('appends missing cells of a ragged row', () => {
    const src = '| a | b | c |\n|---|---|---|\n| 1 |';
    const out = roundTrip(src, setCell(src, table(src), 1, 2, 'z'));
    expect(out).toBe('| a | b | c |\n|---|---|---|\n| 1 |  | z |');
    expect(table(out).body[0].cells.map((c) => c.text)).toEqual(['1', '', 'z']);
  });

  it('escapes typed pipes and drops newlines', () => {
    expect(escapeCellText('a|b')).toBe('a\\|b');
    expect(escapeCellText('a\\|b')).toBe('a\\|b');
    expect(escapeCellText('x\ny')).toBe('x y');
    expect(escapeCellText('`c|d`')).toBe('`c\\|d`');
  });
});

describe('rows', () => {
  const src = '| h |\n|---|\n| 1 |\n| 2 |\n| 3 |';
  it('insert above/below, and the table comes out canonical', () => {
    const t = table(src);
    const p = insertRow(src, t, 2, 'below');
    expect(roundTrip(src, p)).toBe('| h   |\n| --- |\n| 1   |\n| 2   |\n|     |\n| 3   |');
    expect(p.cursor?.row).toBe(3);
    expect(applyPlan(src, insertRow(src, t, 1, 'above'))).toBe('| h   |\n| --- |\n|     |\n| 1   |\n| 2   |\n| 3   |');
    expect(applyPlan(src, insertRow(src, t, 0, 'above'))).toBe('| h   |\n| --- |\n|     |\n| 1   |\n| 2   |\n| 3   |');
    expect(applyPlan(src, insertRow(src, t, 3, 'below'))).toBe('| h   |\n| --- |\n| 1   |\n| 2   |\n| 3   |\n|     |');
  });

  it('on a canonical table, a row op touches only the rows involved', () => {
    const canon = applyPlan(src, formatTable(src, table(src)));
    const t = table(canon);
    const ins = insertRow(canon, t, 2, 'below');
    expect(ins.edits.length).toBe(1);
    const mv = moveRow(canon, t, 1, 'down')!;
    expect(editCost(mv.edits)).toBeLessThanOrEqual(2 * '| 1   |\n'.length);
  });

  it('delete, duplicate and move', () => {
    const t = table(src);
    expect(roundTrip(src, deleteRow(src, t, 2)!)).toBe('| h   |\n| --- |\n| 1   |\n| 3   |');
    expect(roundTrip(src, deleteRow(src, t, 3)!)).toBe('| h   |\n| --- |\n| 1   |\n| 2   |');
    expect(deleteRow(src, t, 0)).toBeNull();
    expect(roundTrip(src, duplicateRow(src, t, 1)!)).toBe('| h   |\n| --- |\n| 1   |\n| 1   |\n| 2   |\n| 3   |');
    const mv = moveRow(src, t, 1, 'down')!;
    expect(roundTrip(src, mv)).toBe('| h   |\n| --- |\n| 2   |\n| 1   |\n| 3   |');
    expect(mv.cursor?.row).toBe(2);
    expect(moveRow(src, t, 1, 'up')).toBeNull();
    expect(moveRow(src, t, 3, 'down')).toBeNull();
  });

  it('delete the last body row of a table ending the document', () => {
    const s = '| h |\n|---|\n| 1 |';
    expect(roundTrip(s, deleteRow(s, table(s), 1)!)).toBe('| h   |\n| --- |');
  });
});

describe('columns', () => {
  const src = '| a | b |\n|:--|--:|\n| 1 | 2 |';
  it('insert left/right, with alignment none', () => {
    const t = table(src);
    expect(roundTrip(src, insertColumn(src, t, 0, 'right'))).toBe('| a   |     | b   |\n| :-- | --- | --: |\n| 1   |     | 2   |');
    expect(applyPlan(src, insertColumn(src, t, 0, 'left'))).toBe('|     | a   | b   |\n| --- | :-- | --: |\n|     | 1   | 2   |');
  });

  it('delete and move keep alignments with their column', () => {
    const t = table(src);
    expect(roundTrip(src, deleteColumn(src, t, 0)!)).toBe('| b   |\n| --: |\n| 2   |');
    expect(deleteColumn('| a |\n|---|', table('| a |\n|---|'), 0)).toBeNull();
    const mv = moveColumn(src, t, 0, 'right')!;
    expect(roundTrip(src, mv)).toBe('| b   | a   |\n| --: | :-- |\n| 2   | 1   |');
    expect(mv.cursor?.col).toBe(1);
    expect(moveColumn(src, t, 1, 'right')).toBeNull();
  });
});

describe('alignment', () => {
  it('rewrites only the delimiter cell', () => {
    const src = '| a | b |\n|---|-----|\n| 1 | 2 |';
    const t = table(src);
    const p = setAlign(src, t, 1, 'center')!;
    expect(roundTrip(src, p)).toBe('| a | b |\n|---|:---:|\n| 1 | 2 |');
    for (const e of p.edits) {
      expect(e.from).toBeGreaterThanOrEqual(t.delim.from);
      expect(e.to).toBeLessThanOrEqual(t.delim.to);
    }
    expect(applyPlan(src, setAlign(src, t, 0, 'right')!)).toBe('| a | b |\n|--:|-----|\n| 1 | 2 |');
    expect(applyPlan(src, setAlign(src, t, 0, 'left')!)).toBe('| a | b |\n|:--|-----|\n| 1 | 2 |');
    expect(setAlign(src, t, 0, 'none')!.edits).toEqual([]);
  });
});

describe('sort', () => {
  it('numeric-aware, pt-BR collation, empty last, stable', () => {
    const src = ['| n | nome |', '|---|---|', '| 10 | Érica |', '| 2 | ana |', '|  | Zeca |', '| 1.234,5 | Bruno |', '| 2 | álvaro |'].join('\n');
    const t = table(src);
    const byNum = applyPlan(src, sortRows(src, t, 0, 'asc')!).split('\n').slice(2).map((l) => l.split('|')[1].trim());
    expect(byNum).toEqual(['2', '2', '10', '1.234,5', '']);
    const desc = applyPlan(src, sortRows(src, t, 0, 'desc')!).split('\n').slice(2).map((l) => l.split('|')[1].trim());
    expect(desc).toEqual(['1.234,5', '10', '2', '2', '']);
    const byName = applyPlan(src, sortRows(src, t, 1, 'asc')!).split('\n').slice(2).map((l) => l.split('|')[2].trim());
    expect(byName).toEqual(['álvaro', 'ana', 'Bruno', 'Érica', 'Zeca']);
    roundTrip(src, sortRows(src, t, 1, 'desc')!);
  });

  it('keeps the header in place and comes out canonical', () => {
    const src = '| k |\n|---|\n|b|\n|  a   |';
    const out = applyPlan(src, sortRows(src, table(src), 0, 'asc')!);
    expect(out).toBe('| k   |\n| --- |\n| a   |\n| b   |');
    expect(sortRows('| k |\n|---|\n| a |', table('| k |\n|---|\n| a |'), 0, 'asc')).toBeNull();
  });

  it('parses numbers like the Mac (pt-BR first)', () => {
    expect(cellNumber('1.234,5')).toBe(1234.5);
    expect(cellNumber('1,234.5')).toBe(1234.5);
    expect(cellNumber('1.500')).toBe(1500);
    expect(cellNumber('1,234')).toBe(1234);
    expect(cellNumber('12,5')).toBe(12.5);
    expect(cellNumber('3.14')).toBe(3.14);
    expect(cellNumber('1.234.567')).toBe(1234567);
    expect(cellNumber(' -3 ')).toBe(-3);
    expect(cellNumber('R$ 10,00')).toBeNull();
    expect(cellNumber('50%')).toBeNull();
    expect(cellNumber('**7**')).toBeNull();
    expect(cellNumber('v1.2')).toBeNull();
    expect(cellNumber('')).toBeNull();
  });
});

describe('commands', () => {
  it('chords, ex form and menu agree', () => {
    for (const cmd of Object.values(TABLE_CHORDS)) expect(parseTableEx(tableExOf(cmd))).toEqual(cmd);
    expect(parseTableEx('table.nope')).toBeNull();
  });

  it('every command round-trips through its inverse on a messy table', () => {
    const src = 'x\n|a|b \\| c| `d` |\n|:-|-:|---|\n|1|日本|😀|\n||x|\n| 3 | 2 | 1 | extra |\ny';
    const t = table(src, src.indexOf('|'));
    for (let row = 0; row <= t.body.length; row++) {
      for (let col = 0; col < t.cols; col++) {
        for (const cmd of Object.values(TABLE_CHORDS)) {
          const p = planCommand(src, t, row, col, cmd);
          if (!p) continue;
          const out = roundTrip(src, p);
          // The text around the table is never touched.
          expect(out.startsWith('x\n')).toBe(true);
          expect(out.endsWith('\ny')).toBe(true);
          // The result is still a table with the same text cells.
          const nt = tableAt(out, 3);
          expect(nt).not.toBeNull();
          if (p.cursor) expect(p.cursor.pos).toBeGreaterThanOrEqual(nt!.from);
        }
        for (const dir of ['next', 'prev', 'down'] as const) roundTrip(src, moveCell(src, t, row, col, dir));
      }
    }
  });
});

describe('property: random tables', () => {
  // Deterministic PRNG (mulberry32).
  function rng(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }
  const WORDS = ['a', 'bb', 'ação', '日本語', '😀', 'x \\| y', '`c\\|d`', '**b**', '', '12', '3,5', 'Zé'];
  function randomTable(r: () => number): string {
    const cols = 1 + Math.floor(r() * 4);
    const rows = Math.floor(r() * 5);
    const pick = () => WORDS[Math.floor(r() * WORDS.length)];
    const sp = () => ' '.repeat(Math.floor(r() * 3));
    const row = (n: number) => '|' + Array.from({ length: n }, () => sp() + pick() + sp()).join('|') + '|';
    const delim = '|' + Array.from({ length: cols }, () => [':--', '--:', ':-:', '---', '-'][Math.floor(r() * 5)]).join('|') + '|';
    const header = '|' + Array.from({ length: cols }, (_, i) => ' h' + i + ' ').join('|') + '|';
    const body = Array.from({ length: rows }, () => row(Math.max(1, cols + Math.floor(r() * 3) - 1)));
    return ['before', '', header, delim, ...body, '', 'after'].join('\n');
  }

  it('format is idempotent, keeps cell text and inverts exactly', () => {
    const r = rng(42);
    for (let k = 0; k < 300; k++) {
      const src = randomTable(r);
      const t = table(src, src.indexOf('|'));
      const p = formatTable(src, t);
      const out = roundTrip(src, p);
      const nt = table(out, out.indexOf('|'));
      expect(formatTable(out, nt).edits).toEqual([]);
      // Cell texts survive (short rows padded with empty cells).
      t.body.forEach((row, i) => {
        row.cells.forEach((c, j) => expect(nt.body[i].cells[j].text).toBe(c.text));
      });
      expect(nt.header.cells.map((c) => c.text)).toEqual(t.header.cells.map((c) => c.text));
      expect(nt.aligns).toEqual(t.aligns);
    }
  });

  it('random command sequences stay valid tables and invert step by step', () => {
    const r = rng(7);
    const cmds = Object.values(TABLE_CHORDS);
    for (let k = 0; k < 120; k++) {
      let src = randomTable(r);
      for (let s = 0; s < 6; s++) {
        const t = table(src, src.indexOf('|'));
        const row = Math.floor(r() * (t.body.length + 1));
        const col = Math.floor(r() * t.cols);
        const p = planCommand(src, t, row, col, cmds[Math.floor(r() * cmds.length)]);
        if (!p) continue;
        expect(invertEdits(src, p.edits)).toEqual(p.inverse);
        src = roundTrip(src, p);
        expect(src.startsWith('before\n\n')).toBe(true);
        expect(src.endsWith('\n\nafter')).toBe(true);
        expect(tableAt(src, src.indexOf('|'))).not.toBeNull();
      }
    }
  });
});
