// Following one card while somebody else changes the board under it.

import type { LiveText } from '../live-text.ts';
import { applyTextEdits, diffEdits } from '../text-diff.ts';

/** Where the card that starts at `start` starts now; null once its characters
 *  are gone. A lone anchor cannot tell: when a peer moves or deletes the card
 *  (both take its text out) the anchor rests on whatever comes next, which is
 *  another card. Two neighbours stay neighbours only while they live. */
export function followCard(doc: LiveText, start: number): () => number | null {
  const a = doc.anchor(start);
  const b = doc.anchor(start + 1);
  return () => {
    const at = a();
    return at !== null && b() === at + 1 ? at : null;
  };
}

/** What `mine` and `theirs` both changed in `base`; null when they changed
 *  the same place. */
export function mergeText(base: string, mine: string, theirs: string): string | null {
  if (theirs === base || theirs === mine) return mine;
  if (mine === base) return theirs;
  const a = diffEdits(base, mine);
  const b = diffEdits(base, theirs);
  if (a.some((x) => b.some((y) => x.from <= y.to && y.from <= x.to))) return null;
  return applyTextEdits(base, [...a, ...b]);
}
