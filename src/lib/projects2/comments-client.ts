// Comment writes (docs/SPEC-QUADRO-VIVO.md §10.2): every `comment.*` op
// goes to the executor, because the author comes from the server session
// (never from args or text). Offline on a bound book a new comment or a
// reply is kept as Pendente (per device and account, with its idempotency
// key; lib/conv-local.ts, wiped with the replicas) and sent on reconnect
// through that same account only (§10.2 "Live sessions").

import { isNetworkError, ops } from '../api.ts';
import { ulid, type OpCallWire, type OpResultWire } from '../ops-wire.ts';
import { offline } from '../offline.svelte.ts';
import { addPending, dropPending, markPending, pendingIn, pendingOf, type PendingComment } from '../conv-local.ts';
import { refused, refusedCode } from '../refusal.ts';
import { serverText } from '../dates/server-text.ts';
import { toasts } from '../toasts.svelte.ts';
import { plural } from '../i18n/core.svelte.ts';
import tq from '../i18n/catalog/quadro.ts';
import { ApiError } from '../types.ts';
import type { CommentList } from '../ops/comments.ts';

export type { PendingComment };

/** The account scope a note's comments are kept under (null: memory only). */
const scopeOf = (vault: string): string | null => offline.scopeForVault(vault);

/** The Pendente comments of a note, for the account that holds its book now. */
export function pendingFor(vault: string, note: string): PendingComment[] {
  return pendingOf(scopeOf(vault), vault, note);
}

/** A request that hangs must not hold the others: no answer in time is "not
 *  now", like no connection. */
export const ANSWER_MS = 30_000;
/** The comments known to be some entry's own (`book|note|id`): posted from
 *  this tab, or found by `look`. None of them answers for another entry. */
const taken = new Set<string>();
/** One op, its result or a throw: ApiError when the server refused it. */
async function run(vault: string, call: OpCallWire, key?: string): Promise<{ result: OpResultWire; changeset?: string }> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    const r = await ops(vault, [call], { key, signal: stop.signal });
    const result = r.results[0];
    if (!result?.ok) throw new ApiError(refusedCode(result?.error?.code) ? 422 : 503, { error: result?.error?.code ?? 'internal', message_pt: result?.error?.message_pt });
    const id = (result.result as { id?: string } | null | undefined)?.id;
    if (id && (call.op === 'comment.add' || call.op === 'comment.reply')) taken.add(`${vault}|${call.note}|${id}`);
    return { result, changeset: r.changeset_id };
  } finally {
    clearTimeout(timer);
  }
}
const why = (e: unknown): string => serverText(e instanceof ApiError ? e.body.message_pt : null, tq.comments.failed);

/** `tabOnly`: kept, but this device could not store it. */
export type CommentWrite = { ok: true; changeset?: string; result?: unknown } | { ok: false; pending?: boolean; tabOnly?: boolean; message?: string };

/** One `comment.*` op on a note, through the executor. It is written by the
 *  account that holds the book as it leaves: kept for later only while that
 *  is still so, or another account would send it as its own. A new comment
 *  the server did not refuse may have arrived all the same (the answer was
 *  lost), so it is kept with the key it went out with: the server answers a
 *  second one with the first result. */
export async function commentOp(vault: string, note: string, op: string, args: Record<string, unknown>, key = ulid()): Promise<CommentWrite> {
  const scope = scopeOf(vault);
  const at = Date.now();
  try {
    const r = await run(vault, { op, note, args }, key);
    return { ok: true, changeset: r.changeset, result: r.result.result };
  } catch (e) {
    const no: CommentWrite = { ok: false, message: isNetworkError(e) ? undefined : why(e) };
    if (refused(e) || (op !== 'comment.add' && op !== 'comment.reply') || scope == null) return no;
    const now = scopeOf(vault);
    if (now !== scope) return { ok: false, message: now ? tq.comments.moved : tq.comments.left };
    const kept = addPending(scope, vault, note, { key, op, args: args as PendingComment['args'], at });
    return { ok: false, pending: true, tabOnly: !kept };
  }
}

/** The server forgets a key 24 h after it first saw it. */
const KEY_LIFE_MS = 23 * 3600 * 1000;
/** The key says nothing any more: is this comment in the note already? */
async function look(scope: string, vault: string, p: PendingComment & { note: string }): Promise<'yes' | 'no' | 'maybe'> {
  const [{ arrived }, r] = await Promise.all([import('./comment-arrived.ts'), run(vault, { op: 'comment.list', note: p.note, args: {} })]);
  return arrived(r.result.result as CommentList, scope, vault, p, taken);
}

const flushing = new Map<string, Promise<number>>();
/** Sends the Pendente comments of one book's account, oldest first, each
 *  with its own key. Only entries kept under the scope that holds the book
 *  now: another account's (or a signed-out one's) are never sent. One goes
 *  away only when the server took it; one it refused stays with the reason
 *  (the sheet offers to try again, copy or discard); any other answer stops
 *  here and the rest waits for the next flush. */
export function flushPendingComments(vault: string): Promise<number> {
  const scope = scopeOf(vault);
  if (scope == null) return Promise.resolve(0);
  const id = `${scope}|${vault}`;
  // One at a time: whoever asks meanwhile gets the same answer.
  const now = flushing.get(id) ?? sendAll(scope, vault).finally(() => flushing.delete(id));
  flushing.set(id, now);
  return now;
}

/** Every book of an account, whatever is on screen (lib/sync.svelte.ts). */
export async function flushAccountComments(scope: string): Promise<void> {
  const vaults = new Set(pendingIn(scope).map((p) => p.vault));
  await Promise.all([...vaults].filter((v) => scopeOf(v) === scope).map(flushPendingComments));
}

async function sendAll(scope: string, vault: string): Promise<number> {
  let sent = 0;
  let turned = 0;
  const tried = new Set<string>();
  while (scopeOf(vault) === scope) {
    // The list is read again for each: another tab may have sent one, its
    // author discarded one or wrote another while the last was on its way.
    const [p] = pendingIn(scope, vault).filter((x) => !x.error && !tried.has(x.key)).sort((a, b) => a.at - b.at);
    if (!p) break;
    tried.add(p.key);
    try {
      const there = !p.sure && Math.abs(Date.now() - p.at) > KEY_LIFE_MS ? await look(scope, vault, p) : 'no';
      if (scopeOf(vault) !== scope) break;
      if (there === 'maybe') {
        markPending(scope, vault, p.note, p.key, { error: tq.comments.maybe, maybe: true });
        turned++;
        continue;
      }
      if (there === 'no') await run(vault, { op: p.op, note: p.note, args: p.args }, p.key);
      dropPending(scope, vault, p.note, p.key);
      sent++;
    } catch (e) {
      if (!refused(e)) break;
      markPending(scope, vault, p.note, p.key, { error: why(e) });
      turned++;
    }
  }
  if (turned) toasts.push(plural(tq.comments.refused, turned), 'warn');
  // An open conversation line reads the note again.
  if (sent) window.dispatchEvent(new CustomEvent('lumi:comments', { detail: { vault, sent } }));
  return sent;
}

/** "Tentar de novo" on a comment its author had to decide about: the same
 *  request, same key, and no more questions (a refused one never arrived; a
 *  `maybe` one they have read). A run on its way may have tried it already:
 *  this one goes after it. */
export async function retryPendingComment(vault: string, note: string, key: string): Promise<number> {
  const scope = scopeOf(vault);
  const sure = pendingOf(scope, vault, note).some((p) => p.key === key && (!!p.error || p.sure));
  markPending(scope, vault, note, key, sure ? { sure } : {});
  await flushing.get(`${scope}|${vault}`);
  return flushPendingComments(vault);
}
