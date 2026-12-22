// One row per note in a list read in pages. The server pages by
// `updated_at` and offset: a note saved between two pages is in both.

import type { NoteSummary } from './types.ts';

const at = (n: NoteSummary): number => Date.parse(n.updated_at) || 0;

/** `list` with each id once, where it first appears; the newest copy wins. */
export function mergeByID(list: readonly NoteSummary[]): NoteSummary[] {
  const byID = new Map<string, NoteSummary>();
  for (const n of list) {
    const seen = byID.get(n.id);
    if (!seen || at(n) > at(seen)) byID.set(n.id, n);
  }
  return [...byID.values()];
}
