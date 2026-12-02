// "Desfazer" for headless writes (SPEC-OPS §12): a write that went
// through the operations executor is a changeset; the toast after it
// offers to revert it (`POST /api/changesets/:id/revert`). A revert that
// finds the text changed since (another edit over the same bytes)
// answers stale_address and nothing is undone: the toast says so.

import { revertChangeset } from './api.ts';
import { ApiError } from './types.ts';
import { toasts } from './toasts.svelte.ts';

/** Toast lifetime with an undo button (longer than a plain info toast). */
export const UNDO_TOAST_MS = 8000;

/**
 * Shows `text` with a "Desfazer" button that reverts `changesetID` on
 * the vault's server. `onReverted` runs after a successful revert (the
 * caller puts its local copy back).
 */
export function offerUndo(vaultID: string, changesetID: string | undefined, text: string, onReverted?: () => void): void {
  if (!changesetID) return;
  toasts.push(text, 'info', UNDO_TOAST_MS, {
    label: 'Desfazer',
    run: () => void undoChangeset(vaultID, changesetID, onReverted),
  });
}

export async function undoChangeset(vaultID: string, changesetID: string, onReverted?: () => void): Promise<boolean> {
  try {
    const r = await revertChangeset(vaultID, changesetID);
    const failed = r.results.find((x) => !x.ok);
    if (failed) {
      toasts.push(failed.error?.message_pt ?? 'Não foi possível desfazer.', 'warn');
      if (!r.partial) return false;
    }
    onReverted?.();
    return true;
  } catch (e) {
    const msg = e instanceof ApiError && e.code === 'stale_address'
      ? 'A nota mudou desde então: nada foi desfeito.'
      : e instanceof ApiError && e.body.message_pt
        ? e.body.message_pt
        : 'Não foi possível desfazer.';
    toasts.push(msg, 'warn');
    return false;
  }
}
