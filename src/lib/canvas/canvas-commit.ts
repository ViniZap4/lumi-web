// Canvas commits through the lumi-ops/1 planners (SPEC-OPS §7.6, §11).
//
// A CanvasOp that names its registry ops (`calls`, canvas.ts) is planned
// by the shared planner, op after op, each against the text the previous
// one left; the view applies the steps in ONE transaction
// (LiveText.applySeq, origin `lumi:op`), so a multi-node move or a
// delete of nodes plus edges is one undo step. A transform with no
// registry op (`patchEdge`: lumi-ops/1 has no canvas.edge.update) is
// committed the old way (commitCanvas, the code the Go planner ports).
//
// A file that is not in lumi's layout keeps its own (keep-layout.ts): the
// ops are planned on the same JSON in lumi's layout, their edits written
// where they belong in the file.

import { commitCanvas, type CanvasOp } from './canvas.ts';
import { applyTextEdits, type TextEdit } from '../text-diff.ts';
import { runOp } from '../ops/run.ts';
import { KeptLayout } from './keep-layout.ts';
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
  const kept = KeptLayout.of(current);
  if (kept) {
    const plan = planOn(kept.plain, op);
    if (plan.error) return { steps: [], text: current, error: plan.error };
    if (!plan.steps.length) return { steps: [], text: current, error: null };
    const steps: TextEdit[][] = kept.first.length ? [kept.first] : [];
    let text = applyTextEdits(current, kept.first);
    for (const s of plan.steps) {
      const edits = kept.move(s);
      if (!edits) return planOn(current, op);
      if (!edits.length) continue;
      steps.push(edits);
      text = applyTextEdits(text, edits);
    }
    return { steps, text, error: null };
  }
  return planOn(current, op);
}

function planOn(current: string, op: CanvasOp): CanvasCommit {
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
