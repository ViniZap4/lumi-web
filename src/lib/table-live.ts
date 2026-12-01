// The Live Preview table grid (lib/table-grid.ts over a table widget),
// loaded on the first click on a table so the editor chunk stays small.
// Each input is a minimal ranged edit of that cell (one undo unit per
// cell visit, lib/undo-unit.ts); remote edits re-render the other cells.

import type { EditorView } from '@codemirror/view';
import { parseTable } from './table-ops.ts';
import { TableGrid, gridMatches, gridOf, type GridHost } from './table-grid.ts';
import { dispatchTablePlan, localTable, shiftPlan, tableContextAt, type Annotate } from './table-editor.ts';
import type { liveGrids as LiveGrids, tableGridUndo as TableGridUndo } from './table-hooks.ts';

/** Editor-side state, passed in so this lazy chunk never imports the
 *  editor chunk (it would stop being a separate dynamic entry). */
export interface LiveDeps {
  liveGrids: typeof LiveGrids;
  tableGridUndo: typeof TableGridUndo;
  annotate: Annotate;
}

function attach(view: EditorView, wrap: HTMLElement, deps: LiveDeps): TableGrid | null {
  const { liveGrids, tableGridUndo, annotate } = deps;
  const host: GridHost = {
    live: true,
    current() {
      if (!wrap.isConnected) return null;
      const ctx = tableContextAt(view.state, view.posAtDOM(wrap));
      if (!ctx || ctx.nested) return null;
      return localTable(view.state, ctx);
    },
    run(plan, unit) {
      const cur = host.current() as ReturnType<typeof localTable>;
      if (!cur || view.state.readOnly) return false;
      const p = plan(cur.text, cur.table);
      if (!p || !p.edits.length) return false;
      dispatchTablePlan(view, shiftPlan(p, cur.base), annotate, { unit, select: false });
      return true;
    },
    leave() {
      view.focus();
    },
    undo(redo) {
      const f = view.state.facet(tableGridUndo);
      return f ? f(view, redo) : false;
    },
    source() {
      view.dispatch({ selection: { anchor: view.posAtDOM(wrap) }, scrollIntoView: true });
      view.focus();
    },
  };
  const table = wrap.querySelector('table');
  const cur = host.current();
  if (!table || !cur || !gridMatches(table, cur.table)) return null;
  const grid = new TableGrid(wrap, host);
  liveGrids.set(wrap, {
    refresh: (html, source) => grid.refresh(html, parseTable(source.split('\n'), 0)),
    destroy: () => {
      grid.destroy();
      liveGrids.delete(wrap);
    },
  });
  return grid;
}

/** Edit cell (row, col) of the table widget `wrap`. False: no grid here
 *  (read-only, nested, or the rendered shape differs from the source). */
export function activateLiveCell(view: EditorView, wrap: HTMLElement, row: number, col: number, deps: LiveDeps): boolean {
  if (view.state.readOnly) return false;
  const grid = gridOf(wrap) ?? attach(view, wrap, deps);
  return !!grid && grid.activate(row, col);
}
