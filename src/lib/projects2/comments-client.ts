// Comment writes (docs/SPEC-QUADRO-VIVO.md §10.2): every `comment.*` op
// goes to the executor, because the author comes from the server session
// (never from args or text). Offline on a bound book a new comment or a
// reply is kept as Pendente (per device and account, with its idempotency
// key; lib/conv-local.ts, wiped with the replicas) and sent on reconnect
// through that same account only (§10.2 "Live sessions").

import { inTime, isNetworkError, ops } from '../api.ts';
import { ulid, type OpCallWire, type OpResultWire } from '../ops-wire.ts';
import { offline } from '../offline.svelte.ts';
import { books } from '../books.svelte.ts';
import { addPending, dropPending, markPending, pendingIn, pendingOf, type PendingComment } from '../conv-local.ts';
import { takeID } from '../conv-ids.ts';
import { neverRan, refused, refusedCode } from '../refusal.ts';
import { again, going, leaves, notSent, reach, sayWaiting, sendEach } from '../send-waiting.ts';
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

/** One op, its result or a throw: ApiError when the server refused it. */
async function run(vault: string, call: OpCallWire, key?: string): Promise<{ result: OpResultWire; changeset?: string }> {
  const r = await inTime((signal) => ops(vault, [call], { key, signal }));
  const result = r.results?.[0];
  // No result at all: not lumi's answer (a proxy's page is a 200 too).
  if (!result) throw new ApiError(200, { error: 'unknown' });
  if (!result.ok) throw Object.assign(new ApiError(refusedCode(result.error?.code) ? 422 : 503, { error: result.error?.code ?? 'internal', message_pt: result.error?.message_pt }), { replay: r.replay });
  return { result, changeset: r.changeset_id };
}
/** A waiting comment, sent: its id is known to be its own before it goes. */
async function post(scope: string, vault: string, note: string, p: Pick<PendingComment, 'key' | 'op' | 'args'>) {
  await reach(vault);
  // The request goes as whoever holds the book now.
  if (scopeOf(vault) !== scope) throw notSent();
  const r = await run(vault, { op: p.op, note, args: p.args }, p.key);
  const id = (r.result.result as { id?: string } | null | undefined)?.id;
  if (id) takeID(scope, vault, note, id, p.key);
  return r;
}
const why = (e: unknown): string => serverText(e instanceof ApiError ? e.body.message_pt : null, tq.comments.failed);

/** `pending`: kept (refused, when there is a `message`). `tabOnly`: this
 *  device could not store it. */
export type CommentWrite = { ok: true; changeset?: string; result?: unknown } | { ok: false; pending?: boolean; tabOnly?: boolean; message?: string };

/** One `comment.*` op on a note, through the executor. A new comment or a
 *  reply is kept before it goes, under the account that holds the book now
 *  (never another one) and with the key it goes out with: an answer that is
 *  lost, a tab that closes or a book that changes account on the way cost
 *  nothing, and the server answers a second one with the first result.
 *  `there`: whoever wrote it still shows the text, and takes a refusal. */
export async function commentOp(vault: string, note: string, op: string, args: Record<string, unknown>, key = ulid(), there: () => boolean = () => true): Promise<CommentWrite> {
  const scope = scopeOf(vault);
  const no = (e: unknown): CommentWrite => ({ ok: false, message: isNetworkError(e) ? undefined : why(e) });
  if ((op !== 'comment.add' && op !== 'comment.reply') || scope == null || books.isGone(vault)) {
    try {
      const r = await run(vault, { op, note, args }, key);
      return { ok: true, changeset: r.changeset, result: r.result.result };
    } catch (e) {
      return no(e);
    }
  }
  const p: PendingComment = { key, op, args: args as PendingComment['args'], at: Date.now(), out: leaves() };
  going.add(key);
  const kept = addPending(scope, vault, note, p);
  try {
    const r = await post(scope, vault, note, p);
    going.delete(key);
    dropPending(scope, vault, note, key);
    return { ok: true, changeset: r.changeset, result: r.result.result };
  } catch (e) {
    going.delete(key);
    const out = neverRan(e) ? { out: 0 } : {};
    const turned = refused(e);
    if (turned && neverRan(e) && there()) {
      dropPending(scope, vault, note, key);
      return no(e);
    }
    // Refused with nobody to take the text back, or after a try that may
    // have arrived: it stays, with its key and the reason.
    markPending(scope, vault, note, key, turned ? { ...out, error: why(e) } : out);
    if (turned && !there()) return no(e);
    if (!pendingOf(scope, vault, note).some((x) => x.key === key)) return { ok: false, message: tq.comments.left };
    const now = scopeOf(vault);
    if (now !== scope) return { ok: false, message: now ? tq.comments.moved : tq.comments.left };
    return { ok: false, pending: true, tabOnly: !kept, ...(turned && { message: why(e) }) };
  }
}

/** The key says nothing any more: is this comment in the note already? */
async function lost(scope: string, vault: string, p: PendingComment & { note: string }): Promise<string | null> {
  try {
    const [{ arrived }, r] = await Promise.all([import('./comment-arrived.ts'), run(vault, { op: 'comment.list', note: p.note, args: {} })]);
    // Looked for under the name of whoever holds the book now.
    if (scopeOf(vault) !== scope) throw notSent();
    const is = await arrived(r.result.result as CommentList, scope, vault, p);
    return is === 'yes' ? null : tq.comments[is];
  } catch (e) {
    // It is the look at the note that was refused, not the comment.
    if (refused(e)) return tq.comments.unread;
    throw e;
  }
}

const flushing = new Map<string, Promise<number>>();
/** Sends the Pendente comments of one book's account (lib/send-waiting.ts):
 *  only entries kept under the scope that holds the book now, never another
 *  account's or a signed-out one's. */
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

/** Tried again by hand: `retryPendingComment` gives the answer. */
const byHand = new Set<string>();

async function sendAll(scope: string, vault: string): Promise<number> {
  const told = { refused: 0, asked: 0 };
  const n = await sendEach({
    list: () => pendingIn(scope, vault),
    here: () => scopeOf(vault) === scope,
    send: (p) => post(scope, vault, p.note, p),
    drop: (p) => dropPending(scope, vault, p.note, p.key),
    mark: (p, m) => {
      // With a new key, `retryPendingComment` does not find it: said here.
      if (m.error && !m.key && byHand.has(p.key)) told[m.maybe ? 'asked' : 'refused']++;
      markPending(scope, vault, p.note, p.key, m);
    },
    lost: (p) => lost(scope, vault, p),
    used: tq.comments.gone,
    why,
  });
  const [no, maybe] = [n.refused - told.refused, n.asked - told.asked];
  if (no) sayWaiting(vault, plural(tq.comments.refused, no));
  if (maybe) sayWaiting(vault, plural(tq.comments.asked, maybe));
  if (n.stuck) toasts.push(tq.comments.stuck, 'warn');
  // An open conversation line reads the note again.
  if (n.sent) window.dispatchEvent(new CustomEvent('lumi:comments', { detail: { vault, sent: n.sent } }));
  return n.sent;
}

/** "Tentar de novo": the same request, same key. A run on its way may have
 *  tried it already: this one goes after it. */
export async function retryPendingComment(vault: string, note: string, key: string): Promise<number> {
  const scope = scopeOf(vault);
  const p = pendingOf(scope, vault, note).find((x) => x.key === key);
  if (p) markPending(scope, vault, note, key, again(p));
  await flushing.get(`${scope}|${vault}`);
  byHand.add(key);
  const sent = await flushPendingComments(vault).finally(() => byHand.delete(key));
  // Turned away again: its row looks the same, so this is the answer.
  const still = pendingOf(scope, vault, note).find((x) => x.key === key)?.error;
  if (still) toasts.push(still, 'warn');
  return sent;
}

/** The comments of a note whose author the server's ledger does not confirm. */
export async function unverifiedIn(vaultID: string, noteID: string): Promise<Set<string>> {
  const r = await commentOp(vaultID, noteID, 'comment.list', {});
  const threads = r.ok ? ((r.result as { threads?: { comments?: { id: string; verified?: boolean }[] }[] } | null)?.threads ?? []) : [];
  return new Set(threads.flatMap((t) => t.comments ?? []).filter((c) => c.verified === false).map((c) => c.id));
}
