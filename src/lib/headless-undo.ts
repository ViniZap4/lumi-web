// "Desfazer" for headless writes (SPEC-OPS §12): a write that went
// through the operations executor is a changeset; the toast after it
// offers to revert it (`POST /api/changesets/:id/revert`). A revert that
// finds the text changed since (another edit over the same bytes)
// answers stale_address and nothing is undone: the toast says so. The
// server limits operations per minute: `paced` waits for a short pause.

import { revertChangeset } from './api.ts';
import { ApiError } from './types.ts';
import { toasts, type ToastTone } from './toasts.svelte.ts';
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
 *  waits (`waiting` says so) and runs it once more. */
export async function paced<T>(run: () => Promise<T>, most = SHORT_PAUSE_S, waiting?: (seconds: number) => void): Promise<T> {
  try {
    return await run();
  } catch (e) {
    const s = busy(e)?.retryAfter;
    if (!s || s > most) throw e;
    waiting?.(s);
    await new Promise((r) => setTimeout(r, s * 1000));
    return run();
  }
}

/** true when every note went back. A part: false, and it says how much (the
 *  server takes one revert of a changeset, so there is no second try). When
 *  the request did not go through, "Desfazer" stays. */
export async function undoChangeset(vaultID: string, changesetID: string, onReverted?: () => void): Promise<boolean> {
  try {
    const r = await paced(() => revertChangeset(vaultID, changesetID));
    const failed = r.results.find((x) => !x.ok);
    if (failed) {
      const why = serverMessage(failed.error);
      if (!r.partial) {
        toasts.push(why ?? t.undo.failed, 'warn');
        return false;
      }
      toasts.push(fmt(t.undo.partly, { done: r.results.filter((x) => x.ok).length, total: r.results.length, why: why ?? '' }).trim(), 'warn', UNDO_TOAST_MS);
    }
    onReverted?.();
    return !failed;
  } catch (e) {
    const api = e instanceof ApiError ? e : null;
    if (api?.code === 'conflict' && api.body.details?.reason === 'already reverted') {
      toasts.push(t.undo.already, 'info');
      onReverted?.();
      return true;
    }
    const msg = busyText(e) ?? (api?.code === 'stale_address' ? te.code.stale_address : (api ? serverMessage(api.body) : null) ?? t.undo.failed);
    if (api && (busy(api) || api.status === 0 || api.status >= 500)) offerUndo(vaultID, changesetID, msg, onReverted, 'warn', UNDO_TOAST_MS + (busy(api) ? (api.retryAfter ?? 60) * 1000 : 0));
    else toasts.push(msg, 'warn');
    return false;
  }
}
