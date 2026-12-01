// Small shared state between Live Preview (eager in the editor chunk)
// and the lazily loaded table grid (lib/table-live.ts), so the lazy
// module never imports live-preview.ts back.

import { Facet } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

/** Undo/redo from inside a grid cell (NoteEditor gives the session's
 *  Y.UndoManager; absent: the browser's input undo). */
export const tableGridUndo = Facet.define<(v: EditorView, redo: boolean) => boolean, ((v: EditorView, redo: boolean) => boolean) | null>({
  combine: (v) => v[0] ?? null,
});

/** A table widget's live grid (lib/table-live.ts, loaded on the first
 *  click so the editor chunk stays small). */
export interface LiveGridHandle {
  /** The widget re-rendered: patch cells, keep the cell being edited. */
  refresh(html: string, source: string): void;
  destroy(): void;
}
export const liveGrids = new WeakMap<HTMLElement, LiveGridHandle>();
