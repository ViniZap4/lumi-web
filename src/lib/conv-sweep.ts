// What only the boot sweep needs of the texts conv-local.ts keeps: how long an
// account's wait here without it. Loaded by offline-sweep.ts, after the wipes
// an earlier page did not end.

import { whose, wipeWhere } from './conv-local.ts';
import { ORPHAN_DIRTY_RETENTION_MS } from './offline-store.ts';
import { captureScopes, noteQueued, wipeCaptures } from './projects2/pending.ts';
import { setUnowned, unowned } from './unowned.ts';

/** Boot: what accounts this tab does not know wrote. A sign-out took its
 *  own away already; these closed their tab or are signed in in another
 *  one, so the text waits as long as unsent notes do, counted from the
 *  first start that met it without them, and then goes. `also`: scopes with
 *  unsent notes, counted with the rest. Answers which scopes are over. */
export function sweepConvLocal(known: ReadonlySet<string>, now = Date.now(), also: Iterable<string> = []): ReadonlySet<string> {
  const met = unowned();
  const next: Record<string, number> = {};
  const gone = new Set<string>();
  try {
    const scopes = new Set([...captureScopes(), ...also]);
    for (let i = 0; i < localStorage.length; i++) {
      const own = whose(localStorage.key(i) ?? '');
      if (own) scopes.add(own[0]);
    }
    for (const s of scopes) {
      if (known.has(s)) continue;
      // A clock set back starts the count again.
      const at = met[s] <= now ? met[s] : now;
      if (now - at >= ORPHAN_DIRTY_RETENTION_MS) gone.add(s);
      else next[s] = at;
    }
    setUnowned(next);
  } catch {
    /* storage unavailable: nothing is counted, nothing goes */
  }
  if (gone.size) {
    wipeWhere((s) => gone.has(s), false);
    wipeCaptures((s) => gone.has(s));
  }
  noteQueued();
  return gone;
}
