// The note list a pane's views resolve against (SPEC-PARTE2 §3.1).
//
// Views inside a pane (project sheet, issue panel, table views) look
// notes up by path / id. In the open book's panes that is `notes.list`;
// a cross-book pane provides its own book's list through this context,
// so a project note of another book resolves its issues there.

import { getContext, setContext } from 'svelte';
import { notes } from './notes.svelte.ts';
import type { NoteSummary } from './types.ts';

const KEY = Symbol('lumi-pane-notes');

export type PaneNotes = () => readonly NoteSummary[];

export function setPaneNotes(fn: PaneNotes): void {
  setContext(KEY, fn);
}

/** The pane's note list getter (the open book's outside a cross-book pane). */
export function usePaneNotes(): PaneNotes {
  let fn: PaneNotes | undefined;
  try {
    fn = getContext<PaneNotes | undefined>(KEY);
  } catch {
    fn = undefined;
  }
  return fn ?? (() => notes.list);
}
