// The name tags of the other people in the editor. They float over the text in
// a layer of their own, one element per peer, and move as a whole: the text
// under them is never painted again for it. Inside the text they were cut at
// the pane's edge, made it scroll sideways, and could leave a piece behind
// where the caret had been (LUMI-406).
//
// A tag sits above its caret; below it when there is no room, or when it would
// cover the line the person is typing on or another tag; and nowhere when
// neither side is free, or something outside the editor covers it.

import type { EditorView } from '@codemirror/view';
import { valueOf } from './motion.ts';

export interface PeerTag {
  name: string;
  color: string;
}
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Free space kept to the pane's sides. */
const EDGE = 4;
const MAX_WIDTH = 240;
/** The fade out (editor-theme.ts), then the element goes. */
const FADE_MS = 200;

const meets = (a: Rect, b: Rect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Where the tag of a caret goes, or null: nowhere. */
export function placeTag(caret: Rect, size: { width: number; height: number }, pane: Rect, avoid: readonly Rect[]): { box: Rect; below: boolean; aside: boolean } | null {
  if (caret.bottom <= pane.top || caret.top >= pane.bottom || caret.right < pane.left || caret.left > pane.right) return null;
  const left = Math.max(pane.left + EDGE, Math.min(caret.left, pane.right - EDGE - size.width));
  for (const below of [false, true]) {
    const top = below ? caret.bottom + 3 : caret.top + 2 - size.height;
    const box = { left, top, right: left + size.width, bottom: top + size.height };
    if (box.top >= pane.top && box.bottom <= pane.bottom && !avoid.some((r) => meets(r, box))) return { box, below, aside: Math.abs(left - caret.left) > 1 };
  }
  return null;
}

/** The tag of a peer, if it has one now. */
export const tagOf = (view: EditorView, peer: string): HTMLElement | null => view.scrollDOM.querySelector<HTMLElement>(`.cm-peer-tag[data-peer="${peer}"]`);

/** The glide of a tag's caret, and how far the tag may follow it and still be
 *  whole in the pane: outside, it would make the pane scroll. */
interface Ride {
  x: number;
  y: number;
  min: number;
  max: number;
}
const rides = new WeakMap<HTMLElement, Ride>();

export function rideTag(el: HTMLElement, to: Partial<Ride>): void {
  const r = { x: 0, y: 0, min: 0, max: 0, ...rides.get(el), ...to };
  rides.set(el, r);
  const x = Math.max(r.min, Math.min(r.max, r.x));
  el.style.translate = x || r.y ? `${x.toFixed(2)}px ${r.y.toFixed(2)}px` : '';
}

/** Moves a peer's tag, if there is one, as far as its caret is from its place. */
export function carryTag(view: EditorView, peer: string, x: number, y: number): void {
  const el = tagOf(view, peer);
  if (el) rideTag(el, { x, y });
}

export class PeerTags {
  private readonly layer = document.createElement('div');
  private readonly els = new Map<number, HTMLElement>();
  /** The ones that fade out. */
  private readonly leaving = new Map<number, ReturnType<typeof setTimeout>>();
  private first: number | null = null;

  constructor(private readonly view: EditorView) {
    this.layer.className = 'cm-peer-tags';
    this.layer.setAttribute('aria-hidden', 'true');
    view.scrollDOM.append(this.layer);
  }

  /** The tags to show now. `live`: the peers still here; `first`: the one
   *  asked for, which gets its place before the others. */
  set(tags: ReadonlyMap<number, PeerTag>, live: ReadonlySet<number>, first: number | null): void {
    this.first = first;
    for (const id of [...this.els.keys()]) {
      if (tags.has(id)) continue;
      if (!live.has(id)) this.drop(id);
      else if (!this.leaving.has(id)) {
        this.els.get(id)!.classList.remove('on');
        this.leaving.set(id, setTimeout(() => this.drop(id), FADE_MS));
      }
    }
    for (const [id, { name, color }] of tags) {
      clearTimeout(this.leaving.get(id));
      this.leaving.delete(id);
      let el = this.els.get(id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cm-peer-tag';
        el.dataset.peer = String(id);
        el.append(document.createElement('span'));
        this.els.set(id, el);
        this.layer.append(el);
      }
      const pill = el.firstElementChild as HTMLElement;
      if (pill.textContent !== name) pill.textContent = name;
      pill.style.backgroundColor = color;
    }
  }

  private drop(id: number): void {
    clearTimeout(this.leaving.get(id));
    this.leaving.delete(id);
    this.els.get(id)?.remove();
    this.els.delete(id);
  }

  /** Puts every tag by its caret, after the next layout. */
  place(): void {
    if (this.els.size === this.leaving.size) return;
    this.view.requestMeasure({ key: this, read: () => this.read(), write: (rows) => this.write(rows) });
  }

  private read(): { el: HTMLElement; x: number; y: number; max: number; min: number; right: number; at: ReturnType<typeof placeTag> }[] {
    const { view } = this;
    const sc = view.scrollDOM;
    const r = sc.getBoundingClientRect();
    const pane = { left: r.left, top: r.top, right: r.left + sc.clientWidth, bottom: r.top + sc.clientHeight };
    const root = view.root as Document | ShadowRoot;
    const inside = (x: number, y: number): boolean => {
      const hit = root.elementFromPoint(x, y);
      return !!hit && view.dom.contains(hit);
    };
    const avoid: Rect[] = [];
    const mine = view.hasFocus ? view.coordsAtPos(view.state.selection.main.head) : null;
    // Neighbouring lines touch, and a tag reaches 2 px into its own.
    if (mine) avoid.push({ left: -Infinity, right: Infinity, top: mine.top + 3, bottom: mine.bottom - 3 });
    const max = Math.max(0, Math.min(MAX_WIDTH, sc.clientWidth - 2 * EDGE));
    const ids = [...this.els.keys()].filter((id) => !this.leaving.has(id)).sort((a, b) => Number(b === this.first) - Number(a === this.first) || a - b);
    return ids.map((id) => {
      const el = this.els.get(id)!;
      const c = view.contentDOM.querySelector<HTMLElement>(`.cm-ySelectionCaret[data-peer="${id}"]`);
      let at: ReturnType<typeof placeTag> = null;
      if (c) {
        // Where the caret lands: without its glide, nor the grow it arrives with.
        const b = c.getBoundingClientRect();
        const mid = (b.top + b.bottom) / 2 - valueOf(c, 'y');
        const left = b.left - valueOf(c, 'x');
        const half = c.offsetHeight / 2;
        at = placeTag({ left, right: left + b.width, top: mid - half, bottom: mid + half }, { width: Math.min(el.offsetWidth, max), height: el.offsetHeight }, pane, avoid);
        if (at) {
          const y = (at.box.top + at.box.bottom) / 2;
          if (!inside(Math.min(left + 1, pane.right - 1), mid) || !inside(at.box.left + 1, y) || !inside(at.box.right - 1, y)) at = null;
          else avoid.push(at.box);
        }
      }
      const min = at ? Math.min(0, pane.left + EDGE - at.box.left) : 0;
      const right = at ? Math.max(0, pane.right - EDGE - at.box.right) : 0;
      return { el, max, at, min, right, x: at ? at.box.left - r.left + sc.scrollLeft : 0, y: at ? at.box.top - r.top + sc.scrollTop : 0 };
    });
  }

  private write(rows: ReturnType<PeerTags['read']>): void {
    for (const { el, x, y, max, min, right, at } of rows) {
      el.style.maxWidth = `${max}px`;
      el.classList.toggle('on', !!at);
      if (!at) continue;
      el.classList.toggle('below', at.below);
      el.classList.toggle('aside', at.aside);
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      rideTag(el, { min, max: right });
    }
  }

  destroy(): void {
    for (const id of [...this.els.keys()]) this.drop(id);
    this.layer.remove();
  }
}
