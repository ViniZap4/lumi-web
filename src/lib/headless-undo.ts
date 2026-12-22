// "Desfazer" for headless writes (SPEC-OPS §12): a write that went
// through the operations executor is a changeset; the toast after it
// offers to revert it (`POST /api/changesets/:id/revert`). A revert that
// finds the text changed since (another edit over the same bytes)
// answers stale_address and nothing is undone: the toast says so. The
// server limits operations per minute: `paced` waits for a short pause.

import { inTime, revertChangeset } from './api.ts';
import { neverRan } from './refusal.ts';
import { ApiError } from './types.ts';
import { toasts, type ToastTone } from './toasts.svelte.ts';
import type { OpResultWire } from './ops-wire.ts';
import t from './i18n/catalog/sync.ts';
import te from './i18n/catalog/errors.ts';
import { fmt, locale, plural } from './i18n/core.svelte.ts';

/** The server's own message in the active language (pt-BR `message_pt`, else `message`). */
function serverMessage(e: { message?: string; message_pt?: string } | null | undefined): string | null {
  if (!e) return null;
  return (locale() === 'pt-BR' ? e.message_pt : e.message) ?? e.message_pt ?? null;
}

/** Toast lifetime with an undo button (longer than a plain info toast). */
export const UNDO_TOAST_MS = 8000;

/**
 * Shows `text` with a "Desfazer" button that reverts `changesetID` on
 * the vault's server. `onReverted` runs once notes went back (the caller
 * puts its local copy back).
 */
export function offerUndo(vaultID: string, changesetID: string | undefined, text: string, onReverted?: () => void, tone: ToastTone = 'info', ms = UNDO_TOAST_MS): void {
  if (!changesetID) return;
  toasts.push(text, tone, ms, {
    label: t.undo.action,
    run: () => void undoChangeset(vaultID, changesetID, onReverted),
  });
}

/** The pause worth waiting for without asking (seconds). */
export const SHORT_PAUSE_S = 10;

/** The error when it is a 429, else null. */
const busy = (e: unknown): ApiError | null => (e instanceof ApiError && e.status === 429 ? e : null);

/** What a 429 of the executor says (SPEC-OPS §10.6); null: another error. */
export function busyText(e: unknown): string | null {
  const b = busy(e);
  if (!b) return null;
  return b.retryAfter ? plural(t.busy.retryIn, b.retryAfter) : t.busy.retryMinute;
}

/** Runs a request of the executor; told to wait `most` seconds or less, it
 *  waits (`waiting` says so) and runs it once more. A request with a key
 *  makes it before, once: both are the same action. */
export async function paced<T>(run: () => Promise<T>, most = SHORT_PAUSE_S, waiting?: (seconds: number) => void): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const s = busy(e)?.retryAfter;
    if (!s || s > most) throw e;
    waiting?.(s);
    await new Promise((r) => setTimeout(r, s * 1000));
    try {
      return await run();
    } catch (again) {
      // The answer lost before the pause is still lost.
      if ((e as ApiError).replay && again instanceof ApiError) again.replay = true;
      throw again;
    }
  }
}

/** How a revert went. `all`: every note went back (`already`: before this).
 *  `part`: some did, or it is not known how much; the server takes one
 *  revert of a changeset, so there is no second try. `none`: nothing did; with `again`, it can be asked again
 *  (`again`: how long the offer should stay, ms). */
export type RevertOutcome = { how: 'all'; text?: string } | { how: 'part'; text: string } | { how: 'none'; text: string; again?: number };

/** Changesets whose revert got no answer: it may have run, all or in part. */
const unanswered = new Set<string>();

/** Reverts one changeset, without a word on screen. `overtaken`: asked after a
 *  pause, why it must not be sent any more (null: it may). The server puts old
 *  property values back over whatever is there now. */
export async function revertOutcome(vaultID: string, changesetID: string, overtaken: () => string | null = () => null): Promise<RevertOutcome> {
  const stop = new ApiError(0, { error: 'overtaken' });
  let waited = false;
  try {
    const r = await paced(async () => {
      if (waited && overtaken()) throw stop;
      return inTime((signal) => revertChangeset(vaultID, changesetID, { signal }));
    }, undefined, () => (waited = true));
    const failed = r.results.find((x) => !x.ok);
    if (!failed) return { how: 'all' };
    const why = serverMessage(failed.error);
    if (!r.partial) return { how: 'none', text: why ?? t.undo.failed };
    // A note can have more than one entry: it is back when all of them are.
    const name = (x: OpResultWire, i: number) => x.note ?? i;
    const total = new Set(r.results.map(name));
    const left = new Set(r.results.map((x, i) => (x.ok ? null : name(x, i))).filter((x) => x !== null));
    return { how: 'part', text: fmt(t.undo.partly, { done: total.size - left.size, total: total.size, why: why ?? '' }).trim() };
  } catch (e) {
    if (e === stop) {
      if (stop.replay) unanswered.add(changesetID);
      return { how: 'none', text: overtaken() ?? t.undo.failed };
    }
    const api = e instanceof ApiError ? e : null;
    if (api?.code === 'conflict' && api.body.details?.reason === 'already reverted') {
      return api.replay || unanswered.has(changesetID) ? { how: 'part', text: t.undo.unknown } : { how: 'all', text: t.undo.already };
    }
    const text = busyText(e) ?? (api?.code === 'stale_address' ? te.code.stale_address : (api ? serverMessage(api.body) : null) ?? t.undo.failed);
    // No answer, or not one of lumi's: it may have run.
    const lost = !neverRan(e);
    if (lost) unanswered.add(changesetID);
    const wait = busy(e);
    if (!lost && !wait && api?.status !== 0) return { how: 'none', text };
    return { how: 'none', text, again: UNDO_TOAST_MS + (wait ? (wait.retryAfter ?? 60) * 1000 : 0) };
  }
}

/** Reverts and says what did not go back; true when every note did. While it
 *  can be asked again, "Desfazer" stays. */
export async function undoChangeset(vaultID: string, changesetID: string, onReverted?: () => void): Promise<boolean> {
  const r = await revertOutcome(vaultID, changesetID);
  if (r.how === 'none' && r.again) offerUndo(vaultID, changesetID, r.text, onReverted, 'warn', r.again);
  else if (r.how === 'part') toasts.push(r.text, 'warn', UNDO_TOAST_MS);
  else if (r.text) toasts.push(r.text, r.how === 'all' ? 'info' : 'warn');
  if (r.how !== 'none') onReverted?.();
  return r.how === 'all';
}
