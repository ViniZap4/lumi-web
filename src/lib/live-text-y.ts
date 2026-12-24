// LiveText over a session's Y.Text (lazy chunk: imports yjs).
//
// Every apply() / applySeq() is ONE `doc.transact(fn, origin)` holding
// ranged delete/insert calls, right to left, against the current text
// (CRDT protocol §3.2). The origin is `lumi:op` (SPEC-OPS §11): the
// structured views write planned registry ops. Remote transactions (any
// other origin) are reported as `remote` to subscribers. The origin is
// added to the session's UndoManager so `u` / Ctrl-r undo one op (or one
// planned sequence) as one step, and only the user's own.

import * as Y from 'yjs';
import type { LiveText } from './live-text.ts';
import { assertDisjoint, sortEditsDesc, type TextEdit } from './text-diff.ts';

import { ORIGIN_OP } from './ops/origin.ts';

export { ORIGIN_OP };

type Undoer = { undo(): unknown; redo(): unknown; undoStack: unknown[]; redoStack: unknown[] };

/** One undo or redo. What it leaves is only known once it is taken (others
 *  may have written in between), so with `ok`, one that breaks the text is
 *  taken back at once and forgotten: false. */
export function undoStep(um: Undoer, text: { toString(): string }, way: 'undo' | 'redo', ok?: (text: string) => boolean): boolean {
  const was = ok ? text.toString() : '';
  um[way]();
  if (!ok || ok(text.toString()) || !ok(was)) return true;
  um[way === 'undo' ? 'redo' : 'undo']();
  um[way === 'undo' ? 'undoStack' : 'redoStack'].pop();
  return false;
}

export function yLiveText(
  ytext: Y.Text,
  opts: { origin?: unknown; undoManager?: Y.UndoManager | null; editable?: () => boolean } = {},
): LiveText {
  const origin = opts.origin ?? ORIGIN_OP;
  const um = opts.undoManager ?? null;
  um?.addTrackedOrigin(origin);
  const doc = ytext.doc!;
  const applySeq = (steps: readonly (readonly TextEdit[])[]) => {
    const live = steps.filter((s) => s.length);
    if (!live.length || (opts.editable && !opts.editable())) return;
    for (const s of live) assertDisjoint(s);
    // One board/canvas action = one undo step, however fast the next
    // one follows (and never merged with editor typing).
    um?.stopCapturing();
    doc.transact(() => {
      for (const s of live) {
        for (const e of sortEditsDesc(s)) {
          if (e.to > e.from) ytext.delete(e.from, e.to - e.from);
          if (e.insert) ytext.insert(e.from, e.insert);
        }
      }
    }, origin);
    um?.stopCapturing();
  };
  return {
    get editable() {
      return opts.editable ? opts.editable() : true;
    },
    read: () => ytext.toString(),
    apply: (edits: readonly TextEdit[]) => applySeq([edits]),
    applySeq,
    subscribe(fn) {
      const h = (_ev: Y.YTextEvent, tr: Y.Transaction) => fn(tr.origin !== origin && tr.origin !== um);
      ytext.observe(h);
      return () => ytext.unobserve(h);
    },
    anchor(index: number) {
      const rel = Y.createRelativePositionFromTypeIndex(ytext, index);
      return () => Y.createAbsolutePositionFromRelativePosition(rel, doc)?.index ?? null;
    },
    undo: um ? (ok) => undoStep(um, ytext, 'undo', ok) : undefined,
    redo: um ? (ok) => undoStep(um, ytext, 'redo', ok) : undefined,
  };
}
