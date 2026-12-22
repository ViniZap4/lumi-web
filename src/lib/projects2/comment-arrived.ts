// A Pendente comment the server no longer knows by its key (it forgets one
// after 24 h): did it arrive, and only the answer was lost? Its own chunk:
// it is asked about a comment that waited a day, or never.

import { books } from '../books.svelte.ts';
import { wallInstant } from '../book-time.ts';
import { taskStatuses } from '../task-statuses.svelte.ts';
import type { PendingComment } from '../conv-local.ts';
import type { CommentList } from '../ops/comments.ts';

/** This device's clock and the server's, apart. */
const SKEW_MS = 3600 * 1000;

/** `list`: the note's `comment.list`. `maybe`: one like it is there, from
 *  before this one was written. */
export async function arrived(list: CommentList, vault: string, p: PendingComment): Promise<'yes' | 'no' | 'maybe'> {
  if (!(vault in taskStatuses.prefs)) await taskStatuses.load(vault);
  const me = books.usernameFor(vault);
  const plain = (s: string) => s.split('\n').map((l) => l.trimEnd()).join('\n').trim();
  const same = list.threads
    .flatMap((th) => [...(th.root ? [th.root] : []), ...th.replies])
    .filter((c) => c.author === me && !c.agent && plain(c.body) === plain(p.args.body) && (c.re ?? null) === (p.args.re ?? null));
  if (!same.length) return 'no';
  return same.some((c) => wallInstant(c.at, taskStatuses.zone(vault)) >= p.at - SKEW_MS) ? 'yes' : 'maybe';
}
