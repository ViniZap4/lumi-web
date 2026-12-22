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

/** The `deleted` entries of a `/changes` page for notes really gone: one the
 *  page lists too was made again (same id), and is alive. */
export function reallyGone<D extends { id: string }>(notes: readonly { id: string }[], deleted: readonly D[]): D[] {
  if (!deleted.length || !notes.length) return [...deleted];
  const alive = new Set(notes.map((n) => n.id));
  return deleted.filter((d) => !alive.has(d.id));
}
