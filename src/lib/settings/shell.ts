// What the book shell and another book's settings share (LUMI-362). Tiny on
// purpose, it loads with the shell; the work is in visit.svelte.ts and
// keep.ts, with the settings screen. Plain, never $state: a teardown reads
// $state as it was before the batch that runs it.
import type { Workspace } from '../../views/vault/workspace.svelte.ts';

export const bookShell = {
  /** The book shell on screen. */
  ws: null as Workspace | null,
  /** The active book is open only for its settings. */
  away: false,
  /** The book one came from; `restore` runs once its notes are in again. */
  kept: null as { vault: string; restore: () => void } | null,
  /** The settings screen, while open: asks before `go` takes away edits not
   *  saved. True when it asked; `go` runs if the answer is yes. */
  asks: null as ((go: () => void) => boolean) | null,
};
