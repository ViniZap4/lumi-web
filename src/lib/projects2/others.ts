// A word when somebody else moves the issue this person just moved, or is
// moving: the last move stands, and neither is lost in silence.

import { fmt } from '../i18n/core.svelte.ts';
import tp from '../i18n/catalog/presence.ts';
import { toasts } from '../toasts.svelte.ts';
import type { ProjectsStore2 } from './store.svelte.ts';
import type { Row } from './types.ts';

/** A change of status by somebody else within this is told. */
const WATCH_MS = 15_000;

export class Others {
  private mine: { path: string; status: string; until: number } | null = null;

  /** A card is lifted or let go. Who lost the right to write while it was in
   *  the hand can still let go of it. False: nothing was lifted. */
  hand(lifted: boolean, readOnly: boolean): boolean {
    if (lifted && readOnly) return false;
    if (lifted) this.store.hold();
    else this.store.letGo();
    return true;
  }

  constructor(private readonly store: ProjectsStore2) {
    store.others = this;
  }

  private say(text: string, r: Row): void {
    toasts.push(fmt(text, { key: r.key || r.title, to: this.store.reg.status(r.status)?.name ?? r.status }), 'warn');
  }

  /** This person's last change of a status (null: they went on). */
  wrote(path: string | null, status?: string): void {
    const s = path && status ? this.store.reg.status(status) : null;
    this.mine = path && s ? { path, status: s.id, until: Date.now() + WATCH_MS } : null;
  }

  /** The rows were read again. */
  arrived(): void {
    const m = this.mine;
    const now = m && this.store.byPath.get(m.path);
    if (!m || !now || now.status === m.status) return;
    this.mine = null;
    if (Date.now() < m.until) this.say(tp.moved.after, now);
  }

  /** The card is dropped on `to`: what came meanwhile is shown. Returns the row
   *  as it is now; when it had been moved, the person is told that theirs stands. */
  drop(path: string, to: string): Row | null {
    const was = this.store.byPath.get(path);
    this.store.letGo();
    const now = this.store.byPath.get(path);
    if (was && now && now.status !== was.status && now.status !== to) this.say(tp.moved.before, now);
    if (was && !now) toasts.push(tp.moved.gone, 'warn');
    return now ?? null;
  }
}
