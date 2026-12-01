// The table editor inside CodeMirror (Source and Live): Tab / Shift-Tab
// / Enter move between cells and re-align the table, and the
// `Space |` commands (SPEC-KEYMAP §4.2) edit rows, columns, alignment
// and order. Every gesture is ONE transaction of minimal ranged edits
// planned by lib/table-ops.ts, with a fresh undo unit
// (lib/undo-unit.ts), so `u` / ⌘Z reverts exactly that gesture.
//
// lezer decides what is a table: pipes in code blocks, frontmatter or
// paragraphs are not. Tables inside a list item or blockquote are left
// alone (their lines carry `>` / indentation that the planner does not
// model): Tab and Enter keep their usual meaning there and the
// commands do nothing.

import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { Prec, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { cellAt, moveCell, parseTable, planCommand, type TableCommand, type TableModel, type TablePlan } from './table-ops.ts';
import { undoUnit } from './undo-unit.ts';

/** The table at a position. Nested (in a list item or blockquote):
 *  no table features there, and no model. */
export type TableContext = { table: TableModel; nested: false } | { table: null; nested: true };

const NESTING = new Set(['Blockquote', 'ListItem', 'BulletList', 'OrderedList']);

/** The GFM table at `pos` (per lezer), parsed by the planner. */
export function tableContextAt(state: EditorState, pos: number): TableContext | null {
  const tree = ensureSyntaxTree(state, Math.min(state.doc.length, pos + 1), 50) ?? syntaxTree(state);
  for (const side of [1, -1] as const) {
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side);
    while (node && node.name !== 'Table') node = node.parent;
    if (!node) continue;
    let nested = false;
    for (let p = node.parent; p; p = p.parent) if (NESTING.has(p.name)) nested = true;
    const first = state.doc.lineAt(node.from);
    const last = state.doc.lineAt(node.to);
    const lines: string[] = [];
    for (let n = first.number; n <= last.number; n++) lines.push(state.doc.line(n).text);
    if (nested) return { table: null, nested: true };
    const table = parseTable(lines, first.from);
    if (!table) return null;
    return { table, nested: false };
  }
  return null;
}

/** The table re-based at offset 0 (its own text), so planning costs
 *  O(table), not O(document). Shift the plan back with `base`. */
export function localTable(state: EditorState, ctx: TableContext): { text: string; table: TableModel; base: number } | null {
  if (ctx.nested) return null;
  const base = ctx.table.from;
  const text = state.doc.sliceString(base, ctx.table.to);
  const table = parseTable(text.split('\n'), 0);
  return table ? { text, table, base } : null;
}

/** A plan made on `localTable` text, in document offsets. */
export function shiftPlan(plan: TablePlan, base: number): TablePlan {
  if (!base) return plan;
  const sh = (e: { from: number; to: number; insert: string }) => ({ from: e.from + base, to: e.to + base, insert: e.insert });
  return {
    ...plan,
    edits: plan.edits.map(sh),
    inverse: plan.inverse.map(sh),
    cursor: plan.cursor ? { ...plan.cursor, pos: plan.cursor.pos + base } : undefined,
  };
}

/** Dispatch a planned gesture as one transaction and one undo unit. */
export function dispatchTablePlan(view: EditorView, plan: TablePlan, o: { unit?: object; select?: boolean; userEvent?: string } = {}): void {
  view.dispatch({
    changes: plan.edits,
    selection: o.select !== false && plan.cursor ? { anchor: plan.cursor.pos } : undefined,
    annotations: undoUnit.of(o.unit ?? {}),
    userEvent: o.userEvent ?? 'input.table',
    scrollIntoView: o.select !== false,
  });
}

function here(view: EditorView): { local: NonNullable<ReturnType<typeof localTable>>; row: number; col: number } | null {
  const sel = view.state.selection;
  if (sel.ranges.length !== 1) return null;
  const pos = sel.main.head;
  const ctx = tableContextAt(view.state, pos);
  if (!ctx || ctx.nested) return null;
  const at = cellAt(ctx.table, pos);
  const local = localTable(view.state, ctx);
  return at && local ? { local, ...at } : null;
}

/** Run a table command at the cursor. False: not in an editable table
 *  (nothing happens). */
export function runTableCommand(view: EditorView, cmd: TableCommand | null): boolean {
  if (!cmd || view.state.readOnly) return false;
  const h = here(view);
  if (!h) return false;
  const plan = planCommand(h.local.text, h.local.table, h.row, h.col, cmd);
  if (!plan) return true;
  dispatchTablePlan(view, shiftPlan(plan, h.local.base));
  return true;
}

/** True when the cursor sits in an editable (top-level) table. */
export function inTable(view: EditorView): boolean {
  return here(view) != null;
}

function move(view: EditorView, dir: 'next' | 'prev' | 'down'): boolean {
  if (view.state.readOnly || !view.state.selection.main.empty) return false;
  const h = here(view);
  if (!h) return false;
  const plan = moveCell(h.local.text, h.local.table, h.row, h.col, dir);
  dispatchTablePlan(view, shiftPlan(plan, h.local.base));
  return true;
}

/**
 * Tab / Shift-Tab / Enter inside a table. `typing(view)` says whether
 * the editor is taking text (always without vim; vim INSERT only), so
 * vim's normal-mode keys are never taken.
 */
export function tableKeys(typing: (v: EditorView) => boolean): Extension {
  const when = (dir: 'next' | 'prev' | 'down') => (v: EditorView) => typing(v) && move(v, dir);
  return Prec.high(keymap.of([
    { key: 'Tab', run: when('next') },
    { key: 'Shift-Tab', run: when('prev') },
    { key: 'Enter', run: when('down') },
  ]));
}
