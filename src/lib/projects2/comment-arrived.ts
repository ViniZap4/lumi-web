// A Pendente comment the server no longer knows by its key (it forgets one
// after 24 h): did it arrive, and only the answer was lost? Its own chunk:
// it is asked about a comment that waited a day, or never.

import { books } from '../books.svelte.ts';
import { wallInstant } from '../book-time.ts';
import { taskStatuses } from '../task-statuses.svelte.ts';
import { idsOf, takeID } from '../conv-ids.ts';
import { pendingOf, type PendingComment } from '../conv-local.ts';
import { since } from '../send-waiting.ts';
import type { CommentList } from '../ops/comments.ts';

/** One that arrived is written within a request of the time it was first
 *  sent: up to 30 s, on a clock cut to the minute that may be a little off. */
const NEAR_MS = 2 * 60_000;

const plain = (s: string) => s.split('\n').map((l) => l.trimEnd()).join('\n').trim();
/** Nobody can tell these two apart in a note. */
const alike = (a: PendingComment['args'], b: PendingComment['args']): boolean => plain(a.body) === plain(b.body) && (a.re ?? null) === (b.re ?? null);

/** The book's zone as its server says it now; null when it does not say. */
async function zone(vault: string): Promise<string | null> {
  const was = taskStatuses.prefs[vault];
  await taskStatuses.load(vault);
  const now = taskStatuses.prefs[vault];
  return now !== was ? now?.tz || null : null;
}

/** `list`: the note's `comment.list`. `yes` only for one match, from when
 *  this one was sent, with no other like it waiting. When anything else
 *  could be it, `maybe`. `gone`: nothing like it, and it may have been
 *  edited or deleted since. Its author decides both, nothing is deleted. */
export async function arrived(list: CommentList, scope: string, vault: string, p: PendingComment & { note: string }): Promise<'yes' | 'maybe' | 'gone'> {
  const me = books.usernameFor(vault);
  const ids = idsOf(scope, vault);
  const other = (id: string) => ids.some((x) => x.note === p.note && x.id === id && x.key !== p.key);
  const same = list.threads
    .flatMap((th) => [...(th.root ? [th.root] : []), ...th.replies])
    .filter((c) => c.author === me && !c.agent && !other(c.id) && alike(c, p.args));
  if (!same.length) return 'gone';
  if (same.length > 1 || pendingOf(scope, vault, p.note).some((x) => x.key !== p.key && alike(x.args, p.args))) return 'maybe';
  // Comments carry the book's wall clock, not an instant: in a zone nobody
  // is sure of, it proves nothing.
  const tz = await zone(vault);
  if (!tz || !(Math.abs(wallInstant(same[0].at, tz) - since(p)) <= NEAR_MS)) return 'maybe';
  // With its own key: asked again (the book changed account meanwhile, say),
  // the answer is the same.
  takeID(scope, vault, p.note, same[0].id, p.key, since(p));
  return 'yes';
}
