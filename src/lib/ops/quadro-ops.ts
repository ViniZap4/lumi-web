// Quadro vivo glue in the existing planners (docs/SPEC-QUADRO-VIVO.md
// §4.1, §5, §8.3), port of go/ops quadro_ops.go: the status write of an
// issue carries its `trail` and obeys flow_policy block; task gestures on a
// `lumi: issue` note (or a note board with lumi-flow.follow) carry the
// follow step in the same plan; card.task.setStatus sets the n-th task
// line inside a card.

import { argBoolPtr, argInt, argsObj, lineAt, type IssueStatus, type PlanCtx } from './core.ts';
import { apply, normalize, type Edit } from './edits.ts';
import { cardDeleteRange, cardInsertion, commonIndent, isKanbanText, parseKanban, type Board, type Card } from './kanban.ts';
import { cardAddrIn, decodeCardAddr, laneIndexAfter, movedBody, needBoard, resolveCard, staleBoard } from './board.ts';
import { isTask, scanMarkdown, planTaskStatusChange, type MdLine } from './markdown-ops.ts';
import { currentMeta, withMeta } from './meta.ts';
import { decodeStatusArgs, statusTarget } from './status-ops.ts';
import { boardFlowOf, boardFlowRule, boardFlowStages, boardLanes } from './boardflow.ts';
import { flowMoveCheck } from './flow.ts';
import { trailRecord } from './trail.ts';
import { ctxInstant } from './instant.ts';
import { defaultFollowRule, followTasks, taskCounts, type TaskCounts } from './progress.ts';
import { Patch, closedAtPatch } from './patch.ts';
import { issueRegistry, model2, type IssueRegistry } from './projects2-parse.ts';
import type { Plan } from './plan.ts';

const trailOn = (ctx: PlanCtx) => ctx.trail == null || ctx.trail;

/** The `follow` arg every task gesture accepts (undefined = on). */
export function followArg(a: Record<string, unknown>): boolean {
  return argBoolPtr(a, 'follow') ?? true;
}

/** Completes an issue status change in pt: closed_at, the trail (when
 *  issues.trail is on and ctx.now is known) and the block policy (policy
 *  '' when the caller already decided). cur is the raw status. */
export function statusWrite(ctx: PlanCtx, policy: string, reg: IssueRegistry, meta: Record<string, unknown>, pt: Patch, cur: string, to: IssueStatus, today: string): void {
  const from = reg.status(cur)?.id ?? cur;
  if (from !== to.id) {
    const e = flowMoveCheck(reg.statuses, policy, from, to.id);
    if (e) throw e;
  }
  pt.put('status', to.id);
  closedAtPatch(pt, to.category, today);
  if (from === to.id || !trailOn(ctx)) return;
  const now = ctxInstant(ctx);
  if (now) {
    const t = trailRecord(reg.statuses, meta.trail, from, to.id, now);
    if (t) pt.put('trail', t);
  }
}

/** The follow step of a task gesture on a `lumi: issue` note of a
 *  projects.model 2 book (§8.3). */
function issueFollow(text: string, plan: Plan, ctx: PlanCtx, on: boolean): void {
  if (!on || !model2(ctx.projects) || plan.edits.length === 0) return;
  const meta = currentMeta(text, ctx) ?? {};
  if (meta.lumi !== 'issue') return;
  const reg = issueRegistry(ctx);
  const cur = typeof meta.status === 'string' ? meta.status : '';
  const id = reg.status(cur)?.id ?? cur;
  const before = taskCounts(text, ctx.taskStatuses, ctx.today());
  const after = taskCounts(apply(text, normalize(text, plan.edits)), ctx.taskStatuses, ctx.today());
  const rule = ctx.follow === null ? defaultFollowRule() : ctx.follow;
  const f = followTasks(reg.statuses, rule, ctx.flowPolicy, id, before, after);
  if (f.to === '') return;
  const st = reg.status(f.to)!;
  const pt = new Patch(meta);
  statusWrite(ctx, '', reg, meta, pt, cur, st, ctx.today());
  withMeta(text, ctx, plan, pt.meta());
  if (plan.result && typeof plan.result === 'object') (plan.result as Record<string, unknown>).follow = { from: id, to: f.to, trigger: f.trigger };
}

/** The indexes of the task lines inside card c (its first line excluded). */
function cardTaskLines(ls: MdLine[], c: Card): number[] {
  const out: number[] = [];
  ls.forEach((l, i) => {
    if (l.start > c.start && l.start < c.end && isTask(l)) out.push(i);
  });
  return out;
}

function dedentCard(s: string): string {
  const lines = s.split('\n');
  const ind = commonIndent(lines);
  return lines.map((l) => (l.startsWith(ind) ? l.slice(ind.length) : l)).join('\n');
}

/** A card's own continuation tasks. */
export function cardTaskCounts(b: Board, c: Card, ctx: PlanCtx): TaskCounts {
  const { next } = lineAt(b.text, c.start);
  if (next >= c.end) return { done: 0, doing: 0, todo: 0, canceled: 0, total: 0 };
  return taskCounts(dedentCard(b.text.slice(next, c.end)), ctx.taskStatuses, ctx.today());
}

/** gesture + card.move when the board's lumi-flow.follow fires on the
 *  card's own tasks (§8.1). es are the gesture's edits (inside the card). */
function boardFollow(text: string, b: Board, c: Card, es: Edit[], res: Record<string, unknown>, ctx: PlanCtx, on: boolean): Edit[] {
  if (!on || es.length === 0) return es;
  const f = boardFlowOf(text, b, ctx);
  const rule = boardFlowRule(f);
  if (!f || !rule) return es;
  const [df, dt] = cardDeleteRange(b, c);
  for (const e of es) if (e.from < c.start || e.to > dt) return es;
  const { lanes, complete } = boardLanes(b);
  const after = apply(text, normalize(text, es));
  const b2 = parseKanban(after);
  if (c.lane >= b2.lanes.length || c.index >= b2.lanes[c.lane].cards.length) return es;
  const c2 = b2.lanes[c.lane].cards[c.index];
  const before = cardTaskCounts(b, c, ctx);
  const now = cardTaskCounts(b2, c2, ctx);
  const from = b.lanes[c.lane].title;
  const fr = followTasks(boardFlowStages(f, lanes, complete), rule, f.policy ?? '', from, before, now);
  if (fr.to === '') return es;
  const dest = b.lanes.find((l) => l.title === fr.to);
  if (!dest) return es;
  const idx = laneIndexAfter(dest, 1 << 30, c);
  const ins = cardInsertion(b, dest, idx, c);
  const body = movedBody(b2, c2, b2.lanes[c.lane], b2.lanes[dest.index], ctx);
  res.follow = { from, to: fr.to, trigger: fr.trigger };
  const out: Edit[] = [
    { from: df, to: dt, insert: '' },
    { from: ins.at, to: ins.at, insert: ins.before + body + ins.after },
  ];
  res.card = cardAddrIn(apply(text, normalize(text, out)), dest.title, dest.index, idx);
  return out;
}

/** card.task.setStatus {card, n, symbol? | cycle?, modifier?, follow?}. */
export function planCardTaskSetStatus(text: string, raw: unknown, ctx: PlanCtx): Plan {
  const a = argsObj(raw, ['card', 'n', 'symbol', 'cycle', 'modifier', 'follow']);
  const addr = decodeCardAddr(a.card);
  const n = argInt(a, 'n');
  const sa = decodeStatusArgs(a);
  const on = followArg(a);
  const b = needBoard(text, ctx);
  const c = resolveCard(b, ctx, addr);
  const ls = scanMarkdown(text);
  const tasks = cardTaskLines(ls, c);
  if (n < 0 || n >= tasks.length) throw staleBoard(b, ctx, `the card has ${tasks.length} task lines (n=${n})`);
  const i = tasks[n];
  const { sym, mod } = statusTarget(sa, ctx.statuses(), ls[i].status);
  const plan = planTaskStatusChange(text, ls, i, sym, mod, ctx);
  const res = (plan.result as Record<string, unknown>) ?? {};
  delete res.task;
  res.n = n;
  if (!('card' in res)) res.card = cardAddrIn(apply(text, normalize(text, plan.edits)), b.lanes[c.lane].title, c.lane, c.index);
  plan.edits = boardFollow(text, b, c, plan.edits, res, ctx, on);
  plan.result = res;
  return plan;
}

/** A task gesture's follow step: the issue's status on a `lumi: issue`
 *  note, or the card move when the task lies inside a card of a board
 *  with lumi-flow.follow. */
export function withTaskFollow(text: string, ls: MdLine[], i: number, ctx: PlanCtx, on: boolean, plan: Plan): Plan {
  if (ctx.kind === 'board' || isKanbanText(text)) {
    const b = parseKanban(text);
    for (const l of b.lanes) {
      for (const c of l.cards) {
        if (ls[i].start > c.start && ls[i].start < c.end) {
          const res = (plan.result as Record<string, unknown>) ?? {};
          plan.edits = boardFollow(text, b, c, plan.edits, res, ctx, on);
          plan.result = res;
          return plan;
        }
      }
    }
    return plan;
  }
  issueFollow(text, plan, ctx, on);
  return plan;
}

/** The follow step of card.toggle / card.setStatus. */
export function withCardFollow(text: string, b: Board, c: Card, ctx: PlanCtx, on: boolean, plan: Plan): Plan {
  const res = plan.result as Record<string, unknown> | undefined;
  if (!res) return plan;
  plan.edits = boardFollow(text, b, c, plan.edits, res, ctx, on);
  return plan;
}
