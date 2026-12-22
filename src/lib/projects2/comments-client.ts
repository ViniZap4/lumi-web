// Comment writes (docs/SPEC-QUADRO-VIVO.md §10.2): every `comment.*` op
// goes to the executor, because the author comes from the server session
// (never from args or text). Offline on a bound book a new comment or a
// reply is kept as Pendente (per device and account, with its idempotency
// key; lib/conv-local.ts, wiped with the replicas) and sent on reconnect
// through that same account only (§10.2 "Live sessions").

import { isNetworkError, ops } from '../api.ts';
import { ulid } from '../ops-wire.ts';
import { offline } from '../offline.svelte.ts';
import { addPending, dropPending, failPending, pendingIn, pendingOf, type PendingComment } from '../conv-local.ts';
import { refused, refusedCode } from '../refusal.ts';
import { serverText } from '../dates/server-text.ts';
import { toasts } from '../toasts.svelte.ts';
import { plural } from '../i18n/core.svelte.ts';
import tq from '../i18n/catalog/quadro.ts';
import type { ApiError } from '../types.ts';

export type { PendingComment };

/** The account scope a note's comments are kept under (null: memory only). */
const scopeOf = (vault: string): string | null => offline.scopeForVault(vault);

/** The Pendente comments of a note, for the account that holds its book now. */
export function pendingFor(vault: string, note: string): PendingComment[] {
  return pendingOf(scopeOf(vault), vault, note);
}

export type CommentWrite = { ok: true; changeset?: string; result?: unknown } | { ok: false; offline?: boolean; pending?: boolean; message?: string };

/** One `comment.*` op on a note, through the executor. */
export async function commentOp(vault: string, note: string, op: string, args: Record<string, unknown>, key = ulid()): Promise<CommentWrite> {
  try {
    const r = await ops(vault, [{ op, note, args }], { key });
    const res = r.results[0];
    if (!res?.ok) return { ok: false, message: res?.error?.message_pt };
    return { ok: true, changeset: r.changeset_id, result: res.result };
  } catch (e) {
    if (isNetworkError(e)) {
      if (op === 'comment.add' || op === 'comment.reply') {
        addPending(scopeOf(vault), vault, note, { key, op, args: args as PendingComment['args'], at: Date.now() });
        return { ok: false, offline: true, pending: true };
      }
      return { ok: false, offline: true };
    }
    return { ok: false, message: (e as Error).message };
  }
}

const flushing = new Set<string>();
/** Sends the Pendente comments of one book's account, oldest first, each
 *  with its own key. Only entries kept under the scope that holds the book
 *  now: another account's (or a signed-out one's) are never sent. One goes
 *  away only when the server took it; one it refused stays with the reason
 *  (the sheet offers to try again, copy or discard); any other answer stops
 *  here and the rest waits for the next flush. */
export async function flushPendingComments(vault: string): Promise<number> {
  const scope = scopeOf(vault);
  const run = `${scope}|${vault}`;
  if (scope == null || flushing.has(run)) return 0;
  flushing.add(run);
  let sent = 0;
  let turned = 0;
  try {
    for (const p of pendingIn(scope, vault).sort((a, b) => a.at - b.at)) {
      if (scopeOf(vault) !== scope) break;
      // Asked again: another tab may have sent it, or someone discarded it.
      if (!pendingOf(scope, vault, p.note).some((x) => x.key === p.key && !x.error)) continue;
      let error: string;
      try {
        const r = (await ops(vault, [{ op: p.op, note: p.note, args: p.args }], { key: p.key })).results[0];
        if (r?.ok) {
          dropPending(scope, vault, p.note, p.key);
          sent++;
          continue;
        }
        if (!refusedCode(r?.error?.code)) break;
        error = serverText(r?.error?.message_pt, tq.comments.failed);
      } catch (e) {
        if (!refused(e)) break;
        error = serverText((e as ApiError).body.message_pt, tq.comments.failed);
      }
      failPending(scope, vault, p.note, p.key, error);
      turned++;
    }
  } finally {
    flushing.delete(run);
  }
  if (turned) toasts.push(plural(tq.comments.refused, turned), 'warn');
  return sent;
}

/** "Tentar de novo" on a refused comment: the same request, same key. */
export async function retryPendingComment(vault: string, note: string, key: string): Promise<number> {
  failPending(scopeOf(vault), vault, note, key, undefined);
  return flushPendingComments(vault);
}
