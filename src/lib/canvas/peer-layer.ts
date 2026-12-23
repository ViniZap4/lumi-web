// The other people on a canvas: their pointer, what they have selected or
// are editing, the blocks they are moving, and the line they are drawing.
//
// Plain DOM, not Svelte: a peer's move writes one transform, and no block of
// the canvas is rendered for it. The layer sits inside the canvas's world, so
// pan and zoom carry it without any work here. It takes no pointer events and
// is hidden from assistive technology (the discs in the header say who is here).

import { DONE_MS, PeerClock, selOf, type CanvasAt, type CanvasDrag, type LivePeer } from '../live-presence.ts';
import { motionAllowed, springTo, stopSpring } from '../motion.ts';
import { curve, sidePoint, toScreen, toWorld, type Rect, type Viewport } from './canvas-view.ts';

/** At rest within 220 ms, without going past the place. */
const GLIDE = { stiffness: 1600, damping: 80 };
/** More blocks than this move as empty boxes. */
const MAX_COPIES = 12;
/** The marks at the edge: their middle is this far inside. */
const EDGE = 15;
/** A peer's numbers may be huge: no line longer than this (it is dashed: the
 *  cost is its length), no block drawn larger unless it is. World units. */
const FAR = 20_000;

type Rects = ReadonlyMap<string, Rect>;
const box = (n: Rect): Rect => ({ x: n.x, y: n.y, width: n.width, height: n.height });
const near = (a: Rect, b: Rect): boolean => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
const moved = (r: Rect, d: CanvasDrag): Rect => ({ x: r.x + d.dx, y: r.y + d.dy, width: Math.max(1, r.width + (d.dw ?? 0)), height: Math.max(1, r.height + (d.dh ?? 0)) });

/** One person's drag as drawn here. The places the blocks had are fixed when
 *  the drag is first seen: an edit that arrives meanwhile never moves the
 *  drawing twice. */
export class Ghost {
  /** Where the blocks were. */
  start: Map<string, Rect> | null = null;
  private key = '';
  private doneAt = 0;
  private over = false;

  /** The drag to draw now, or null. */
  step(d: CanvasDrag | undefined, base: Rects, now: number): CanvasDrag | null {
    if (!d) {
      this.start = null;
      return null;
    }
    const key = d.ids.join('\0');
    if (!this.start || key !== this.key || (this.doneAt && !d.done)) {
      this.key = key;
      this.doneAt = 0;
      this.start = new Map(d.ids.flatMap((id) => (base.has(id) ? [[id, box(base.get(id)!)]] : [])));
      // Seen for the first time when it was already dropped: the edit came
      // before, and the blocks are where they should be.
      this.over = !!d.done;
    }
    if (d.done && !this.doneAt) this.doneAt = now;
    if (this.over) return null;
    const here = [...this.start].filter(([id]) => base.has(id));
    const changed = here.length < this.start.size || here.some(([id, r]) => !near(base.get(id)!, r));
    if (d.done && (changed || now >= this.doneAt + DONE_MS)) {
      this.over = true;
      return null;
    }
    return here.length && !here.every(([id, r]) => near(base.get(id)!, moved(r, d))) ? d : null;
  }

  /** When a dropped drag goes by itself. */
  get next(): number {
    return this.start && this.doneAt && !this.over ? this.doneAt + DONE_MS : Infinity;
  }
}

interface Hand {
  el: HTMLElement;
  tag: HTMLElement;
  /** Where it goes, and where it is drawn. */
  to: { x: number; y: number } | null;
  at: { x: number; y: number };
  ghost: Ghost;
  /** The moved blocks, all in one element: one transform moves them. */
  group: HTMLElement | null;
  groupStart: Map<string, Rect> | null;
  off: { x: number; y: number };
  boxes: Map<string, HTMLElement>;
  /** The mark at the canvas's edge, for a pointer that is out of sight. */
  edge: HTMLElement | null;
  name: string;
  line: SVGPathElement | null;
  from: { rect: Rect; side: 'top' | 'right' | 'bottom' | 'left' } | null;
}

export interface LayerWords {
  someone: string;
  you: string;
  editing: (name: string) => string;
}

const SVG = 'http://www.w3.org/2000/svg';
function css(el: HTMLElement | SVGElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}

export class PeerLayer {
  private readonly hands = new Map<number, Hand>();
  private readonly clock = new PeerClock();
  /** Blocks somebody is moving: faint where they still are. */
  private faint = new Set<HTMLElement>();
  /** When to look again without a change (Infinity: not at all). */
  next = Infinity;

  constructor(
    /** Outlines and moved blocks. */
    private readonly boxes: HTMLElement,
    /** Pointers. */
    private readonly pointers: HTMLElement,
    private readonly lines: SVGElement,
    /** The canvas, to copy a block that moves. */
    private readonly root: HTMLElement,
    private readonly words: LayerWords,
  ) {}

  /** `nodes`: as drawn here (with this person's own drag); `base`: as saved. */
  update(peers: readonly LivePeer[], nodes: Rects, base: Rects, now: number): void {
    // The own other window has its name here too: there is nothing to hover.
    const time = this.clock.see(peers.map((p) => ({ ...p, own: false })), now);
    this.next = this.clock.next;
    const outlines = new Map<string, number>();
    const moving = new Set<string>();
    const here = new Set<number>();
    for (const p of peers) {
      if (p.at?.v !== 'canvas') continue;
      here.add(p.id);
      const h = this.hand(p.id);
      const t = time.get(p.id)!;
      const name = p.own ? this.words.you : p.name || this.words.someone;
      for (const el of [h.el, h.group, h.edge]) this.dress(el, p, t.dim);
      h.name = name;
      if (h.tag.textContent !== name) h.tag.textContent = name;
      h.el.classList.toggle('named', t.tag);
      this.drag(h, p, base, now, t.dim, moving);
      this.point(h, p.at, nodes, p.color);
      this.outline(h, p, p.at, nodes, name, t.dim, outlines);
    }
    for (const [id, h] of this.hands) if (!here.has(id)) this.drop(id, h);
    this.fade(moving);
  }

  /** A small disc at the edge, on the side where somebody out of sight is.
   *  `w`, `h`, `top`: the part of the screen the canvas shows. */
  edges(view: Viewport, w: number, h: number, top: number): void {
    for (const p of this.hands.values()) {
      const s = p.to && toScreen(view, p.to);
      if (!s || !w || (s.x >= 0 && s.x <= w && s.y >= top && s.y <= h)) {
        p.edge?.remove();
        p.edge = null;
        continue;
      }
      if (!p.edge) {
        p.edge = document.createElement('div');
        p.edge.className = 'cp-edge';
        p.edge.append(document.createElement('span'));
        for (const c of ['own', 'dim']) p.edge.classList.toggle(c, p.el.classList.contains(c));
        css(p.edge, '--peer', p.el.style.getPropertyValue('--peer'));
        this.pointers.append(p.edge);
      }
      const letter = ([...p.name][0] ?? '').toUpperCase();
      const span = p.edge.firstElementChild!;
      if (span.textContent !== letter) span.textContent = letter;
      const at = toWorld(view, { x: Math.max(EDGE, Math.min(w - EDGE, s.x)), y: Math.max(top + EDGE, Math.min(h - EDGE, s.y)) });
      css(p.edge, 'transform', `translate3d(${at.x.toFixed(2)}px, ${at.y.toFixed(2)}px, 0)`);
    }
  }

  private dress(el: HTMLElement | null, p: LivePeer, dim: boolean): void {
    if (!el) return;
    css(el, '--peer', p.color);
    el.classList.toggle('own', p.own);
    el.classList.toggle('dim', dim);
  }

  private hand(id: number): Hand {
    const known = this.hands.get(id);
    if (known) return known;
    const el = document.createElement('div');
    el.className = 'cp-hand';
    el.dataset.peer = String(id);
    el.hidden = true;
    const inner = document.createElement('div');
    inner.className = 'cp-hand-in';
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 18 20');
    const arrow = document.createElementNS(SVG, 'path');
    arrow.setAttribute('d', 'M1.5 1.5 L1.5 15.5 L5.6 11.9 L8.3 18 L11.2 16.7 L8.5 10.8 L14 10.6 Z');
    svg.append(arrow);
    const tag = document.createElement('span');
    tag.className = 'cp-tag';
    inner.append(svg, tag);
    el.append(inner);
    this.pointers.append(el);
    const h: Hand = { el, tag, to: null, at: { x: 0, y: 0 }, ghost: new Ghost(), group: null, groupStart: null, off: { x: 0, y: 0 }, boxes: new Map(), edge: null, name: '', line: null, from: null };
    this.hands.set(id, h);
    return h;
  }

  // ---- pointer and line ----------------------------------------------------------

  private point(h: Hand, at: CanvasAt, nodes: Rects, color: string): void {
    const to = at.x === undefined ? null : { x: at.x, y: at.y! };
    const from = to && at.link ? nodes.get(at.link.from) : undefined;
    h.from = from ? { rect: from, side: at.link!.side } : null;
    if (h.from && !h.line) {
      h.line = document.createElementNS(SVG, 'path');
      h.line.setAttribute('class', 'cp-line');
      this.lines.append(h.line);
    } else if (!h.from) {
      h.line?.remove();
      h.line = null;
    }
    if (h.line) css(h.line, '--peer', color);
    const was = h.to;
    h.to = to;
    if (!to) {
      if (was) {
        stopSpring(h.el);
        h.el.hidden = true;
      }
      return;
    }
    h.el.hidden = false;
    const draw = (x: number, y: number): void => {
      h.at = { x, y };
      h.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      if (h.line && h.from) {
        const s = sidePoint(h.from.rect, h.from.side);
        h.line.setAttribute('d', Math.hypot(x - s.x, y - s.y) > FAR ? '' : curve(s, h.from.side, h.at, null).d);
      }
    };
    // Back after it was away: it appears there.
    if (!was || !motionAllowed()) {
      stopSpring(h.el);
      draw(to.x, to.y);
    } else if (was.x !== to.x || was.y !== to.y) {
      springTo(h.el, to, { spring: GLIDE, from: h.at, absolute: true, render: (_el, v) => draw(v.x, v.y) });
    } else if (h.line) draw(h.at.x, h.at.y);
  }

  // ---- blocks that move -------------------------------------------------------------

  private drag(h: Hand, p: LivePeer, base: Rects, now: number, dim: boolean, moving: Set<string>): void {
    const d = h.ghost.step((p.at as CanvasAt).drag, base, now);
    this.next = Math.min(this.next, h.ghost.next);
    if (!d) {
      if (h.group) {
        stopSpring(h.group);
        h.group.remove();
        h.group = null;
      }
      return;
    }
    const start = h.ghost.start!;
    if (!h.group || h.groupStart !== start) {
      if (h.group) stopSpring(h.group);
      h.group?.remove();
      h.group = this.copies(start);
      h.groupStart = start;
      h.off = { x: 0, y: 0 };
      this.boxes.append(h.group);
      this.dress(h.group, p, dim);
    }
    for (const id of start.keys()) moving.add(id);
    if (d.dw !== undefined || h.group.dataset.sized) {
      h.group.dataset.sized = '1';
      [...start.values()].forEach((r, i) => {
        const to = moved(r, d);
        const el = h.group!.children[i] as HTMLElement;
        css(el, 'width', `${Math.min(to.width, Math.max(r.width, FAR))}px`);
        css(el, 'height', `${Math.min(to.height, Math.max(r.height, FAR))}px`);
      });
    }
    const g = h.group;
    const draw = (x: number, y: number): void => {
      h.off = { x, y };
      g.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    };
    const last = g.dataset.to;
    const to = `${d.dx} ${d.dy}`;
    if (last === to) return;
    g.dataset.to = to;
    if (motionAllowed()) springTo(g, { x: d.dx, y: d.dy }, { spring: GLIDE, from: h.off, absolute: true, render: (_el, v) => draw(v.x, v.y) });
    else {
      stopSpring(g);
      draw(d.dx, d.dy);
    }
  }

  private copies(start: ReadonlyMap<string, Rect>): HTMLElement {
    const group = document.createElement('div');
    group.className = 'cp-moved';
    const found = start.size <= MAX_COPIES ? this.blocks(start) : new Map<string, HTMLElement>();
    for (const [id, r] of start) {
      const src = found.get(id);
      const el = src ? copyOf(src) : document.createElement('div');
      el.classList.add('cp-ghost');
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.width = `${r.width}px`;
      el.style.height = `${r.height}px`;
      group.append(el);
    }
    return group;
  }

  /** The blocks on screen with these ids (an id is a peer's word: compared,
   *  never put into a selector). */
  private blocks(ids: { has(id: string): boolean }): Map<string, HTMLElement> {
    const out = new Map<string, HTMLElement>();
    for (const el of this.root.querySelectorAll<HTMLElement>('.cv-node[data-node-id]')) if (ids.has(el.dataset.nodeId!)) out.set(el.dataset.nodeId!, el);
    return out;
  }

  private fade(moving: ReadonlySet<string>): void {
    if (!moving.size && !this.faint.size) return;
    const now = new Set(moving.size ? this.blocks(moving).values() : []);
    for (const el of this.faint) if (!now.has(el)) el.removeAttribute('data-peer-moving');
    for (const el of now) if (!this.faint.has(el)) el.setAttribute('data-peer-moving', '');
    this.faint = now;
  }

  // ---- outlines ----------------------------------------------------------------------

  private outline(h: Hand, p: LivePeer, at: CanvasAt, nodes: Rects, name: string, dim: boolean, count: Map<string, number>): void {
    const ids = new Set(selOf(at));
    if (at.edit) ids.add(at.edit);
    // Moving: the outline is on the drawing that moves.
    if (h.group) for (const id of h.ghost.start!.keys()) ids.delete(id);
    for (const [id, el] of h.boxes) {
      if (ids.has(id) && nodes.has(id)) continue;
      el.remove();
      h.boxes.delete(id);
    }
    for (const id of ids) {
      const r = nodes.get(id);
      if (!r) continue;
      let el = h.boxes.get(id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'cp-box';
        el.dataset.peer = String(p.id);
        h.boxes.set(id, el);
        this.boxes.append(el);
      }
      this.dress(el, p, dim);
      // Two people on one block: one outline outside the other.
      const n = count.get(id) ?? 0;
      count.set(id, n + 1);
      css(el, '--n', String(n));
      css(el, 'transform', `translate(${r.x}px, ${r.y}px)`);
      css(el, 'width', `${r.width}px`);
      css(el, 'height', `${r.height}px`);
      const words = at.edit === id ? (p.own ? name : this.words.editing(name)) : '';
      let tag = el.firstElementChild as HTMLElement | null;
      if (words && !tag) {
        tag = document.createElement('span');
        tag.className = 'cp-tag';
        el.append(tag);
      } else if (!words) tag?.remove();
      if (words && tag && tag.textContent !== words) tag.textContent = words;
    }
  }

  private drop(id: number, h: Hand): void {
    stopSpring(h.el);
    h.el.remove();
    if (h.group) stopSpring(h.group);
    h.group?.remove();
    h.line?.remove();
    h.edge?.remove();
    for (const el of h.boxes.values()) el.remove();
    this.hands.delete(id);
  }

  destroy(): void {
    for (const [id, h] of this.hands) this.drop(id, h);
    this.fade(new Set());
  }
}

/** A block as it looks now, without anything that acts, plays or loads. */
function copyOf(src: HTMLElement): HTMLElement {
  const el = src.cloneNode(true) as HTMLElement;
  el.querySelectorAll('.cv-handle, .cv-resize, textarea, input, iframe, video, audio').forEach((x) => x.remove());
  for (const x of [el, ...el.querySelectorAll('[id], [data-testid]')]) {
    x.removeAttribute('id');
    x.removeAttribute('data-testid');
  }
  el.removeAttribute('data-node-id');
  el.removeAttribute('data-peer-moving');
  el.classList.remove('sel');
  el.setAttribute('inert', '');
  return el;
}
