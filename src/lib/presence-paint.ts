// What the others are on, drawn over a board or a list: an outline and a name
// tag on their card, and a ghost where they would drop the one they drag
// (docs/DESIGN-LANGUAGE.md §6.6). Plain elements inside the card or the column,
// so they scroll and glide with it. They take no pointer events, no layout and
// no focus. Text only.

import './presence-paint.css';
import { motionAllowed, SPRING } from './motion.ts';

/** DESIGN-LANGUAGE §7: a peer's movement glides for this long at most. */
const GLIDE_MS = 220;
const GHOST_H = 34;

export interface PeerMark {
  id: number;
  color: string;
  /** Shown while they move. */
  tag: string | null;
  own: boolean;
  idle: boolean;
  edit: boolean;
  /** They drag it away: the outline is dashed. */
  drag: boolean;
  el: HTMLElement;
}

export interface PeerGhost {
  id: number;
  color: string;
  name: string;
  own: boolean;
  /** The item's own title, as this person sees it. */
  text: string;
  column: HTMLElement;
  /** The item it would stand in front of; null: the end. */
  before: HTMLElement | null;
}

function put(el: HTMLElement, o: { color: string; own: boolean; idle?: boolean }): void {
  el.style.setProperty('--peer', o.color);
  el.classList.toggle('own', o.own);
  el.classList.toggle('idle', !!o.idle);
}

/** From where it was to where it is, like a caret; in from nothing when it
 *  comes from another column, whose way here the column's edge would cut. */
function glide(el: HTMLElement, was: DOMRect | null): void {
  if (!motionAllowed() || !el.animate) return;
  if (!was) return void el.animate([{ opacity: 0 }, {}], { duration: 120 });
  const r = el.getBoundingClientRect();
  const [x, y] = [was.left - r.left, was.top - r.top];
  if (Math.abs(x) + Math.abs(y) < 1) return;
  el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: Math.min(GLIDE_MS, SPRING.glide.ms), easing: SPRING.glide.easing });
}

/** An absolute child is placed against its card or column. */
function host(el: HTMLElement): void {
  if (!el.hasAttribute('data-peers') && getComputedStyle(el).position === 'static') el.setAttribute('data-peers', '');
}

export class PeerPainter {
  private marks = new Map<number, HTMLElement>();
  private ghosts = new Map<number, HTMLElement>();

  paint(marks: readonly PeerMark[], ghosts: readonly PeerGhost[]): void {
    const nth = new Map<HTMLElement, number>();
    const keep = new Set<number>();
    for (const m of marks) {
      keep.add(m.id);
      const n = nth.get(m.el) ?? 0;
      nth.set(m.el, n + 1);
      let el = this.marks.get(m.id);
      if (!el) {
        el = document.createElement('span');
        el.className = 'peer-mark';
        el.dataset.testid = 'peer-mark';
        el.setAttribute('aria-hidden', 'true');
        this.marks.set(m.id, el);
      }
      if (el.parentElement !== m.el) {
        const near = el.parentElement?.closest('ol, .fb-cards, .vl-win');
        const was = near?.contains(m.el) ? el.getBoundingClientRect() : null;
        host(m.el);
        m.el.append(el);
        glide(el, was);
      }
      put(el, m);
      el.classList.toggle('edit', m.edit);
      el.classList.toggle('drag', m.drag);
      // Two people on one card: one outline inside the other.
      const inset = String(n);
      if (el.style.getPropertyValue('--n') !== inset) el.style.setProperty('--n', inset);
      const tag = m.tag ?? '';
      if (el.dataset.tag !== tag) el.dataset.tag = tag;
      let t = el.firstElementChild as HTMLElement | null;
      if (tag && !t) {
        t = document.createElement('span');
        t.className = 'peer-tag';
        t.dataset.testid = 'peer-tag';
        el.append(t);
      }
      if (t) {
        if (tag && t.textContent !== tag) t.textContent = tag;
        t.classList.toggle('off', !tag);
      }
    }
    drop(this.marks, keep);

    keep.clear();
    for (const g of ghosts) {
      keep.add(g.id);
      let el = this.ghosts.get(g.id);
      if (!el) {
        el = document.createElement(g.column.tagName === 'OL' || g.column.tagName === 'UL' ? 'li' : 'div');
        el.className = 'peer-ghost';
        el.dataset.testid = 'peer-ghost';
        el.setAttribute('aria-hidden', 'true');
        const tag = document.createElement('span');
        tag.className = 'peer-tag';
        el.append(document.createElement('span'), tag);
        this.ghosts.set(g.id, el);
      }
      const [text, tag] = el.children as unknown as [HTMLElement, HTMLElement];
      if (text.textContent !== g.text) text.textContent = g.text;
      if (tag.textContent !== g.name) tag.textContent = g.name;
      put(el, g);
      // An empty column can be lower than a card: then it stands over it.
      const low = g.column.clientHeight < GHOST_H && g.column.parentElement;
      const box = low || g.column;
      const was = el.parentElement === box ? el.getBoundingClientRect() : null;
      if (!was) {
        host(box);
        box.append(el);
      }
      const top = `${low ? g.column.offsetTop : ghostTop(g.column, g.before, el)}px`;
      if (el.style.top !== top || !was) {
        el.style.top = top;
        glide(el, was);
      }
    }
    drop(this.ghosts, keep);
  }

  destroy(): void {
    this.paint([], []);
  }
}

function drop(m: Map<number, HTMLElement>, keep: ReadonlySet<number>): void {
  for (const [id, el] of m) {
    if (keep.has(id)) continue;
    el.remove();
    m.delete(id);
  }
}

/** Over the gap in front of `before`, or after the last item; never past the
 *  column's end, which would make it scroll. */
function ghostTop(column: HTMLElement, before: HTMLElement | null, self: HTMLElement): number {
  let end = 0;
  for (const c of column.children as unknown as HTMLElement[]) if (c !== self && !c.classList.contains('peer-ghost')) end = Math.max(end, c.offsetTop + c.offsetHeight);
  const top = before && column.contains(before) ? before.offsetTop - 4 - GHOST_H / 2 : end + 4;
  return Math.round(Math.max(0, Math.min(top, Math.max(end, column.clientHeight) - GHOST_H)));
}
