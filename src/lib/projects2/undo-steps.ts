// `u` and `Ctrl-r` of a project view: one step at a time over the journal its
// writes keep (store.svelte.ts). Lazy: loaded by the first of them.

import { inTime } from '../api.ts';
import { revertOutcome } from '../headless-undo.ts';
import { fmt } from '../i18n/core.svelte.ts';
import { ulid, type OpCallWire } from '../ops-wire.ts';
import { keyUsed, neverRan } from '../refusal.ts';
import { toasts, UNDO_TOAST_MS } from '../toasts.svelte.ts';
import t from '../i18n/catalog/projects2.ts';
import { write, type P2Error } from './p2api.ts';

export interface Journal {
  changeset: string;
  calls: OpCallWire[];
  label: string;
  /** One gesture over several requests (a paged `cycle.close`): the group's key and
   *  the earlier changesets, oldest first; undo reverts newest first. */
  group?: string;
  earlier?: string[];
  /** Some of it went back only in part. */
  partly?: boolean;
  /** Run again with no answer: the key it went out with, when, and as whom. */
  sent?: { key: string; at: number; as: string | null };
}

/** What the view's store keeps, and the steps change. */
export interface UndoLog {
  vaultID: () => string;
  scope: () => string | null;
  journal: Journal[];
  redone: Journal[];
  /** The entry being undone: no page joins it meanwhile. */
  undoing: Journal | null;
  /** Writes with no answer yet, and whether each was saved. */
  writing: Set<Promise<boolean>>;
  /** How many writes began. */
  begun: number;
  reload: () => void;
  /** A toast with "Desfazer" for that entry. */
  offer: (j: Journal, text: string, tone: 'info' | 'warn', ms: number) => void;
}

/** A press, as things were then. */
export interface Press {
  /** `Desfazer` on a toast names its entry; `u` takes the newest. */
  what: 'undo' | 'redo' | Journal;
  at: number;
  scope: string | null;
  writing: Promise<boolean>[];
  begun: number;
}

/** A press waits this long for the step before it. */
const STEP_WAIT_MS = 1000;
/** An hour before the server forgets a key. */
const KEY_LIFE_MS = 23 * 3600 * 1000;

/** Says why a step did nothing, or not all of it. */
const no = (text: string, tone: 'info' | 'warn' = 'warn', ms?: number): false => (toasts.push(text, tone, ms), false);

export class UndoSteps {
  /** One at a time; whether the last one did all of it. */
  private last: Promise<boolean> = Promise.resolve(true);
  private count = 0;
  /** When the step now running began. */
  private began = 0;

  constructor(private readonly log: UndoLog) {}

  /** Runs after the step before it and the writes that were on their way. A
   *  press that waited for the step before it, or that step not done whole,
   *  adds nothing: the person has not seen what it did. */
  async press(p: Press): Promise<void> {
    const behind = this.count > 0;
    if (behind && p.at - this.began > STEP_WAIT_MS) return void no(t.undo.waiting, 'info');
    if (!behind) this.began = p.at;
    this.count++;
    this.last = this.last
      .then((whole) => (behind && (!whole || Date.now() - p.at > STEP_WAIT_MS) ? false : this.run(p)))
      .catch(() => false)
      .finally(() => this.count--);
    await this.last;
  }

  private async run(p: Press): Promise<boolean> {
    this.began = Date.now();
    const saved = await Promise.all(p.writing);
    if (this.log.scope() !== p.scope) return no(t.err.failed);
    if (saved.includes(false)) return no(t.undo.unsaved);
    if (this.log.begun !== p.begun) return no(t.undo.newer);
    if (p.what === 'redo') return this.redo();
    const newest = this.log.journal[this.log.journal.length - 1];
    const j = p.what === 'undo' ? newest : p.what;
    if (!j || !this.log.journal.includes(j)) return no(t.undo.nothing, 'info');
    this.log.undoing = j;
    try {
      return await this.revert(j);
    } finally {
      this.log.undoing = null;
      this.log.reload();
    }
  }

  /** Why `j` cannot be undone now: the server puts the old values back
   *  without looking, over what was written since. */
  private overtaken(j: Journal): string | null {
    const { writing, journal } = this.log;
    return writing.size || journal[journal.length - 1] !== j ? t.undo.newer : null;
  }

  /** true: all of it went back. The entry keeps its place, with what is still
   *  applied, until then. */
  private async revert(j: Journal): Promise<boolean> {
    const why = () => this.overtaken(j);
    for (;;) {
      const stop = why();
      if (stop) return no(stop);
      const r = await revertOutcome(this.log.vaultID(), j.changeset, why);
      if (r.how === 'none') {
        if (!r.again) return no(r.text);
        this.log.offer(j, r.text, 'warn', r.again);
        return false;
      }
      // One whose answer was lost was over this one, if it ran at all.
      this.log.redone = this.log.redone.filter((x) => !x.sent);
      // Newest first.
      const older = j.earlier?.pop();
      if (older) j.changeset = older;
      const newest = !why();
      if (!older) this.log.journal = this.log.journal.filter((x) => x !== j);
      if (r.how === 'part') {
        // Not whole any more: it does not run again (`Ctrl-r`).
        j.partly = true;
        return no(r.text, 'warn', UNDO_TOAST_MS);
      }
      if (older) continue;
      if (j.partly) return toasts.push(t.undo.rest), true;
      // Run again over a newer write, it would replace that one.
      if (newest) this.log.redone.push(j);
      toasts.push(fmt(t.undo.undone, { what: j.label }));
      return true;
    }
  }

  private send(calls: OpCallWire[], key: string): ReturnType<typeof write> {
    return inTime((signal) => write(this.log.vaultID(), calls, key, false, { signal }));
  }

  /** Runs the last undone write again. With its answer lost, the same key goes
   *  the next time: the server gives the answer it stored, not a second write. */
  private async redo(): Promise<boolean> {
    const { redone, scope } = this.log;
    const j = redone.pop();
    const as = scope();
    if (!j || (j.sent && (j.sent.as !== as || Date.now() - j.sent.at > KEY_LIFE_MS))) return no(t.undo.nothingRedo, 'info');
    const done: string[] = [];
    const { sent = { key: ulid(), at: Date.now(), as }, ...entry } = j;
    const applied = () => {
      if (done.length) this.log.journal.push({ ...entry, changeset: done[done.length - 1], earlier: done.slice(0, -1) });
    };
    try {
      const r = await this.send(j.calls, sent.key);
      if (r.changeset) done.push(r.changeset);
      // A paged group re-runs its pages (`next` → `after`).
      let next = j.group ? (r.results[0]?.result as { next?: string } | undefined)?.next : undefined;
      for (let i = 0; next && i < 40; i++) {
        // The next page would go as whoever holds the book now.
        if (scope() !== as) throw new Error(t.err.failed);
        const calls = j.calls.map((c) => ({ ...c, args: { ...(c.args as object), after: next } }));
        const p = await this.send(calls, ulid());
        if (p.changeset) done.push(p.changeset);
        next = (p.results[0]?.result as { next?: string } | undefined)?.next;
      }
      applied();
      toasts.push(fmt(t.undo.redone, { what: j.label }));
      return true;
    } catch (e) {
      // What did apply is one `u` away; undone, it can run again whole.
      applied();
      // Refused now, but an earlier try may have run.
      const maybe = !!j.sent || !neverRan(e);
      if (!done.length && !keyUsed(e)) this.log.redone.push(maybe ? { ...entry, sent } : entry);
      const lost = !done.length && (j.sent || ((e as P2Error).refused && maybe));
      return no(lost ? t.err.unconfirmed : (e as Error).message || t.err.failed);
    } finally {
      this.log.reload();
    }
  }
}
