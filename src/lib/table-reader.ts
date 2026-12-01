// Table edits from the reader (no editor open): the rendered table at
// source line `line` is located again in whatever text the edit runs
// on (the local body for the optimistic update, the live CRDT text for
// the write), so a collaborator's change elsewhere does not misplace
// it. Tables in lists and quotes are never edited here.

import { findTables, type TableModel, type TablePlan, type TextEdit } from './table-ops.ts';

export type TablePlanner = (text: string, t: TableModel) => TablePlan | null;

/** One table edit asked by the reader. */
export interface TableEditRequest {
  /** 0-based source line of the rendered table block. */
  line: number;
  /** The table's source when the edit was planned (re-location hint). */
  hint: string;
  plan: TablePlanner;
  /** The plan's edits on the text the reader rendered (optimistic). */
  edits: TextEdit[];
}

function lineOf(text: string, pos: number): number {
  let n = 0;
  for (let i = text.indexOf('\n'); i >= 0 && i < pos; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/** The top-level table nearest to `line` (exact source match first). */
export function locateTable(text: string, line: number, hint?: string): TableModel | null {
  let best: TableModel | null = null;
  let bestD = Infinity;
  for (const t of findTables(text)) {
    if (t.nested) continue;
    const d = Math.abs(lineOf(text, t.from) - line) - (hint !== undefined && text.slice(t.from, t.to) === hint ? 1e6 : 0);
    if (d < bestD) {
      best = t;
      bestD = d;
    }
  }
  // Without a source match, only a table starting at the same line.
  if (best && bestD > 0 && lineOf(text, best.from) !== line) return null;
  return best;
}

/** Edits for `req` on `text`, or null when the table is gone. */
export function planOnText(text: string, req: TableEditRequest): TextEdit[] | null {
  const t = locateTable(text, req.line, req.hint);
  if (!t) return null;
  const p = req.plan(text, t);
  return p ? p.edits : null;
}
