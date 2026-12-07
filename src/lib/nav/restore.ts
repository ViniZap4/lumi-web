// What a history entry brings back besides the address (SPEC-NAVEGACAO
// §1.2): the pane's view mode and where the reader was scrolled. Pure
// maths; views/vault/nav.svelte.ts reads and writes the DOM.

export type EntryMode = 'reader' | 'live' | 'source';

/** The mode a markdown pane is in: reading, or editing in Live / Source. */
export function modeOf(editing: boolean, editMode: 'live' | 'source'): EntryMode {
  return editing ? editMode : 'reader';
}

/** Scroll position as a fraction 0..1 of the scrollable extent (null when
 *  nothing scrolls: the page fits). */
export function scrollFraction(scrollTop: number, scrollHeight: number, clientHeight: number): number | null {
  const room = scrollHeight - clientHeight;
  if (!(room > 0)) return null;
  return Math.min(1, Math.max(0, scrollTop / room));
}

/** The scrollTop that brings `fraction` back (clamped to the extent). */
export function scrollTopFor(fraction: number, scrollHeight: number, clientHeight: number): number {
  const room = Math.max(0, scrollHeight - clientHeight);
  return Math.round(Math.min(1, Math.max(0, fraction)) * room);
}

/** Reopening a target lands in the default mode; what to do to reach the
 *  stored one. Unknown stored modes (a board, a canvas) leave it alone. */
export function modeStep(stored: string | null | undefined, editing: boolean): 'enter' | 'exit' | null {
  if (stored === 'reader') return editing ? 'exit' : null;
  if (stored === 'live' || stored === 'source') return editing ? null : 'enter';
  return null;
}
