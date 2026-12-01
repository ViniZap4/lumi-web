// GFM table planner (owner decision 2026-12-01: the table editor).
//
// Pure and DOM-free: parse a GFM table into a model, and plan every
// table gesture (format, Tab/Enter moves, cell edits, row/column
// operations, alignment, sort) as minimal ranged edits plus their
// inverse — the `plan(text, args) → {edits, inverse}` shape of
// lumi-ops/1 (docs/SPEC-OPS.md). Edits never replace the whole table:
// unchanged lines are never touched, and inside a changed line only
// the cells (or the padding around a cell) that differ are rewritten,
// so a collaborator typing in another cell is never displaced
// (CRDT-CLIENT-PROTOCOL §3.2).
//
// GFM rules followed (spec 0.29-gfm §4.10, same as lezer and marked):
// - a cell boundary is an unescaped `|`; `\|` stays inside the cell,
//   also inside code spans (GFM splits `a|b` in backticks; we keep
//   whatever the source says, byte for byte, and only move padding);
// - the delimiter row has exactly as many cells as the header;
// - body rows end at a blank line or a line without a pipe; short rows
//   are padded with empty cells, extra cells are kept verbatim after
//   the table's columns (GFM drops them when rendering).
//
// Offsets are UTF-16 code units (Y.Text / CodeMirror). Widths for
// alignment are display widths: East Asian wide/fullwidth and emoji
// count 2 columns, combining marks 0.

import { diffRange, type TextEdit } from './text-diff.ts';

export type { TextEdit } from './text-diff.ts';
export type Align = 'none' | 'left' | 'center' | 'right';

export interface TableCell {
  /** Absolute offsets of the trimmed content. Empty: from === to, at
   *  the spot where typed text goes (after one padding space). */
  from: number;
  to: number;
  text: string;
}

export interface TableRow {
  /** Absolute line range, without the newline. */
  from: number;
  to: number;
  text: string;
  cells: TableCell[];
  /** Absolute offsets of the unescaped pipes. */
  pipes: number[];
}

export interface TableModel {
  from: number;
  to: number;
  /** Leading spaces of the header line (kept on every line). */
  indent: string;
  /** The header starts with a pipe (`| a | b |` style). */
  outer: boolean;
  header: TableRow;
  delim: TableRow;
  body: TableRow[];
  aligns: Align[];
  cols: number;
  /** Inside a list item or blockquote: never edited structurally. */
  nested?: boolean;
}

export interface TablePlan {
  edits: TextEdit[];
  inverse: TextEdit[];
  /** The table's text after the edits. */
  text: string;
  /** Where the caret goes: logical row (0 = header, 1… = body) and
   *  column, plus its absolute offset after the edits. */
  cursor?: { row: number; col: number; pos: number };
}

// ---------------------------------------------------------------------------
// Display width

const WIDE_RANGES: ReadonlyArray<[number, number]> = [
  [0x1100, 0x115f], [0x231a, 0x231b], [0x2329, 0x232a], [0x23e9, 0x23ec], [0x23f0, 0x23f0], [0x23f3, 0x23f3],
  [0x25fd, 0x25fe], [0x2614, 0x2615], [0x2648, 0x2653], [0x267f, 0x267f], [0x2693, 0x2693], [0x26a1, 0x26a1],
  [0x26aa, 0x26ab], [0x26bd, 0x26be], [0x26c4, 0x26c5], [0x26ce, 0x26ce], [0x26d4, 0x26d4], [0x26ea, 0x26ea],
  [0x26f2, 0x26f3], [0x26f5, 0x26f5], [0x26fa, 0x26fa], [0x26fd, 0x26fd], [0x2705, 0x2705], [0x270a, 0x270b],
  [0x2728, 0x2728], [0x274c, 0x274c], [0x274e, 0x274e], [0x2753, 0x2755], [0x2757, 0x2757], [0x2795, 0x2797],
  [0x27b0, 0x27b0], [0x27bf, 0x27bf], [0x2b1b, 0x2b1c], [0x2b50, 0x2b50], [0x2b55, 0x2b55],
  [0x2e80, 0x303e], [0x3041, 0x33ff], [0x3400, 0x4dbf], [0x4e00, 0x9fff], [0xa000, 0xa4cf], [0xa960, 0xa97f],
  [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe10, 0xfe19], [0xfe30, 0xfe6f], [0xff00, 0xff60], [0xffe0, 0xffe6],
  [0x16fe0, 0x16fe4], [0x17000, 0x18cd5], [0x1b000, 0x1b2ff], [0x1f004, 0x1f004], [0x1f0cf, 0x1f0cf],
  [0x1f18e, 0x1f18e], [0x1f191, 0x1f19a], [0x1f200, 0x1f251], [0x1f300, 0x1f64f], [0x1f680, 0x1f6ff],
  [0x1f7e0, 0x1f7eb], [0x1f90c, 0x1f9ff], [0x1fa70, 0x1faff], [0x20000, 0x3fffd],
];

function isWide(cp: number): boolean {
  if (cp < 0x1100) return false;
  let lo = 0;
  let hi = WIDE_RANGES.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [a, b] = WIDE_RANGES[mid];
    if (cp < a) hi = mid - 1;
    else if (cp > b) lo = mid + 1;
    else return true;
  }
  return false;
}

const ZERO_WIDTH_RE = /^[\p{Mn}\p{Me}\p{Cf}]$/u;

type Segmenter = { segment(s: string): Iterable<{ segment: string }> };
let segmenter: Segmenter | null | undefined;
function graphemes(s: string): Iterable<string> {
  if (segmenter === undefined) {
    const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => Segmenter }).Segmenter;
    segmenter = Seg ? new Seg(undefined, { granularity: 'grapheme' }) : null;
  }
  if (!segmenter) return Array.from(s);
  const seg = segmenter;
  return (function* () {
    for (const g of seg.segment(s)) yield g.segment;
  })();
}

/** Monospace columns `s` takes (CJK and emoji = 2, marks = 0). */
export function displayWidth(s: string): number {
  let w = 0;
  let ascii = true;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) > 0x7e || s.charCodeAt(i) < 0x20) {
      ascii = false;
      break;
    }
  }
  if (ascii) return s.length;
  for (const g of graphemes(s)) {
    const cp = g.codePointAt(0)!;
    if (g.length === 1 && ZERO_WIDTH_RE.test(g)) continue;
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) continue;
    // An emoji presentation selector or a ZWJ sequence draws wide.
    if (isWide(cp) || g.includes('️') || (g.includes('‍') && /\p{Extended_Pictographic}/u.test(g))) w += 2;
    else if (/^\p{Regional_Indicator}{2}$/u.test(g)) w += 2;
    else w += 1;
  }
  return w;
}

// ---------------------------------------------------------------------------
// Parsing

const DELIM_CELL_RE = /^:?-+:?$/;

function isBlank(s: string): boolean {
  return /^[ \t]*$/.test(s);
}

/** Unescaped pipe offsets in `line` (relative). */
function pipesOf(line: string): number[] {
  const out: number[] = [];
  let esc = false;
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i);
    if (c === 124 && !esc) out.push(i);
    esc = !esc && c === 92;
  }
  return out;
}

/** Parse one row line at absolute offset `base`. */
export function parseRow(line: string, base: number): TableRow {
  const pipes = pipesOf(line);
  let start = 0;
  while (start < line.length && (line[start] === ' ' || line[start] === '\t')) start++;
  let end = line.length;
  while (end > start && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--;
  // Segment boundaries: the pipes, minus a leading/trailing outer one.
  const bounds: number[] = [];
  let lead = false;
  let trail = false;
  for (const p of pipes) {
    if (p === start) lead = true;
    else if (p === end - 1 && p > start) trail = true;
    else bounds.push(p);
  }
  const segStarts: number[] = [lead ? start + 1 : start];
  for (const b of bounds) segStarts.push(b + 1);
  const segEnds: number[] = [...bounds, trail ? end - 1 : end];
  const cells: TableCell[] = [];
  for (let i = 0; i < segStarts.length; i++) {
    const s = segStarts[i];
    const e = segEnds[i];
    if (i === segStarts.length - 1 && !trail && s >= e && segStarts.length > 1) break; // `a | b |`-less tail
    let a = s;
    while (a < e && (line[a] === ' ' || line[a] === '\t')) a++;
    let b = e;
    while (b > a && (line[b - 1] === ' ' || line[b - 1] === '\t')) b--;
    if (a === b) {
      const at = Math.min(s + 1, e);
      cells.push({ from: base + Math.max(s, at), to: base + Math.max(s, at), text: '' });
    } else {
      cells.push({ from: base + a, to: base + b, text: line.slice(a, b) });
    }
  }
  return { from: base, to: base + line.length, text: line, cells, pipes: pipes.map((p) => base + p) };
}

function alignOf(cell: string): Align {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':') && cell.length > 1;
  return l && r ? 'center' : r ? 'right' : l ? 'left' : 'none';
}

function isDelimRow(row: TableRow): boolean {
  return row.cells.length > 0 && row.pipes.length > 0 && row.cells.every((c) => DELIM_CELL_RE.test(c.text));
}

/**
 * Parse the table whose header is `lines[0]` (absolute start `from`).
 * Lines after the table are ignored. Null when lines[0..1] are not a
 * GFM table header + delimiter row.
 */
export function parseTable(lines: readonly string[], from: number): TableModel | null {
  if (lines.length < 2) return null;
  const indentM = /^ {0,3}/.exec(lines[0])!;
  if (/^(\t| {4})/.test(lines[0]) || /^(\t| {4})/.test(lines[1])) return null;
  const header = parseRow(lines[0], from);
  if (header.pipes.length === 0) return null;
  const delim = parseRow(lines[1], from + lines[0].length + 1);
  if (!isDelimRow(delim) || delim.cells.length !== header.cells.length) return null;
  const body: TableRow[] = [];
  let off = delim.to + 1;
  for (let i = 2; i < lines.length; i++) {
    const l = lines[i];
    if (isBlank(l) || pipesOf(l).length === 0) break;
    body.push(parseRow(l, off));
    off += l.length + 1;
  }
  const last = body.length ? body[body.length - 1] : delim;
  return {
    from,
    to: last.to,
    indent: indentM[0],
    outer: lines[0].trimStart().startsWith('|'),
    header,
    delim,
    body,
    aligns: delim.cells.map((c) => alignOf(c.text)),
    cols: header.cells.length,
  };
}

function lineStarts(text: string): number[] {
  const out = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}

function lineAt(starts: readonly number[], text: string, i: number): string {
  const end = i + 1 < starts.length ? starts[i + 1] - 1 : text.length;
  return text.slice(starts[i], end);
}

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;
const NESTED_RE = /^ {0,3}(>|[-+*][ \t]|\d{1,9}[.)][ \t])/;

/**
 * Every GFM table in a markdown text, in document order. Skips fenced
 * code and frontmatter. Tables in a blockquote or list (a `>` or list
 * marker before the header, or an indented header under a list item)
 * are returned with `nested: true` and must not be edited as grids.
 */
export function findTables(text: string): TableModel[] {
  const starts = lineStarts(text);
  const n = starts.length;
  const out: TableModel[] = [];
  let i = 0;
  if (lineAt(starts, text, 0) === '---') {
    for (let j = 1; j < n; j++) {
      const l = lineAt(starts, text, j);
      if (l === '---' || l === '...') {
        i = j + 1;
        break;
      }
    }
  }
  let fence: string | null = null;
  let listCtx = false;
  for (; i < n; i++) {
    const line = lineAt(starts, text, i);
    const fm = FENCE_RE.exec(line);
    if (fence) {
      if (fm && fm[1][0] === fence[0] && fm[1].length >= fence.length && isBlank(line.slice(fm[0].length))) fence = null;
      continue;
    }
    if (fm) {
      fence = fm[1];
      continue;
    }
    if (isBlank(line)) continue;
    if (NESTED_RE.test(line)) {
      // Quote and list lines: a table inside them is never a grid (the
      // editor and reader skip it). An indented table right under a
      // list item is reported with `nested: true`.
      listCtx = !/^ {0,3}>/.test(line);
      continue;
    }
    if (i + 1 >= n) break;
    const t = parseTable(textLinesFrom(starts, text, i), starts[i]);
    if (t) {
      const indented = /^ /.test(line) && listCtx;
      out.push(indented ? { ...t, nested: true } : t);
      i += 1 + t.body.length;
      continue;
    }
    if (!/^ /.test(line)) listCtx = false;
  }
  return out;
}

function textLinesFrom(starts: readonly number[], text: string, i: number): string[] {
  // Lines from i to the first blank line (the table can't cross one).
  const out: string[] = [];
  for (let j = i; j < starts.length; j++) {
    const l = lineAt(starts, text, j);
    if (j > i + 1 && (isBlank(l) || pipesOf(l).length === 0)) break;
    out.push(l);
  }
  return out;
}

/** The table holding offset `pos` (also at its edges), or null. */
export function tableAt(text: string, pos: number): TableModel | null {
  for (const t of findTables(text)) {
    if (pos >= t.from && pos <= t.to) return t;
    if (t.from > pos) break;
  }
  return null;
}

/** Rows in order: header (row 0), then body rows (1…). */
function logicalRows(t: TableModel): TableRow[] {
  return [t.header, ...t.body];
}

/** The (row, col) holding `pos`. The delimiter row counts as row 0. */
export function cellAt(t: TableModel, pos: number): { row: number; col: number } | null {
  if (pos < t.from || pos > t.to) return null;
  const rows: Array<[TableRow, number]> = [[t.header, 0], [t.delim, 0], ...t.body.map((r, i): [TableRow, number] => [r, i + 1])];
  for (const [r, row] of rows) {
    if (pos < r.from || pos > r.to) continue;
    let col = 0;
    for (let c = 0; c < r.cells.length; c++) {
      const cell = r.cells[c];
      // A cell owns the text up to (and including) the pipe after it.
      const nextPipe = r.pipes.find((p) => p >= cell.to);
      col = c;
      if (nextPipe === undefined || pos <= nextPipe) break;
    }
    return { row, col: Math.max(0, Math.min(col, t.cols - 1)) };
  }
  return null;
}

/** Absolute content offset of (row, col) in a table (end of text). */
export function cellPos(t: TableModel, row: number, col: number, at: 'start' | 'end' = 'end'): number {
  const r = logicalRows(t)[Math.max(0, Math.min(row, t.body.length))];
  const c = r.cells[Math.min(col, r.cells.length - 1)];
  if (!c) return r.to;
  if (col >= r.cells.length) return r.to;
  return at === 'start' ? c.from : c.to;
}

// ---------------------------------------------------------------------------
// Rendering a table matrix

interface Matrix {
  head: string[];
  aligns: Align[];
  rows: string[][];
}

function matrixOf(t: TableModel): Matrix {
  return {
    head: t.header.cells.map((c) => c.text),
    aligns: [...t.aligns],
    rows: t.body.map((r) => r.cells.map((c) => c.text)),
  };
}

function widthsOf(m: Matrix): number[] {
  const n = m.head.length;
  const w = new Array<number>(n).fill(3);
  const see = (cells: readonly string[]) => {
    for (let c = 0; c < n && c < cells.length; c++) w[c] = Math.max(w[c], displayWidth(cells[c]));
  };
  see(m.head);
  for (const r of m.rows) see(r);
  return w;
}

function pad(text: string, width: number, align: Align): string {
  const gap = Math.max(0, width - displayWidth(text));
  if (align === 'right') return ' '.repeat(gap) + text;
  if (align === 'center') {
    const l = gap >> 1;
    return ' '.repeat(l) + text + ' '.repeat(gap - l);
  }
  return text + ' '.repeat(gap);
}

function delimCell(width: number, align: Align): string {
  const w = Math.max(3, width);
  if (align === 'left') return ':' + '-'.repeat(w - 1);
  if (align === 'right') return '-'.repeat(w - 1) + ':';
  if (align === 'center') return ':' + '-'.repeat(w - 2) + ':';
  return '-'.repeat(w);
}

interface Style {
  indent: string;
  outer: boolean;
}

function renderCells(cells: readonly string[], cols: number, widths: readonly number[], aligns: readonly Align[], st: Style, delim = false): string {
  const parts: string[] = [];
  for (let c = 0; c < cols; c++) {
    const text = c < cells.length ? cells[c] : '';
    parts.push(delim ? delimCell(widths[c], aligns[c] ?? 'none') : pad(text, widths[c], aligns[c] ?? 'none'));
  }
  // Extra cells (beyond the header) are kept verbatim.
  for (let c = cols; c < cells.length; c++) parts.push(cells[c]);
  if (st.outer) return st.indent + '| ' + parts.join(' | ') + ' |';
  const line = st.indent + parts.join(' | ');
  return line.replace(/[ \t]+$/, '');
}

function renderMatrix(m: Matrix, st: Style): string[] {
  const cols = m.head.length;
  const w = widthsOf(m);
  return [
    renderCells(m.head, cols, w, m.aligns, st),
    renderCells([], cols, w, m.aligns, st, true),
    ...m.rows.map((r) => renderCells(r, cols, w, m.aligns, st)),
  ];
}

function tableLines(t: TableModel): string[] {
  return [t.header.text, t.delim.text, ...t.body.map((r) => r.text)];
}

// ---------------------------------------------------------------------------
// Minimal edits between two versions of the table's lines

/** Myers line diff: hunks [aFrom, aTo) → [bFrom, bTo), or null. */
function lineHunks(a: readonly string[], b: readonly string[], maxD = 600): Array<[number, number, number, number]> | null {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, maxD);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = -1;
  outer: for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      v[off + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break outer;
      }
    }
  }
  if (found < 0) return null;
  const keep: Array<[number, number]> = [];
  let x = n;
  let y = m;
  for (let d = found; d >= 0; d--) {
    const vd = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && vd[off + k - 1] < vd[off + k + 1]) ? k + 1 : k - 1;
    const px = vd[off + prevK];
    const py = px - prevK;
    while (x > px && y > py && x > 0 && y > 0) {
      x--;
      y--;
      keep.push([x, y]);
    }
    x = px;
    y = py;
  }
  keep.reverse();
  const hunks: Array<[number, number, number, number]> = [];
  let ax = 0;
  let by = 0;
  for (const [kx, ky] of [...keep, [n, m] as [number, number]]) {
    if (kx > ax || ky > by) hunks.push([ax, kx, by, ky]);
    ax = kx + 1;
    by = ky + 1;
  }
  return hunks;
}

/** Segments of a row line: text between unescaped pipes (and the
 *  outside parts), with their relative start. */
function segmentsOf(line: string): Array<{ s: number; text: string }> {
  const out: Array<{ s: number; text: string }> = [];
  let prev = 0;
  for (const p of pipesOf(line)) {
    out.push({ s: prev, text: line.slice(prev, p) });
    prev = p + 1;
  }
  out.push({ s: prev, text: line.slice(prev) });
  return out;
}

/** Edits turning line `a` (at absolute `base`) into `b`: per cell when
 *  both have the same pipe layout, padding and content separately. */
function lineEdits(a: string, b: string, base: number): TextEdit[] {
  if (a === b) return [];
  const sa = segmentsOf(a);
  const sb = segmentsOf(b);
  if (sa.length !== sb.length) {
    const e = diffRange(a, b, base);
    return e ? [e] : [];
  }
  const out: TextEdit[] = [];
  // Work in `a` coordinates: segment i of a starts at sa[i].s.
  for (let i = 0; i < sa.length; i++) {
    const x = sa[i].text;
    const y = sb[i].text;
    if (x === y) continue;
    const tx = x.trim();
    const ty = y.trim();
    const at = base + sa[i].s;
    if (tx === ty && tx !== '') {
      const lx = x.indexOf(tx);
      const ly = y.indexOf(ty);
      const e1 = diffRange(x.slice(0, lx), y.slice(0, ly), at);
      const e2 = diffRange(x.slice(lx + tx.length), y.slice(ly + ty.length), at + lx + tx.length);
      if (e1) out.push(e1);
      if (e2) out.push(e2);
    } else {
      const e = diffRange(x, y, at);
      if (e) out.push(e);
    }
  }
  return out;
}

function pairEdits(a: readonly string[], b: readonly string[], aStarts: readonly number[]): TextEdit[] {
  const out: TextEdit[] = [];
  for (let i = 0; i < a.length; i++) out.push(...lineEdits(a[i], b[i], aStarts[i]));
  return out;
}

/** Minimal edits turning the lines `a` (table at `from`) into `b`. */
export function linesEdits(a: readonly string[], b: readonly string[], from: number): TextEdit[] {
  const aStarts: number[] = [];
  let off = from;
  for (const l of a) {
    aStarts.push(off);
    off += l.length + 1;
  }
  const end = off - 1; // end of the last line
  if (a.length === b.length) {
    // Same shape: pair lines, unless rows moved (then a line diff
    // keeps moved rows as delete + insert of whole lines).
    let same = 0;
    for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
    const setA = new Set(a);
    const moved = b.some((l, i) => l !== a[i] && setA.has(l));
    if (!moved || same === a.length) return pairEdits(a, b, aStarts);
  }
  const hunks = lineHunks(a, b);
  if (!hunks) {
    const e = diffRange(a.join('\n'), b.join('\n'), from);
    return e ? [e] : [];
  }
  const out: TextEdit[] = [];
  for (const [a0, a1, b0, b1] of hunks) {
    const na = a1 - a0;
    const nb = b1 - b0;
    if (na === nb) {
      out.push(...pairEdits(a.slice(a0, a1), b.slice(b0, b1), aStarts.slice(a0, a1)));
    } else if (na === 0) {
      const ins = b.slice(b0, b1).join('\n');
      if (a0 < a.length) out.push({ from: aStarts[a0], to: aStarts[a0], insert: ins + '\n' });
      else out.push({ from: end, to: end, insert: '\n' + ins });
    } else if (nb === 0) {
      if (a1 < a.length) out.push({ from: aStarts[a0], to: aStarts[a1], insert: '' });
      else if (a0 > 0) out.push({ from: aStarts[a0] - 1, to: end, insert: '' });
      else out.push({ from: aStarts[0], to: end, insert: '' });
    } else {
      const startA = aStarts[a0];
      const e = diffRange(a.slice(a0, a1).join('\n'), b.slice(b0, b1).join('\n'), startA);
      if (e) out.push(e);
    }
  }
  return out.sort((x, y) => x.from - y.from);
}

/** Inverse of disjoint `edits` (in original coordinates) over `text`. */
export function invertEdits(text: string, edits: readonly TextEdit[]): TextEdit[] {
  const asc = [...edits].sort((x, y) => x.from - y.from);
  let delta = 0;
  const out: TextEdit[] = [];
  for (const e of asc) {
    const from = e.from + delta;
    out.push({ from, to: from + e.insert.length, insert: text.slice(e.from, e.to) });
    delta += e.insert.length - (e.to - e.from);
  }
  return out;
}

/** Plan the change from the table's current lines to `next`. `text`
 *  is the whole document the model was parsed from. */
function planLines(text: string, t: TableModel, next: readonly string[], cursor?: { row: number; col: number }): TablePlan {
  const edits = linesEdits(tableLines(t), next, t.from);
  const tableText = next.join('\n');
  const plan: TablePlan = { edits, inverse: invertEdits(text, edits), text: tableText };
  if (cursor) {
    const nt = parseTable(next as string[], t.from);
    if (nt) {
      const rows = logicalRows(nt);
      const row = Math.max(0, Math.min(cursor.row, rows.length - 1));
      const col = Math.max(0, Math.min(cursor.col, nt.cols - 1));
      plan.cursor = { row, col, pos: cellPos(nt, row, col) };
    }
  }
  return plan;
}

// ---------------------------------------------------------------------------
// Operations

function styleOf(t: TableModel): Style {
  return { indent: t.indent, outer: t.outer };
}

/** Re-align pipes and padding. Cursor stays at (row, col) if given. */
export function formatTable(text: string, t: TableModel, cursor?: { row: number; col: number }): TablePlan {
  return planLines(text, t, renderMatrix(matrixOf(t), styleOf(t)), cursor);
}

/**
 * Tab (`next`), Shift-Tab (`prev`) and Enter (`down`) from (row, col):
 * move, appending a row past the end, and re-align the table in the
 * same plan.
 */
export function moveCell(text: string, t: TableModel, row: number, col: number, dir: 'next' | 'prev' | 'down'): TablePlan {
  const m = matrixOf(t);
  const n = m.rows.length;
  let r = row;
  let c = col;
  if (dir === 'next') {
    if (c + 1 < t.cols) c++;
    else {
      r++;
      c = 0;
    }
  } else if (dir === 'prev') {
    if (c > 0) c--;
    else if (r > 0) {
      r--;
      c = t.cols - 1;
    }
  } else {
    r++;
  }
  if (r > n) m.rows.push(new Array<string>(t.cols).fill(''));
  return planLines(text, t, renderMatrix(m, styleOf(t)), { row: r, col: c });
}

/** Escape a typed cell value for the source: bare `|` → `\|`,
 *  newlines → spaces. Already escaped pipes stay as they are. */
export function escapeCellText(value: string): string {
  let out = '';
  let esc = false;
  for (const ch of value.replace(/\r\n?|\n/g, ' ')) {
    if (ch === '|' && !esc) out += '\\|';
    else out += ch;
    esc = !esc && ch === '\\';
  }
  return out;
}

/** Set the source of cell (row, col) to `value` (already escaped):
 *  the smallest edit inside that cell; missing cells are appended. */
export function setCell(text: string, t: TableModel, row: number, col: number, value: string): TablePlan {
  const r = logicalRows(t)[row];
  if (!r) return { edits: [], inverse: [], text: text.slice(t.from, t.to) };
  const edits: TextEdit[] = [];
  if (col < r.cells.length) {
    const cell = r.cells[col];
    if (cell.text === '') {
      // An empty cell squeezed between two pipes keeps a space each side.
      if (value) {
        const pre = text[cell.from - 1] === '|' ? ' ' : '';
        const post = text[cell.to] === '|' ? ' ' : '';
        edits.push({ from: cell.from, to: cell.to, insert: pre + value + post });
      }
    } else {
      const e = diffRange(cell.text, value, cell.from);
      if (e) edits.push(e);
    }
  } else {
    // A short (ragged) row: append the missing cells.
    const trimmed = r.text.replace(/[ \t]+$/, '');
    const end = r.from + trimmed.length;
    const hasTrail = r.pipes.length > 0 && r.pipes[r.pipes.length - 1] === end - 1 && r.cells.length > 0;
    let add = '';
    for (let c = r.cells.length; c <= col; c++) {
      const v = c === col ? value : '';
      add += hasTrail ? (v ? ` ${v} |` : '  |') : (v ? ` | ${v}` : ' |');
    }
    edits.push({ from: end, to: r.to, insert: add });
  }
  const next = applyEditsTo(text, edits).slice(t.from, t.to + edits.reduce((n, e) => n + e.insert.length - (e.to - e.from), 0));
  const plan: TablePlan = { edits, inverse: invertEdits(text, edits), text: next };
  const nt = parseTable(next.split('\n'), t.from);
  if (nt) plan.cursor = { row, col, pos: cellPos(nt, row, col) };
  return plan;
}

function applyEditsTo(text: string, edits: readonly TextEdit[]): string {
  let out = text;
  for (const e of [...edits].sort((x, y) => y.from - x.from)) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return out;
}

/** Apply a plan's edits to a text (tests, headless paths). */
export function applyPlan(text: string, plan: Pick<TablePlan, 'edits'>): string {
  return applyEditsTo(text, plan.edits);
}

function widthsFor(t: TableModel): number[] {
  return widthsOf(matrixOf(t));
}

function emptyRowLine(t: TableModel): string {
  return renderCells([], t.cols, widthsFor(t), t.aligns, styleOf(t));
}

/** Insert an empty body row above/below logical row `row` (header:
 *  both insert the first body row). Other lines are untouched. */
export function insertRow(text: string, t: TableModel, row: number, where: 'above' | 'below', col = 0): TablePlan {
  const lines = tableLines(t);
  // Line index of body row k (1-based logical) is k + 1.
  let at = row === 0 ? 2 : where === 'above' ? row + 1 : row + 2;
  at = Math.max(2, Math.min(at, lines.length));
  const next = [...lines.slice(0, at), emptyRowLine(t), ...lines.slice(at)];
  return planLines(text, t, next, { row: at - 1, col });
}

export function deleteRow(text: string, t: TableModel, row: number, col = 0): TablePlan | null {
  if (row < 1 || row > t.body.length) return null;
  const lines = tableLines(t);
  const next = [...lines.slice(0, row + 1), ...lines.slice(row + 2)];
  return planLines(text, t, next, { row: Math.min(row, t.body.length - 1), col });
}

export function duplicateRow(text: string, t: TableModel, row: number, col = 0): TablePlan | null {
  if (row < 1 || row > t.body.length) return null;
  const lines = tableLines(t);
  const next = [...lines.slice(0, row + 2), lines[row + 1], ...lines.slice(row + 2)];
  return planLines(text, t, next, { row: row + 1, col });
}

export function moveRow(text: string, t: TableModel, row: number, dir: 'up' | 'down', col = 0): TablePlan | null {
  const to = dir === 'up' ? row - 1 : row + 1;
  if (row < 1 || row > t.body.length || to < 1 || to > t.body.length) return null;
  const lines = tableLines(t);
  const next = [...lines];
  [next[row + 1], next[to + 1]] = [next[to + 1], next[row + 1]];
  return planLines(text, t, next, { row: to, col });
}

function withColumns(t: TableModel, f: (cells: string[], isDelim: boolean) => string[], aligns: Align[]): Matrix {
  const m = matrixOf(t);
  const pad = (cells: string[]) => {
    const out = [...cells];
    while (out.length < t.cols) out.push('');
    return out;
  };
  return { head: f(pad(m.head), false), aligns, rows: m.rows.map((r) => f(pad(r), false)) };
}

export function insertColumn(text: string, t: TableModel, col: number, where: 'left' | 'right', row = 0): TablePlan {
  const at = where === 'left' ? col : col + 1;
  const ins = <T>(xs: T[], v: T) => [...xs.slice(0, at), v, ...xs.slice(at)];
  const aligns = ins(t.aligns, 'none' as Align);
  const m = withColumns(t, (cells) => ins(cells, ''), aligns);
  return planLines(text, t, renderMatrix(m, styleOf(t)), { row, col: at });
}

export function deleteColumn(text: string, t: TableModel, col: number, row = 0): TablePlan | null {
  if (t.cols <= 1 || col < 0 || col >= t.cols) return null;
  const del = <T>(xs: T[]) => [...xs.slice(0, col), ...xs.slice(col + 1)];
  const m = withColumns(t, (cells) => del(cells), del(t.aligns));
  return planLines(text, t, renderMatrix(m, styleOf(t)), { row, col: Math.min(col, t.cols - 2) });
}

export function moveColumn(text: string, t: TableModel, col: number, dir: 'left' | 'right', row = 0): TablePlan | null {
  const to = dir === 'left' ? col - 1 : col + 1;
  if (col < 0 || col >= t.cols || to < 0 || to >= t.cols) return null;
  const swap = <T>(xs: T[]) => {
    const out = [...xs];
    [out[col], out[to]] = [out[to], out[col]];
    return out;
  };
  const m = withColumns(t, (cells) => swap(cells), swap(t.aligns));
  return planLines(text, t, renderMatrix(m, styleOf(t)), { row, col: to });
}

/** Set a column's alignment: rewrites only that delimiter cell. */
export function setAlign(text: string, t: TableModel, col: number, align: Align, row = 0): TablePlan | null {
  const cell = t.delim.cells[col];
  if (!cell) return null;
  const width = Math.max(3, cell.text.length);
  const next = delimCell(width, align);
  const e = diffRange(cell.text, next, cell.from);
  const edits = e ? [e] : [];
  const out = applyEditsTo(text, edits);
  const tableText = out.slice(t.from, t.to + next.length - cell.text.length);
  const plan: TablePlan = { edits, inverse: invertEdits(text, edits), text: tableText };
  const nt = parseTable(tableText.split('\n'), t.from);
  if (nt) plan.cursor = { row, col, pos: cellPos(nt, row, col) };
  return plan;
}

// ---- sorting -------------------------------------------------------------------

/** A cell as a number (pt-BR `1.234,5`, `1,234.5`, `12,5%`), or null.
 *  One separator alone: `,` is the decimal mark; `.` is decimal unless
 *  it repeats (`1.234.567`). */
export function cellNumber(raw: string): number | null {
  let s = plainText(raw).replace(/^(R\$|US\$|\$|€|£)\s*/, '').replace(/\s*%$/, '').replace(/\s/g, '');
  if (!/^[-+−]?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  s = s.replace('−', '-');
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    const grp = dec === '.' ? ',' : '.';
    s = s.split(grp).join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    if (s.indexOf(',') !== lastComma) s = s.split(',').join('');
    else s = s.replace(',', '.');
  } else if (lastDot >= 0 && s.indexOf('.') !== lastDot) {
    s = s.split('.').join('');
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Inline markdown stripped for comparing (emphasis, code, links). */
function plainText(raw: string): string {
  return raw
    .replace(/\\\|/g, '|')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]*\|)?([^\]]*)\]\]/g, '$2')
    .replace(/[*_~`=]+/g, '')
    .trim();
}

let collator: Intl.Collator | null = null;
function collate(a: string, b: string): number {
  collator ??= new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
  return collator.compare(a, b);
}

/** Sort body rows by column `col` (stable; empty cells last in both
 *  orders; numbers before text). Row lines move verbatim. */
export function sortRows(text: string, t: TableModel, col: number, order: 'asc' | 'desc', row = 0): TablePlan | null {
  if (col < 0 || col >= t.cols || t.body.length < 2) return t.body.length < 2 ? planLines(text, t, tableLines(t), { row, col }) : null;
  const keyed = t.body.map((r, i) => {
    const raw = r.cells[col]?.text ?? '';
    const plain = plainText(raw);
    return { i, line: r.text, plain, num: cellNumber(raw), empty: plain === '' };
  });
  const sign = order === 'asc' ? 1 : -1;
  keyed.sort((a, b) => {
    if (a.empty !== b.empty) return a.empty ? 1 : -1;
    if (a.empty) return a.i - b.i;
    let d: number;
    if (a.num !== null && b.num !== null) d = a.num - b.num;
    else if (a.num !== null) d = -1;
    else if (b.num !== null) d = 1;
    else d = collate(a.plain, b.plain);
    return d !== 0 ? sign * d : a.i - b.i;
  });
  const lines = tableLines(t);
  const next = [lines[0], lines[1], ...keyed.map((k) => k.line)];
  // Follow the cursor's row to where it went.
  const newRow = row >= 1 ? keyed.findIndex((k) => k.i === row - 1) + 1 : row;
  return planLines(text, t, next, { row: newRow, col });
}

// ---- one entry point for keys, ex and menus ------------------------------------

export type TableCommand =
  | { id: 'table.format' }
  | { id: 'table.row.add'; where: 'above' | 'below' }
  | { id: 'table.row.delete' }
  | { id: 'table.row.duplicate' }
  | { id: 'table.row.move'; dir: 'up' | 'down' }
  | { id: 'table.col.add'; where: 'left' | 'right' }
  | { id: 'table.col.delete' }
  | { id: 'table.col.move'; dir: 'left' | 'right' }
  | { id: 'table.align'; align: Align }
  | { id: 'table.sort'; order: 'asc' | 'desc' };

/** Plan `cmd` at (row, col). Null: nothing to do there. */
export function planCommand(text: string, t: TableModel, row: number, col: number, cmd: TableCommand): TablePlan | null {
  switch (cmd.id) {
    case 'table.format': return formatTable(text, t, { row, col });
    case 'table.row.add': return insertRow(text, t, row, cmd.where, col);
    case 'table.row.delete': return deleteRow(text, t, row, col);
    case 'table.row.duplicate': return duplicateRow(text, t, row, col);
    case 'table.row.move': return moveRow(text, t, row, cmd.dir, col);
    case 'table.col.add': return insertColumn(text, t, col, cmd.where, row);
    case 'table.col.delete': return deleteColumn(text, t, col, row);
    case 'table.col.move': return moveColumn(text, t, col, cmd.dir, row);
    case 'table.align': return setAlign(text, t, col, cmd.align, row);
    case 'table.sort': return sortRows(text, t, col, cmd.order, row);
  }
}

/** `Space |` + key (SPEC-KEYMAP §4.2) → command, or null. */
export const TABLE_CHORDS: Readonly<Record<string, TableCommand>> = {
  o: { id: 'table.row.add', where: 'below' },
  O: { id: 'table.row.add', where: 'above' },
  d: { id: 'table.row.delete' },
  y: { id: 'table.row.duplicate' },
  j: { id: 'table.row.move', dir: 'down' },
  k: { id: 'table.row.move', dir: 'up' },
  a: { id: 'table.col.add', where: 'right' },
  i: { id: 'table.col.add', where: 'left' },
  D: { id: 'table.col.delete' },
  l: { id: 'table.col.move', dir: 'right' },
  h: { id: 'table.col.move', dir: 'left' },
  '<': { id: 'table.align', align: 'left' },
  '=': { id: 'table.align', align: 'center' },
  '>': { id: 'table.align', align: 'right' },
  s: { id: 'table.sort', order: 'asc' },
  S: { id: 'table.sort', order: 'desc' },
  f: { id: 'table.format' },
};

/** pt-BR menu entries (grid menu, palette, legend). */
export const TABLE_MENU: ReadonlyArray<{ key: string; label: string; cmd: TableCommand; group: 'linha' | 'coluna' | 'tabela' }> = [
  { key: 'O', label: 'Linha acima', cmd: TABLE_CHORDS.O, group: 'linha' },
  { key: 'o', label: 'Linha abaixo', cmd: TABLE_CHORDS.o, group: 'linha' },
  { key: 'y', label: 'Duplicar linha', cmd: TABLE_CHORDS.y, group: 'linha' },
  { key: 'k', label: 'Mover linha para cima', cmd: TABLE_CHORDS.k, group: 'linha' },
  { key: 'j', label: 'Mover linha para baixo', cmd: TABLE_CHORDS.j, group: 'linha' },
  { key: 'd', label: 'Apagar linha', cmd: TABLE_CHORDS.d, group: 'linha' },
  { key: 'i', label: 'Coluna à esquerda', cmd: TABLE_CHORDS.i, group: 'coluna' },
  { key: 'a', label: 'Coluna à direita', cmd: TABLE_CHORDS.a, group: 'coluna' },
  { key: 'h', label: 'Mover coluna para a esquerda', cmd: TABLE_CHORDS.h, group: 'coluna' },
  { key: 'l', label: 'Mover coluna para a direita', cmd: TABLE_CHORDS.l, group: 'coluna' },
  { key: 'D', label: 'Apagar coluna', cmd: TABLE_CHORDS.D, group: 'coluna' },
  { key: '<', label: 'Alinhar à esquerda', cmd: TABLE_CHORDS['<'], group: 'coluna' },
  { key: '=', label: 'Centralizar', cmd: TABLE_CHORDS['='], group: 'coluna' },
  { key: '>', label: 'Alinhar à direita', cmd: TABLE_CHORDS['>'], group: 'coluna' },
  { key: 's', label: 'Ordenar A→Z', cmd: TABLE_CHORDS.s, group: 'tabela' },
  { key: 'S', label: 'Ordenar Z→A', cmd: TABLE_CHORDS.S, group: 'tabela' },
  { key: 'f', label: 'Formatar tabela', cmd: TABLE_CHORDS.f, group: 'tabela' },
];

/** Ex form `:table <id> [arg]` → command (null: unknown). */
export function parseTableEx(arg: string): TableCommand | null {
  const [id, a] = arg.trim().split(/\s+/);
  const c = Object.values(TABLE_CHORDS).find((x) => x.id === id && (a === undefined || Object.values(x).slice(1).includes(a)));
  return c ?? null;
}

/** The ex form of a command (leader maps). */
export function tableExOf(cmd: TableCommand): string {
  const arg = Object.entries(cmd).find(([k]) => k !== 'id')?.[1];
  return arg ? `${cmd.id} ${arg}` : cmd.id;
}
