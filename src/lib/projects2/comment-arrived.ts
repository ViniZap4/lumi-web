// A Pendente comment the server no longer knows by its key (it forgets one
// after 24 h): did it arrive, and only the answer was lost? Its own chunk:
// it is asked about a comment that waited a day, or never.

import { books } from '../books.svelte.ts';
import { wallInstant } from '../book-time.ts';
import { taskStatuses } from '../task-statuses.svelte.ts';
import { pendingOf, type PendingComment } from '../conv-local.ts';
import type { CommentList } from '../ops/comments.ts';

/** One that arrived is written within a request of the time it was first
 *  sent: up to 30 s, on a clock cut to the minute that may be a little off. */
const NEAR_MS = 2 * 60_000;

const plain = (s: string) => s.split('\n').map((l) => l.trimEnd()).join('\n').trim();
/** Nobody can tell these two apart in a note. */
const alike = (a: PendingComment['args'], b: PendingComment['args']): boolean => plain(a.body) === plain(b.body) && (a.re ?? null) === (b.re ?? null);

/** `list`: the note's `comment.list`. `taken`: the ids that are already some
 *  entry's (comments-client.ts); a `yes` adds its own. Only one match, from
 *  when this one was sent, with no other like it waiting, is an answer; when
 *  anything else could be it, `maybe`: its author decides, and nothing is
 *  deleted. */
export async function arrived(list: CommentList, scope: string, vault: string, p: PendingComment & { note: string }, taken: Set<string>): Promise<'yes' | 'no' | 'maybe'> {
  if (!(vault in taskStatuses.prefs)) await taskStatuses.load(vault);
  const me = books.usernameFor(vault);
  const own = (id: string) => `${vault}|${p.note}|${id}`;
  const same = list.threads
    .flatMap((th) => [...(th.root ? [th.root] : []), ...th.replies])
    .filter((c) => c.author === me && !c.agent && !taken.has(own(c.id)) && alike(c, p.args));
  if (!same.length) return 'no';
  const twin = pendingOf(scope, vault, p.note).some((x) => x.key !== p.key && alike(x.args, p.args));
  const near = Math.abs(wallInstant(same[0].at, taskStatuses.zone(vault)) - p.at) <= NEAR_MS;
  if (same.length > 1 || !near || twin) return 'maybe';
  taken.add(own(same[0].id));
  return 'yes';
}
