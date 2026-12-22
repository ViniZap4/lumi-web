// Which comment of a note each entry written here became
// (docs/SPEC-QUADRO-VIVO.md §10.2): one that is known to be an entry's own
// never answers for another with the same text. Asked only while comments
// are sent, so it stays out of what every page loads; the wipes are in
// lib/conv-local.ts with the rest.

import { get, IDS, key, pendingIn, put } from './conv-local.ts';
import { since } from './send-waiting.ts';

interface OwnID {
  note: string;
  id: string;
  /** The entry it is. */
  key: string;
  at: number;
}
const IDS_KEEP_MS = 10 * 60_000;
/** The comments of a book known to be some entry's own. */
export function idsOf(scope: string, vault: string): OwnID[] {
  try {
    const v = JSON.parse(get(scope, key(IDS, scope, vault, '')) ?? '[]') as OwnID[];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
/** Comment `id` is the waiting entry `k`: no other entry may take it for
 *  itself, after a reload either. `at`: when it was written; kept while an
 *  entry from around then could ask (comment-arrived.ts). */
export function takeID(scope: string, vault: string, note: string, id: string, k: string, at = Date.now()): void {
  const waiting = pendingIn(scope, vault);
  // Wiped meanwhile (a sign-out): nothing to write back.
  if (!waiting.some((p) => p.key === k)) return;
  const now = Date.now();
  const near = (x: OwnID) => now - x.at < IDS_KEEP_MS || waiting.some((p) => p.note === x.note && Math.abs(since(p) - x.at) < IDS_KEEP_MS);
  put(scope, key(IDS, scope, vault, ''), JSON.stringify([...idsOf(scope, vault).filter(near), { note, id, key: k, at }]));
}
