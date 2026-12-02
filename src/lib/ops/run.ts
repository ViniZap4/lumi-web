// Planner dispatch (port of go/ops run.go): runOp plans a single-note op,
// runMulti a multi-note op. Both normalise the edits, compute the
// inverse and the meta inverse, and turn failures into OpError.

import { ErrInvalidArgs, ErrUnknownOp, FrontmatterExternal, FrontmatterInline, OpError, PlanCtx, errf, type Ctx } from './core.ts';
import { apply, inverse, normalize } from './edits.ts';
import { metaEmpty, metaInverse } from './meta.ts';
import {
  planNoteAppend,
  planNoteEdit,
  planNoteMetaSet,
  planNoteOutline,
  planNoteRead,
  planOutlineAdd,
  planOutlineIndent,
  planOutlineMove,
  planTaskAdd,
  planTaskDelete,
  planTaskEdit,
  planTaskToggle,
} from './markdown.ts';
import {
  planBoardRead,
  planCardAdd,
  planCardArchive,
  planCardDelete,
  planCardEdit,
  planCardMove,
  planCardSetMeta,
  planCardToggle,
  planLaneAdd,
  planLaneDelete,
  planLaneMove,
  planLaneRename,
  planLaneSetWip,
} from './board.ts';
import {
  planCanvasEdgeAdd,
  planCanvasEdgeRemove,
  planCanvasGroup,
  planCanvasLayout,
  planCanvasNodeAdd,
  planCanvasNodeRemove,
  planCanvasNodeUpdate,
  planCanvasRead,
} from './canvas.ts';
import { multiPlanners, planSprintStatus } from './multi.ts';
import type { MultiIn, MultiOutput, Output, Plan, Step } from './plan.ts';

type Planner = (text: string, raw: unknown, ctx: PlanCtx) => Plan;

/** Single-note planners, by registry name. */
const planners: Record<string, Planner> = {
  'note.read': planNoteRead,
  'note.outline': planNoteOutline,
  'note.append': planNoteAppend,
  'note.edit': planNoteEdit,
  'note.meta.set': planNoteMetaSet,
  'task.toggle': planTaskToggle,
  'task.add': planTaskAdd,
  'task.edit': planTaskEdit,
  'task.delete': planTaskDelete,
  'board.read': planBoardRead,
  'card.add': planCardAdd,
  'card.edit': planCardEdit,
  'card.toggle': planCardToggle,
  'card.move': planCardMove,
  'card.delete': planCardDelete,
  'card.archive': planCardArchive,
  'card.setMeta': planCardSetMeta,
  'lane.add': planLaneAdd,
  'lane.rename': planLaneRename,
  'lane.move': planLaneMove,
  'lane.delete': planLaneDelete,
  'lane.setWip': planLaneSetWip,
  'sprint.status': planSprintStatus,
  'canvas.read': planCanvasRead,
  'canvas.node.add': planCanvasNodeAdd,
  'canvas.node.update': planCanvasNodeUpdate,
  'canvas.node.remove': planCanvasNodeRemove,
  'canvas.edge.add': planCanvasEdgeAdd,
  'canvas.edge.remove': planCanvasEdgeRemove,
  'canvas.group': planCanvasGroup,
  'canvas.layout': planCanvasLayout,
  'outline.add': planOutlineAdd,
  'outline.indent': (t, r, c) => planOutlineIndent(t, r, c, false),
  'outline.outdent': (t, r, c) => planOutlineIndent(t, r, c, true),
  'outline.move': planOutlineMove,
};

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Every op this package plans, sorted. */
export function plannerNames(): { single: string[]; multi: string[] } {
  return { single: Object.keys(planners).sort(), multi: Object.keys(multiPlanners).sort() };
}

export function isMulti(name: string): boolean {
  return has(multiPlanners, name);
}

export function isPlanned(name: string): boolean {
  return has(planners, name) || has(multiPlanners, name);
}

/** A planner failure, or a planner bug surfaced as an OpError. */
function asOpError(e: unknown): OpError {
  if (e instanceof OpError) return e;
  return new OpError('internal', e instanceof Error ? e.message : String(e));
}

function checkMode(ctx: PlanCtx): void {
  if (ctx.frontmatter === '') ctx.frontmatter = FrontmatterExternal;
  if (ctx.frontmatter !== FrontmatterExternal && ctx.frontmatter !== FrontmatterInline) throw errf(ErrInvalidArgs, 'ctx.frontmatter must be external or inline');
}

export type RunResult<T> = { ok: true; out: T } | { ok: false; error: OpError };

/** Plans a single-note op against text. Never throws. */
export function runOp(name: string, text: string, args: unknown, ctx: Ctx | PlanCtx = {}): RunResult<Output> {
  try {
    return { ok: true, out: runOpOrThrow(name, text, args, ctx) };
  } catch (e) {
    return { ok: false, error: asOpError(e) };
  }
}

/** runOp that throws its OpError. */
export function runOpOrThrow(name: string, text: string, args: unknown, ctx: Ctx | PlanCtx = {}): Output {
  if (!has(planners, name)) throw errf(ErrUnknownOp, `unknown op "${name}"`);
  const c = ctx instanceof PlanCtx ? ctx.copy() : new PlanCtx(ctx);
  checkMode(c);
  const plan = planners[name](text, args, c);
  let es;
  try {
    es = normalize(text, plan.edits);
  } catch (e) {
    throw new OpError('internal', `planner produced bad edits: ${(e as Error).message}`);
  }
  const out: Output = { edits: es, inverse: inverse(text, es) };
  if (plan.result !== undefined) out.result = plan.result;
  if (plan.meta && !metaEmpty(plan.meta)) {
    out.meta = plan.meta;
    out.meta_inverse = metaInverse(c.meta, plan.meta);
  }
  return out;
}

/** Plans a multi-note op. Never throws. */
export function runMulti(name: string, input: MultiIn, args: unknown, ctx: Ctx | PlanCtx = {}): RunResult<MultiOutput> {
  try {
    if (!has(multiPlanners, name)) throw errf(ErrUnknownOp, `unknown op "${name}"`);
    const c = ctx instanceof PlanCtx ? ctx.copy() : new PlanCtx(ctx);
    if (c.frontmatter === '') c.frontmatter = FrontmatterExternal;
    const inp = { notes: input.notes ?? {}, paths: input.paths ?? [] };
    const { steps, result } = multiPlanners[name](inp, args, c);
    const out: MultiOutput = { steps: [] };
    if (result !== undefined && result !== null) out.result = result;
    for (const s of steps) {
      let es;
      try {
        es = normalize(s.text, s.edits);
      } catch (e) {
        throw new OpError('internal', `planner produced bad edits for ${s.note}: ${(e as Error).message}`);
      }
      const st: Step = { note: s.note, edits: es, inverse: inverse(s.text, es) };
      if (s.create) st.create = true;
      if (s.kind) st.kind = s.kind;
      if (s.meta && !metaEmpty(s.meta)) {
        st.meta = s.meta;
        if (!s.create) st.meta_inverse = metaInverse(s.cur ?? inp.notes[s.note]?.meta ?? null, s.meta);
      }
      out.steps.push(st);
    }
    return { ok: true, out };
  } catch (e) {
    return { ok: false, error: asOpError(e) };
  }
}

/** Applies an op's planned edits to text (tests, previews). */
export function applyOutput(text: string, out: Output): string {
  return apply(text, out.edits);
}
