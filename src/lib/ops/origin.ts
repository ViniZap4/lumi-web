// The tracked local Yjs origin of planned ops (SPEC-OPS §11): a live
// client applies an op's edits in ONE `ydoc.transact(fn, ORIGIN_OP)`,
// and the session's UndoManager tracks it, so `u` / ⌘Z undo one op as
// one step and only the user's own ops are undoable. Dependency-free so
// eager modules can name it without pulling in Yjs or the planners.

export const ORIGIN_OP = 'lumi:op';
