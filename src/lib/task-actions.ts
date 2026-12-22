// Task cancel and the recurrence editor on a task (SPEC-QUADRO-VIVO §9.2,
// §9.3) for the editor (`Space t c`, `Space t r` at the caret) and the
// reader (`X` and `Space t r` on a focused marker). Lazy chunk: loaded on
// the first such key, never by the editor or reader boot.
//
// Cancel sets the registry's first CANCELLED, or on a cancelled task its
// first TODO (the modifier stays; stamps come from `task.setStatus`).
// Repeat opens the rule editor and writes one canonical rule with
// `date.set` (and the due date it asks for) — one transaction in a live
// session, one executor request (one changeset, one undo) headless.

import { runOp } from './ops/run.ts';
import { scanMarkdown, isTask, lineAddrOf } from './ops/markdown-ops.ts';
import { statusSetOf, type TaskStatus } from '@lumi/lfm/status';
import { diffEdits } from './text-diff.ts';
import { taskAtPlace, type TaskPlace } from './markdown.ts';
import { lineDates, planRecurrence } from './recurrence/task-write.ts';
import { openRecurrenceEditor } from './recurrence/open.ts';
import { localDay } from './overdue.ts';
import { ops as opsCall, isNetworkError } from './api.ts';
import { applyAsOp, editorPool } from './editor-boot.ts';
import type { EditorSession } from './editor-session.svelte.ts';

export interface TaskEdit {
  from: number;
  to: number;
  insert: string;
}

/** The symbol `X` writes on a task whose marker is `sym`. */
export function cancelSymbol(sym: string, list: readonly TaskStatus[] | null | undefined): string {
  const set = statusSetOf(list);
  const all = list && list.length ? list : null;
  const first = (type: string, dflt: string) => all?.find((s) => s.type === type)?.symbol ?? dflt;
  return set.of(sym).type === 'CANCELLED' ? first('TODO', ' ') : first('CANCELLED', '-');
}

/** The task line holding offset `at` (its address and text), or null. */
export function taskAt(text: string, at: number): { addr: unknown; start: number; end: number; line: string; symbol: string } | null {
  const ls = scanMarkdown(text);
  for (let i = 0; i < ls.length; i++) {
    const l = ls[i];
    if (at >= l.start && at <= l.cEnd) {
      if (!isTask(l)) return null;
      const line = text.slice(l.start, l.cEnd);
      const sym = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[(.)/.exec(line)?.[1] ?? ' ';
      return { addr: lineAddrOf(ls, i, isTask), start: l.start, end: l.cEnd, line, symbol: sym };
    }
  }
  return null;
}

type Ctx = { kind: 'markdown'; today: string; task_statuses?: TaskStatus[] | null };

/** Cancel / reopen the task at `at`: the planned edits, or an error code. */
export function planCancel(text: string, at: number, ctx: Ctx): { edits: TaskEdit[]; cancelled: boolean } | 'not_task' | 'failed' {
  const t = taskAt(text, at);
  if (!t) return 'not_task';
  const symbol = cancelSymbol(t.symbol, ctx.task_statuses);
  const r = runOp('task.setStatus', text, { task: t.addr, symbol }, ctx);
  if (!r.ok) return 'failed';
  return { edits: r.out.edits as TaskEdit[], cancelled: statusSetOf(ctx.task_statuses).of(symbol).type === 'CANCELLED' };
}

/** Where the task at `at` of `was` is in `now`: there while nothing up to its
 *  end changed, or at the one task that reads the same. Null: it is gone, or
 *  two read the same and one may stand where the other was. */
export function followAt(was: string, now: string, at: number): number | null {
  const t = taskAt(was, at);
  if (!t) return null;
  if (now.slice(0, t.end) === was.slice(0, t.end) && taskAt(now, at)?.line === t.line) return at;
  const same = (s: string) => scanMarkdown(s).filter((l) => isTask(l) && s.slice(l.start, l.cEnd) === t.line);
  const here = same(now);
  return here.length === 1 && same(was).length === 1 ? here[0].start : null;
}

/** Opens the editor for the task at `at` and plans its write; `again` plans
 *  it on the text as it is by then. */
export async function askRecurrence(text: string, at: number, ctx: Ctx, anchor: HTMLElement | DOMRect | null): Promise<{ edits: TaskEdit[]; calls: { op: string; args: unknown }[]; rule: string | null; again: (now: string) => TaskEdit[] | 'gone' | 'failed' } | 'not_task' | 'cancelled' | 'failed'> {
  const t = taskAt(text, at);
  if (!t) return 'not_task';
  const d = lineDates(t.line);
  const r = await openRecurrenceEditor({ current: d.current, due: d.due, today: ctx.today, anchor });
  if (!r) return 'cancelled';
  const plan = planRecurrence(text, t.addr, r, ctx);
  if (!plan) return 'failed';
  const again = (now: string) => {
    const to = followAt(text, now, at);
    const task = to == null ? null : taskAt(now, to);
    if (!task) return 'gone';
    const p = planRecurrence(now, task.addr, r, ctx);
    return p ? diffEdits(now, p.text) : 'failed';
  };
  return { edits: diffEdits(text, plan.text), calls: plan.calls, rule: r.recurrence, again };
}

// ---- the editor: the live session at the caret -------------------------------------

export function cancelInSession(s: EditorSession, at: number, ctx: Ctx): ReturnType<typeof planCancel> {
  const r = planCancel(s.ytext.toString(), at, ctx);
  if (typeof r !== 'string' && r.edits.length) applyAsOp(s, r.edits);
  return r;
}

export async function recurrenceInSession(s: EditorSession, at: number, ctx: Ctx, anchor: HTMLElement | DOMRect | null): Promise<Awaited<ReturnType<typeof askRecurrence>> | 'gone'> {
  const r = await askRecurrence(s.ytext.toString(), at, ctx, anchor);
  if (typeof r === 'string') return r;
  // The text may have moved while the dialog was open: planned again on the
  // session's, for that same task (its address alone may name a twin).
  const edits = r.again(s.ytext.toString());
  if (typeof edits === 'string') return edits;
  if (edits.length && s.editable && !s.isDestroyed) applyAsOp(s, edits);
  return r;
}

function applyPlanned(text: string, calls: { op: string; args: unknown }[], ctx: Ctx): string | null {
  let cur = text;
  for (const c of calls) {
    const o = runOp(c.op, cur, c.args, ctx);
    if (!o.ok) return null;
    cur = (o.out.edits as TaskEdit[]).reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), cur);
  }
  return cur;
}

// ---- the reader: a task of the rendered body ---------------------------------

export type ReaderWrite = { text: string; changesetID?: string; rule?: string | null; cancelled?: boolean } | { error: 'not_task' | 'gone' | 'failed' | 'offline' } | null;

/** `Space t r` on the reader's task drawn at `at`: a live session when one holds
 *  the note, else one executor request. null when the dialog is cancelled. */
export async function recurrenceInReader(vaultID: string, noteID: string, at: TaskPlace, body: string, ctx: Ctx, anchor: HTMLElement | null): Promise<ReaderWrite> {
  const m = taskAtPlace(body, at);
  if (!m) return { error: 'gone' };
  const r = await askRecurrence(body, m.box, ctx, anchor);
  if (r === 'cancelled') return null;
  if (typeof r === 'string') return { error: r };
  const live = editorPool.peek(vaultID, noteID);
  if (live && live.editable && !live.isDestroyed) {
    const edits = r.again(live.ytext.toString());
    if (typeof edits === 'string') return { error: edits };
    if (edits.length) applyAsOp(live, edits);
    return { text: live.ytext.toString(), rule: r.rule };
  }
  try {
    const res = await opsCall(vaultID, r.calls.map((c) => ({ op: c.op, note: noteID, args: c.args })));
    if (res.results.some((x) => !x.ok)) return { error: 'failed' };
    const text = applyPlanned(body, r.calls, ctx) ?? body;
    return { text, changesetID: res.changeset_id, rule: r.rule };
  } catch (e) {
    return { error: isNetworkError(e) ? 'offline' : 'failed' };
  }
}

export const today = (): string => localDay();

/** The reader hosts' `Space t r`: write, show the result, offer undo.
 *  `apply(text)` shows the new body; `revert()` puts the old one back. */
export async function readerRecurrence(vaultID: string, noteID: string, at: TaskPlace, body: string, box: HTMLElement, apply: (text: string) => void, revert: () => void): Promise<void> {
  const [{ taskStatuses }, { toasts }, { offerUndo }, { fmt }, { default: tt }, { default: te }] = await Promise.all([
    import('./task-statuses.svelte.ts'),
    import('./toasts.svelte.ts'),
    import('./headless-undo.ts'),
    import('./i18n/core.svelte.ts'),
    import('./i18n/catalog/templates.ts'),
    import('./i18n/catalog/editorShell.ts'),
  ]);
  const r = await recurrenceInReader(vaultID, noteID, at, body, { kind: 'markdown', today: localDay(), task_statuses: taskStatuses.ctx(vaultID) }, box);
  if (!r) return;
  if ('error' in r) {
    toasts.push(r.error === 'gone' ? te.headless.taskGone : r.error === 'not_task' ? tt.notOnTask : tt.err.recurrence, 'warn');
    return;
  }
  apply(r.text);
  const msg = r.rule ? fmt(tt.recurrenceSet, { rule: r.rule }) : tt.recurrenceCleared;
  if (r.changesetID) offerUndo(vaultID, r.changesetID, msg, revert);
  else toasts.push(msg, 'info');
}
