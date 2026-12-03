// The planner wrapper shared by run.ts (every op) and the small entry
// points that must not pull every planner into their chunk (tasks.ts in
// the editor chunk): normalise the edits, compute the inverse and the
// meta inverse, turn failures into OpError.

import { ErrInvalidArgs, FrontmatterExternal, FrontmatterInline, OpError, PlanCtx, errf, type Ctx } from './core.ts';
import { inverse, normalize } from './edits.ts';
import { metaEmpty, metaInverse } from './meta.ts';
import type { Output, Plan } from './plan.ts';

export type Planner = (text: string, raw: unknown, ctx: PlanCtx) => Plan;

export type RunResult<T> = { ok: true; out: T } | { ok: false; error: OpError };

/** A planner failure, or a planner bug surfaced as an OpError. */
export function asOpError(e: unknown): OpError {
  if (e instanceof OpError) return e;
  return new OpError('internal', e instanceof Error ? e.message : String(e));
}

export function planCtxOf(ctx: Ctx | PlanCtx): PlanCtx {
  const c = ctx instanceof PlanCtx ? ctx.copy() : new PlanCtx(ctx);
  if (c.frontmatter === '') c.frontmatter = FrontmatterExternal;
  if (c.frontmatter !== FrontmatterExternal && c.frontmatter !== FrontmatterInline) throw errf(ErrInvalidArgs, 'ctx.frontmatter must be external or inline');
  return c;
}

/** Runs one planner and builds its wire output (throws OpError). */
export function runPlanner(planner: Planner, text: string, args: unknown, ctx: Ctx | PlanCtx): Output {
  const c = planCtxOf(ctx);
  if (c.inline()) c.text = text;
  const plan = planner(text, args, c);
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

/** runPlanner that never throws. */
export function tryPlanner(planner: Planner, text: string, args: unknown, ctx: Ctx | PlanCtx): RunResult<Output> {
  try {
    return { ok: true, out: runPlanner(planner, text, args, ctx) };
  } catch (e) {
    return { ok: false, error: asOpError(e) };
  }
}
