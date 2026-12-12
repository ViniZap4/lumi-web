// Comment writes (docs/SPEC-QUADRO-VIVO.md §10.2): every `comment.*` op
// goes to the executor, because the author comes from the server session
// (never from args or text). Offline on a bound book a new comment or a
// reply is kept as Pendente (per device and account, with its idempotency
// key; lib/conv-local.ts, wiped with the replicas) and sent on reconnect
// through that same account only (§10.2 "Live sessions").

import { isNetworkError, ops } from '../api.ts';
import { ulid } from '../ops-wire.ts';
import { offline } from '../offline.svelte.ts';
import { addPending, dropPending, pendingIn, pendingOf, type PendingComment } from '../conv-local.ts';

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

let flushing = false;
/** Sends the Pendente comments of one book's account, oldest first, each
 *  with its own key. Only entries kept under the scope that holds the book
 *  now: another account's (or a signed-out one's) are never sent. */
export async function flushPendingComments(vault: string): Promise<number> {
  const scope = scopeOf(vault);
  if (flushing || scope == null) return 0;
  flushing = true;
  let sent = 0;
  try {
    for (const p of pendingIn(scope, vault).sort((a, b) => a.at - b.at)) {
      if (scopeOf(p.vault) !== scope) continue;
      try {
        const r = await ops(p.vault, [{ op: p.op, note: p.note, args: p.args }], { key: p.key });
        if (r.results[0]?.ok || r.results[0]?.error) dropPending(scope, p.vault, p.note, p.key);
        if (r.results[0]?.ok) sent++;
      } catch (e) {
        if (isNetworkError(e)) break;
        dropPending(scope, p.vault, p.note, p.key);
      }
    }
  } finally {
    flushing = false;
  }
  return sent;
}
