// Table keys in the editor (SPEC-KEYMAP §4.2), kept tiny: a synchronous
// lezer check says whether the cursor is in an editable table, and the
// planner (lib/table-editor.ts + table-ops.ts) loads on first use.

import { syntaxTree } from '@codemirror/language';
import { Prec, type EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import type { TableCommand } from './table-commands.ts';
import { undoUnit } from './undo-unit.ts';

const annotate = (u: object) => undoUnit.of(u);

const NESTING = new Set(['Blockquote', 'ListItem', 'BulletList', 'OrderedList']);

/** The cursor sits in a top-level GFM table (not in a list or quote). */
export function inTableAt(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state);
  for (const side of [1, -1] as const) {
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(pos, side);
    while (node && node.name !== 'Table') node = node.parent;
    if (!node) continue;
    for (let p = node.parent; p; p = p.parent) if (NESTING.has(p.name)) return false;
    return true;
  }
  return false;
}

export function inTable(view: EditorView): boolean {
  const sel = view.state.selection;
  return sel.ranges.length === 1 && inTableAt(view.state, sel.main.head);
}

const load = () => import('./table-editor.ts');

/** Run a table command at the cursor (nothing outside a table). */
export function runTableCommandLazy(view: EditorView, cmd: TableCommand | null): boolean {
  if (!cmd || view.state.readOnly || !inTable(view)) return false;
  void load().then((m) => m.runTableCommand(view, cmd, annotate));
  return true;
}

/**
 * Tab / Shift-Tab / Enter inside a table. `typing(view)` says whether
 * the editor is taking text (always without vim; vim INSERT only), so
 * vim's normal-mode keys are never taken.
 */
export function tableKeys(typing: (v: EditorView) => boolean): Extension {
  const when = (dir: 'next' | 'prev' | 'down') => (v: EditorView) => {
    if (!typing(v) || v.state.readOnly || !v.state.selection.main.empty || !inTable(v)) return false;
    void load().then((m) => m.moveInTable(v, dir, annotate));
    return true;
  };
  return Prec.high(keymap.of([
    { key: 'Tab', run: when('next') },
    { key: 'Shift-Tab', run: when('prev') },
    { key: 'Enter', run: when('down') },
  ]));
}
