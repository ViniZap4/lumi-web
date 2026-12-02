// Canvas commits through the lumi-ops/1 planners (SPEC-OPS §7.6, §11).
//
// A CanvasOp that names its registry ops (`calls`, canvas.ts) is planned
// by the shared planner, op after op, each against the text the previous
// one left; the view applies the steps in ONE transaction
// (LiveText.applySeq, origin `lumi:op`), so a multi-node move or a
// delete of nodes plus edges is one undo step. A transform with no
// registry op (`patchEdge`: lumi-ops/1 has no canvas.edge.update) is
// committed the old way (commitCanvas, the code the Go planner ports).

import { commitCanvas, type CanvasOp } from './canvas.ts';
import { applyTextEdits, type TextEdit } from '../text-diff.ts';
import { runOp } from '../ops/run.ts';
import type { OpError } from '../ops/core.ts';

export interface CanvasCommit {
  /** Edit lists, each in the coordinates of the text the previous one left. */
  steps: TextEdit[][];
  /** The text after every step. */
  text: string;
  /** Why nothing is applied (a stale id, invalid args), else null. */
  error: OpError | null;
}

export function planCanvasCommit(current: string, op: CanvasOp): CanvasCommit {
  const calls = op.calls?.(current) ?? null;
  if (!calls) {
    const edits = commitCanvas(current, op);
    return { steps: edits.length ? [edits] : [], text: edits.length ? applyTextEdits(current, edits) : current, error: null };
  }
  const steps: TextEdit[][] = [];
  let text = current;
  for (const c of calls) {
    const r = runOp(c.op, text, c.args, { kind: 'canvas' });
    if (!r.ok) return { steps: [], text: current, error: r.error };
    if (r.out.edits.length) {
      steps.push(r.out.edits);
      text = applyTextEdits(text, r.out.edits);
    }
  }
  return { steps, text, error: null };
}
