// Task progress and overdue (docs/SPEC-QUADRO-VIVO.md §6–§7) and the
// issue-follows-its-tasks rule (§8), port of go/ops progress.go. Computed,
// never written: one shared count of done / doing / to-do tasks
// (cancelled outside the total, NON_TASK ignored, every depth, outside
// frontmatter, fenced code and [!comment] callouts).
// Vectors: vectors/quadro/progress.json, follow.json.

import { argsObj, goCompare, type FollowRule, type IssueStatus, type PlanCtx } from './core.ts';
import { commentLines } from './comments.ts';
import { datesOf } from './dates.ts';
import { FlowBlock, flowGraph } from './flow.ts';
import { isTask, lineAddrOf, needMarkdown, scanMarkdown } from './markdown-ops.ts';
import { statusSetOf, type TaskStatus } from '@lumi/lfm/status';
import type { Plan } from './plan.ts';

const dueOpenCap = 32;

/** Counts by category; total = done + doing + todo. */
export interface TaskCounts {
  done: number;
  doing: number;
  todo: number;
  canceled: number;
  total: number;
}

export const allDone = (c: TaskCounts): boolean => c.total >= 1 && c.done === c.total;

export interface ProgressNext {
  /** 1-based line of the text. */
  line: number;
  from: string;
  to: string;
}

export interface Progress extends TaskCounts {
  late: number;
  /** 1-based lines of the overdue open tasks. */
  late_lines: number[];
  /** Sorted due dates of open tasks (≤ 32). */
  due_open: string[];
  next: ProgressNext | null;
}

/** The bar's text ("2/4 · 1 fazendo"); "" when total is 0. The UI
 *  localises "fazendo"; this is the pt-BR reference. */
export function progressLabelPT(p: TaskCounts): string {
  if (p.total === 0) return '';
  let s = `${p.done}/${p.total}`;
  if (p.doing > 0) s += ` · ${p.doing} fazendo`;
  return s;
}

/** Counts the task lines of text under the registry (null = defaults);
 *  today (YYYY-MM-DD) decides `late` ('' = no overdue). */
export function taskProgress(text: string, statuses: readonly TaskStatus[] | null | undefined, today: string): Progress {
  return progressOf(text, statuses, today).p;
}

function progressOf(text: string, statuses: readonly TaskStatus[] | null | undefined, today: string): { p: Progress; lineIdx: number } {
  const set = statusSetOf(statuses ?? null);
  const p: Progress = { done: 0, doing: 0, todo: 0, canceled: 0, total: 0, late: 0, late_lines: [], due_open: [], next: null };
  let lineIdx = -1;
  const ls = scanMarkdown(text);
  const skip = text.includes('[!') ? commentLines(ls) : new Set<number>();
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (!isTask(l) || skip.has(i)) continue;
    const st = set.of(l.status);
    let open = false;
    switch (st.type) {
      case 'DONE':
        p.done++;
        break;
      case 'IN_PROGRESS':
        p.doing++;
        open = true;
        break;
      case 'CANCELLED':
        p.canceled++;
        break;
      case 'NON_TASK':
        continue;
      default:
        p.todo++;
        open = true;
    }
    if (!open) continue;
    if (!p.next) {
      p.next = { line: i + 1, from: l.status, to: st.next };
      lineIdx = i;
    }
    const due = datesOf(l.s).due;
    if (due !== '') {
      p.due_open.push(due);
      if (today !== '' && goCompare(due, today) < 0) {
        p.late++;
        p.late_lines.push(i + 1);
      }
    }
  }
  p.total = p.done + p.doing + p.todo;
  p.due_open.sort(goCompare);
  if (p.due_open.length > dueOpenCap) p.due_open = p.due_open.slice(0, dueOpenCap);
  return { p, lineIdx };
}

/** Just the counts. */
export function taskCounts(text: string, statuses: readonly TaskStatus[] | null | undefined, today = ''): TaskCounts {
  const p = taskProgress(text, statuses, today);
  return { done: p.done, doing: p.doing, todo: p.todo, canceled: p.canceled, total: p.total };
}

/** task.progress {} → {done, doing, todo, canceled, total, late, next?, due_open}. */
export function planTaskProgress(text: string, raw: unknown, ctx: PlanCtx): Plan {
  argsObj(raw, []);
  needMarkdown(ctx);
  const { p, lineIdx } = progressOf(text, ctx.taskStatuses, ctx.today());
  const res: Record<string, unknown> = { done: p.done, doing: p.doing, todo: p.todo, canceled: p.canceled, total: p.total, late: p.late, due_open: p.due_open };
  if (p.next) res.next = { line: p.next.line, from: p.next.from, to: p.next.to, task: lineAddrOf(scanMarkdown(text), lineIdx, isTask) };
  return { edits: [], result: res };
}

// ---- follow rules (§8) ----------------------------------------------------------

/** The book default {started: doing, all_done: done}. */
export function defaultFollowRule(): FollowRule {
  return { started: 'doing', all_done: 'done' };
}

/** The follow decision: a target and trigger, or '' and the reason (off,
 *  not_on_flow, no_trigger, not_forward, blocked). */
export interface FollowResult {
  to: string;
  trigger: string;
  reason: string;
}

/** Whether an issue in status follows its tasks after a gesture: the
 *  first trigger that fires (all_done, reopened, started) decides, forward
 *  only (reopened is the one backward rule), skipped under block when out
 *  of flow. rule null/false = off. */
export function followTasks(list: readonly IssueStatus[], rule: FollowRule | false | null | undefined, policy: string, status: string, before: TaskCounts, after: TaskCounts): FollowResult {
  const no = (reason: string): FollowResult => ({ to: '', trigger: '', reason });
  if (!rule) return no('off');
  const g = flowGraph(list);
  const cur = g.stage(status);
  if (cur === undefined) return no('not_on_flow');
  let trigger: string;
  let target: string | null | undefined;
  if (allDone(after)) {
    trigger = 'all_done';
    target = rule.all_done;
  } else if (g.closedDone(status) && after.done < before.done) {
    trigger = 'reopened';
    target = rule.reopened;
    if (target == null) return no('not_forward');
  } else if (after.doing + after.done >= 1) {
    trigger = 'started';
    target = rule.started;
  } else return no('no_trigger');
  if (target == null) return no('no_trigger');
  const ts = g.stage(target);
  if (ts === undefined) return no('no_trigger');
  if (trigger !== 'reopened' && ts <= cur) return no('not_forward');
  if (target === status) return no('not_forward');
  if (policy === FlowBlock && !g.inFlow(status, target)) return no('blocked');
  return { to: target, trigger, reason: '' };
}
