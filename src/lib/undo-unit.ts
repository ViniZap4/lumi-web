// An explicit undo unit for a transaction (lib/editor-undo.ts). Edits
// that carry the same unit object group into one undo step whatever
// the vim mode or timing: one cell edited on the table grid is one
// step; each table gesture (Tab + re-align, a row move, a sort) brings
// a fresh object and is a step of its own.

import { Annotation } from '@codemirror/state';

export const undoUnit = Annotation.define<object>();
