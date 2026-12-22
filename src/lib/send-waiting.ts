// Text that waits for its server (Pendente comments, captures): one way to
// send both. Each goes with its own idempotency key, oldest first, and
// leaves the list only when the server took it. The server forgets a key
// after 24 h, so what matters is whether an entry may have reached it: `out`
// says when. One that never left goes at any age; one that may have arrived
// a day ago is never sent again unasked: its author decides.

import { accounts } from './accounts.svelte.ts';
import { books } from './books.svelte.ts';
import te from './i18n/catalog/errors.ts';
import { ulid } from './ops-wire.ts';
import { toasts } from './toasts.svelte.ts';
import { ApiError } from './types.ts';
import { keyUsed, neverRan, refused, serverFails } from './refusal.ts';

export interface Waiting {
  key: string;
  /** When it was written. */
  at: number;
  /** When it may first have reached the server; 0: it never left here.
   *  Unknown (an older version wrote it): as if when it was written. */
  out?: number;
  /** How many times the server failed on this one. */
  tries?: number;
  /** The reason it waits for its author (refused, or `maybe`). */
  error?: string;
  /** Not refused: the server may have it already. */
  maybe?: true;
}
export type Mark = Partial<Pick<Waiting, 'key' | 'out' | 'tries' | 'error' | 'maybe'>>;

/** A request that hangs must not hold the others: no answer in time is "not
 *  now", like no connection. */
export const ANSWER_MS = 30_000;
export async function inTime<T>(run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_MS);
  try {
    return await run(stop.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** Nothing left this device (refusal.ts `neverRan`). */
export const notSent = (): ApiError => new ApiError(0, { error: 'not_sent', detail: te.code.network_error });

/** Before a waiting text goes: a server that was out of reach the last time
 *  is asked something harmless first. Without an answer the text does not
 *  leave, so nobody has to ask later whether it arrived. This can take
 *  `ANSWER_MS`: who calls it looks again at which account holds the book,
 *  with nothing to wait for between that and the request. */
export async function reach(vault: string): Promise<void> {
  const b = books.bookForVault(vault);
  const k = b && books.accountKeyOf(b);
  if (k && accounts.silent.has(k) && !(await inTime((signal) => accounts.answers(k, signal)))) throw notSent();
}

/** Keys on their way for the first time, from the view that wrote them. */
export const going = new Set<string>();

/** `out` for a request that starts now: without a network it goes nowhere.
 *  If `onLine` is wrongly false while the server answers, `out` stays 0 and a lost answer could double after 24 h: very rare. */
export const leaves = (): number => (typeof navigator !== 'undefined' && navigator.onLine === false ? 0 : Date.now());

/** An hour before the server forgets the key. */
const KEY_LIFE_MS = 23 * 3600 * 1000;
export const since = (p: Waiting): number => p.out ?? p.at;
/** Its key says nothing any more. A clock set back counts as unknown too. */
const forgotten = (p: Waiting): boolean => since(p) > 0 && Math.abs(Date.now() - since(p)) > KEY_LIFE_MS;

/** The server failed on it this often: it goes after the others, and says so.
 *  So a reply can post before an older one of its conversation: by design, and its author is told. */
const STUCK = 3;
export const stuck = (p: Waiting): boolean => (p.tries ?? 0) >= STUCK;

/** "Tentar de novo": its author wants it sent. A `maybe` one they have
 *  looked for, so it starts over. A refused one does not: an earlier try of
 *  it may have arrived (`out` says). */
export const again = (p: Waiting): Mark => ({ error: undefined, maybe: undefined, tries: undefined, out: p.maybe ? 0 : p.out });

export interface Sending<T extends Waiting> {
  /** Read again for each: another tab may have sent one, its author
   *  discarded one or wrote another while the last was on its way. */
  list: () => T[];
  /** The account that wrote them still holds the book. */
  here: () => boolean;
  send: (p: T) => Promise<unknown>;
  drop: (p: T) => void;
  mark: (p: T, m: Mark) => void;
  /** The key is forgotten: `null` when it certainly arrived, else what to
   *  tell its author. */
  lost: (p: T) => Promise<string | null> | string;
  /** The server knows the key for another request. */
  used: string;
  why: (e: unknown) => string;
}

/** One run. A refused entry stays with its reason; any answer that is not
 *  about the text ends the run, and the rest waits for the next one. */
export async function sendEach<T extends Waiting>(o: Sending<T>): Promise<{ sent: number; refused: number; asked: number; stuck: number }> {
  const n = { sent: 0, refused: 0, asked: 0, stuck: 0 };
  const tried = new Set<string>();
  const ask = (p: T, error: string, m?: Mark) => {
    o.mark(p, { error, maybe: true, ...m });
    n.asked++;
  };
  while (o.here()) {
    const [p] = o
      .list()
      .filter((x) => !x.error && !tried.has(x.key) && !going.has(x.key))
      .sort((a, b) => Number(stuck(a)) - Number(stuck(b)) || (stuck(a) ? a.tries! - b.tries! : 0) || a.at - b.at);
    if (!p) break;
    tried.add(p.key);
    try {
      if (forgotten(p)) {
        const say = await o.lost(p);
        if (!o.here()) break;
        if (say != null) {
          ask(p, say);
          continue;
        }
      } else {
        // Written down before it goes: the tab may close on the way.
        const out = since(p) ? 0 : leaves();
        if (out) o.mark(p, { out });
        try {
          await o.send(p);
        } catch (e) {
          if (out && neverRan(e)) o.mark(p, { out: 0 });
          throw e;
        }
      }
      o.drop(p);
      n.sent++;
    } catch (e) {
      // The key is another request's for good: if its author wants it sent, with a new one.
      if (keyUsed(e)) ask(p, o.used, { key: ulid() });
      else if (refused(e)) {
        o.mark(p, { error: o.why(e) });
        n.refused++;
      } else {
        if (serverFails(e)) {
          const tries = (p.tries ?? 0) + 1;
          o.mark(p, { tries });
          if (tries === STUCK) n.stuck++;
        }
        break;
      }
    }
  }
  return n;
}

// Notices about comments that wait for their author. The conversation sheet
// says it itself, next to what can be done: while one shows the list of a
// book, that book's notices are not needed, and one still up when it opens
// goes away.

/** The open sheets, each with whether it shows its list now, and the
 *  notices up for each book. */
const open = new Set<{ vault: string; lists: () => boolean }>();
const up = new Map<string, number[]>();

export function sayWaiting(vault: string, text: string): void {
  if (![...open].some((s) => s.vault === vault && s.lists())) up.set(vault, [...(up.get(vault) ?? []).slice(-2), toasts.push(text, 'warn')]);
}

/** A sheet of this book opened; call the answer when it starts to close. */
export function sheetOpened(vault: string, lists: () => boolean): () => void {
  const s = { vault, lists };
  open.add(s);
  up.get(vault)?.forEach((id) => toasts.dismiss(id));
  up.delete(vault);
  return () => void open.delete(s);
}
