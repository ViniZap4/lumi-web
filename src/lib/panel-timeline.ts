// The panel's "Atividade" timeline (SPEC-QUADRO-VIVO §11, LUMI-291): one
// ordered list of the trail's hops (§5) and the comment threads (§10), the
// way the panel draws them on one vertical rule. Pure; no DOM, no Svelte.
//
// The trail stores one instant (`at`, the last move): hops without an
// instant come first in path order; the last hop sorts by `at` among the
// threads (a thread sorts by its root's `at`; threads without one keep
// their document order after the dated ones that precede them).

import type { IssueStatus } from './ops/core.ts';
import { flowGraph } from './ops/flow.ts';
import { parseTrail } from './ops/trail.ts';

export type TimelineItem =
  | { kind: 'hop'; to: string; ret: boolean; first: boolean; at: string }
  | { kind: 'thread'; root: string; at: string };

export interface Timeline {
  items: TimelineItem[];
  /** Hops folded before the kept stops ("… N antes"). */
  before: number;
}

/** `2026-12-08T14:03:12-03:00` → `2026-12-08 14:03` (the wall clock the
 *  comments use, floating in the book zone). */
export function wallClock(rfc: string): string {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(rfc);
  return m ? `${m[1]} ${m[2]}` : '';
}

export function buildTimeline(list: readonly IssueStatus[], trail: unknown, threads: readonly { root: string; at?: string }[]): Timeline {
  const t = parseTrail(trail);
  const hops: TimelineItem[] = [];
  let before = 0;
  if (t) {
    const g = flowGraph(list);
    let total = 0;
    for (const n of t.visits.values()) total += n;
    before = Math.max(0, total - t.path.length);
    t.path.forEach((to, i) => hops.push({ kind: 'hop', to, ret: i > 0 && g.isReturn(t.path[i - 1], to), first: i === 0 && before === 0, at: '' }));
    if (t.at && hops.length > 1) (hops[hops.length - 1] as { at: string }).at = wallClock(t.at);
  }
  const last = hops.length > 1 && hops[hops.length - 1].at ? hops.pop()! : null;
  const rest: TimelineItem[] = threads.map((th) => ({ kind: 'thread', root: th.root, at: th.at ?? '' }));
  if (last) {
    // The dated hop goes before the first thread dated after it.
    const i = rest.findIndex((x) => x.at !== '' && x.at > last.at);
    rest.splice(i < 0 ? rest.length : i, 0, last);
  }
  return { items: [...hops, ...rest], before };
}
