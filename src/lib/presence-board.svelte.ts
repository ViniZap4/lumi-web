// The others on a board or a list: who is here, which item each one is on, and
// the ghost of what they drag (docs/CRDT-CLIENT-PROTOCOL.md §4.5). Display only:
// it reads the awareness and draws; the view tells it where its items are.
//
// A ref that matches nothing this person can see is said nowhere: whoever is
// there stands in the row of people, with no card, column or hint.

import { DONE_MS, PeerClock, watchPeers, type BoardAt, type LiveAwareness, type LivePeer, type ProjectAt } from './live-presence.ts';
import { PeerPainter, type PeerGhost, type PeerMark } from './presence-paint.ts';
import t from './i18n/catalog/presence.ts';

/** How long a card that changes under its editor keeps its outline. */
const KEEP_MS = 1000;

export interface Person {
  id: number;
  name: string;
  color: string;
  own: boolean;
}

/** An item of the view, and how to find it again after a change. */
export interface PeerItem {
  title: string;
  /** Its column's ref. */
  col: string | null;
  /** The ref of the item after it in that column. */
  next: string | null;
  el: HTMLElement | null;
}

export interface PeerView<K> {
  v: 'board' | 'project';
  root: HTMLElement;
  /** The item a ref names, or null. */
  find(ref: string): K | null;
  item(key: K): PeerItem | null;
  column(ref: string): HTMLElement | null;
  /** A ref goes on naming the last match for a moment (a card being edited). */
  keep?: boolean;
}

interface Dragged<K> {
  key: K;
  from: string | null;
  drag: Place;
  doneAt: number;
  ended: boolean;
}
interface Place {
  ref: string;
  col: string;
  before?: string;
  done?: true;
}

const refOf = (at: BoardAt | ProjectAt): string | undefined => (at.v === 'board' ? at.card : at.issue);
function dragOf(at: BoardAt | ProjectAt): Place | null {
  if (!at.drag) return null;
  const { col, before, done } = at.drag;
  return { ref: 'card' in at.drag ? at.drag.card : at.drag.issue, col, ...(before ? { before } : {}), ...(done ? { done } : {}) };
}

export class PeerBoard<K> {
  people = $state.raw<readonly Person[]>([]);
  private peers: LivePeer[] = [];
  private readonly clock = new PeerClock();
  private readonly painter = new PeerPainter();
  private readonly last = new Map<number, { ref: string; key: K; at: number }>();
  private readonly drags = new Map<number, Dragged<K>>();
  private readonly stop: () => void;
  private readonly seen: MutationObserver | null;
  private watching = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private raf = 0;

  constructor(
    awareness: LiveAwareness | null,
    private readonly view: PeerView<K>,
  ) {
    // Rows come and go (a filter, a scroll, a move): their marks follow.
    this.seen = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => this.refresh());
    this.stop = watchPeers(awareness, (peers) => {
      this.peers = peers;
      const people = peers.map((p) => ({ id: p.id, name: p.own ? t.you : p.name || t.someone, color: p.color, own: p.own }));
      if (JSON.stringify(people) !== JSON.stringify(this.people)) this.people = people;
      this.draw();
    });
  }

  /** The view changed: once per frame. */
  refresh(): void {
    this.raf ||= requestAnimationFrame(() => {
      this.raf = 0;
      this.draw();
    });
  }

  private match(id: number, ref: string | undefined, now: number): K | null {
    if (!ref) {
      this.last.delete(id);
      return null;
    }
    const key = this.view.find(ref);
    if (key !== null) {
      this.last.set(id, { ref, key, at: now });
      return key;
    }
    const l = this.last.get(id);
    if (this.view.keep && l && now - l.at < KEEP_MS) {
      this.wake(l.at + KEEP_MS - now);
      return l.key;
    }
    this.last.delete(id);
    return null;
  }

  private draw(): void {
    const now = Date.now();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.due = Infinity;
    const times = this.clock.see(this.peers, now);
    this.wake(this.clock.next - now);
    const marks: PeerMark[] = [];
    const ghosts: PeerGhost[] = [];
    const here = new Set<number>();
    for (const p of this.peers) {
      if (p.at?.v !== this.view.v) continue;
      here.add(p.id);
      const at = p.at as BoardAt | ProjectAt;
      const ghost = this.ghost(p, dragOf(at), now);
      if (ghost) ghosts.push(ghost);
      const key = this.match(p.id, refOf(at), now);
      const el = key === null ? null : this.view.item(key)?.el;
      if (!el) continue;
      const time = times.get(p.id)!;
      const name = p.own ? t.you : p.name || t.someone;
      marks.push({ id: p.id, color: p.color, tag: time.tag && !ghost ? name : null, own: p.own, idle: time.dim, edit: !!at.edit, drag: !!at.drag && !at.drag.done, el });
    }
    // Someone who left leaves nothing.
    for (const id of [...this.last.keys()]) if (!here.has(id)) this.last.delete(id);
    for (const id of [...this.drags.keys()]) if (!here.has(id)) this.drags.delete(id);
    this.painter.paint(marks, ghosts);
    const some = here.size > 0;
    if (some !== this.watching) {
      this.watching = some;
      if (some) this.seen?.observe(this.view.root, { childList: true, subtree: true });
      else this.seen?.disconnect();
    }
    this.seen?.takeRecords(); // what was drawn just now
  }

  private ghost(p: LivePeer, drag: Place | null, now: number): PeerGhost | null {
    let d = this.drags.get(p.id);
    if (drag && (!d || d.drag.ref !== drag.ref || (d.drag.done && !drag.done))) {
      const key = this.view.find(drag.ref);
      const item = key === null ? null : this.view.item(key);
      if (key === null || !item) {
        this.drags.delete(p.id);
        return null;
      }
      d = { key, from: item.col, drag, doneAt: 0, ended: false };
      this.drags.set(p.id, d);
    }
    if (!d) return null;
    if (drag) d.drag = drag;
    // Not dropped: cancelled. A dropped one stays until its item arrives.
    else if (!d.drag.done) {
      this.drags.delete(p.id);
      return null;
    }
    const item = this.view.item(d.key);
    const { col, before, done } = d.drag;
    if (done) {
      d.doneAt ||= now;
      const there = item?.col === col && (d.from !== col || item.next === (before && this.view.find(before) !== null ? before : null));
      if (there || !item || now - d.doneAt >= DONE_MS) d.ended = true;
      else this.wake(d.doneAt + DONE_MS - now);
    }
    if (d.ended) {
      if (!drag) this.drags.delete(p.id);
      return null;
    }
    const column = this.view.column(col);
    if (!item || !column) return null;
    const next = before ? this.view.find(before) : null;
    return { id: p.id, color: p.color, name: p.own ? t.you : p.name || t.someone, own: p.own, text: item.title, column, before: next === null ? null : (this.view.item(next)?.el ?? null) };
  }

  private due = Infinity;
  private wake(ms: number): void {
    if (ms >= this.due || !Number.isFinite(ms)) return;
    this.due = ms;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.draw(), Math.max(0, ms) + 5);
  }

  destroy(): void {
    this.stop();
    this.seen?.disconnect();
    if (this.timer) clearTimeout(this.timer);
    if (this.raf) cancelAnimationFrame(this.raf);
    this.painter.destroy();
  }
}
