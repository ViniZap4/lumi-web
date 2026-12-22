// "Desfazer" for headless writes (SPEC-OPS §12): a write that went
// through the operations executor is a changeset; the toast after it
// offers to revert it (`POST /api/changesets/:id/revert`). A revert that
// finds the text changed since (another edit over the same bytes)
// answers stale_address and nothing is undone: the toast says so.

import { revertChangeset } from './api.ts';
import { ApiError } from './types.ts';
import { toasts } from './toasts.svelte.ts';
import t from './i18n/catalog/sync.ts';
import te from './i18n/catalog/errors.ts';
import { locale } from './i18n/core.svelte.ts';

/** The server's own message in the active language (pt-BR `message_pt`, else `message`). */
function serverMessage(e: { message?: string; message_pt?: string } | null | undefined): string | null {
  if (!e) return null;
  return (locale() === 'pt-BR' ? e.message_pt : e.message) ?? e.message_pt ?? null;
}

/** Toast lifetime with an undo button (longer than a plain info toast). */
export const UNDO_TOAST_MS = 8000;

/**
 * Shows `text` with a "Desfazer" button that reverts `changesetID` on
 * the vault's server (several: the last first, until one fails). `onReverted` runs after a successful revert (the
 * caller puts its local copy back).
 */
export function offerUndo(vaultID: string, changesetID: string | readonly string[] | undefined, text: string, onReverted?: () => void): void {
  if (!changesetID) return;
  const ids = typeof changesetID === 'string' ? [changesetID] : [...changesetID].reverse();
  toasts.push(text, 'info', UNDO_TOAST_MS, {
    label: t.undo.action,
    run: async () => {
      for (const id of ids) if (!(await undoChangeset(vaultID, id, onReverted))) break;
    },
  });
}

export async function undoChangeset(vaultID: string, changesetID: string, onReverted?: () => void): Promise<boolean> {
  try {
    const r = await revertChangeset(vaultID, changesetID);
    const failed = r.results.find((x) => !x.ok);
    if (failed) {
      toasts.push(serverMessage(failed.error) ?? t.undo.failed, 'warn');
      if (!r.partial) return false;
    }
    onReverted?.();
    return true;
  } catch (e) {
    const msg = e instanceof ApiError && e.code === 'stale_address'
      ? te.code.stale_address
      : (e instanceof ApiError ? serverMessage(e.body) : null) ?? t.undo.failed;
    toasts.push(msg, 'warn');
    return false;
  }
}
