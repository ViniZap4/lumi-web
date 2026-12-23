// Remote collaborator carets GLIDE to their new position instead of
// jumping (docs/DESIGN-LANGUAGE.md §6.6 / §6.10 #11).
//
// remote-presence.ts moves a peer's caret widget on every awareness
// move. After the redraw we measure each caret (CodeMirror's measure
// phase: reads, then writes), and a caret whose peer moved is pushed
// back to where it was drawn before and springs home on the `glide`
// spring (lib/motion.ts). The peer's name tag (lib/peer-tags.ts) is given
// the same offset, so it travels with it.
//
// Where a caret "was" is its LAST LAYOUT position (where the previous
// glide landed, not where it started) plus whatever offset is still in
// flight. That spot is kept as a document position (mapped through
// every edit, local or remote) and resolved with coordsAtPos at the
// next move, so a pure move right after typing — or after a resize,
// a reflow, a line inserted above — still glides from the right place.
//
// Rules:
//  - Only awareness moves glide, never document changes: a caret that
//    lands inside / next to a range edited since the last measure (the
//    peer typing, a remote edit) just moves. Edits only map positions;
//    nothing is measured on the typing path.
//  - ≤ 220 ms: the glide lands on its first pass through the target
//    (after ≥ 100 ms of rise) or at 220 ms, whichever comes first.
//  - Interruptible: a move mid-glide starts from the caret's current
//    visual position and keeps its velocity.
//  - Reduce Motion (OS or Movimento: reduzido): nothing is measured or
//    animated.

import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import type { ChangeDesc, Extension } from '@codemirror/state';
import { carryTag } from './peer-tags.ts';
import { engine, motionAllowed, springTo, stopSpring, valueOf, velocityOf } from './motion.ts';

/** Max glide time; the spring's tail past it snaps (it is < 1 px). */
export const CARET_GLIDE_MS = 220;
/** Longer jumps (another screen, a far line) just appear. */
export const CARET_GLIDE_MAX_PX = 900;

export interface CaretPos {
  key: string;
  /** Layout position relative to the editor content (transform excluded). */
  x: number;
  y: number;
  el: HTMLElement;
}

export interface CaretGlide {
  el: HTMLElement;
  /** Offset to start from (old visual position − new layout position). */
  dx: number;
  dy: number;
  /** Carried velocity (px / s) from a glide that was interrupted. */
  vx: number;
  vy: number;
}

/**
 * Which carets glide, and from where. `prev` holds the last VISUAL
 * position per peer key (layout + any in-flight offset). Ambiguous keys
 * (two carets of one client) never glide.
 */
export function planGlides(
  prev: ReadonlyMap<string, { x: number; y: number; vx?: number; vy?: number }>,
  next: readonly CaretPos[],
  maxDist = CARET_GLIDE_MAX_PX,
): CaretGlide[] {
  const count = new Map<string, number>();
  for (const c of next) count.set(c.key, (count.get(c.key) ?? 0) + 1);
  const out: CaretGlide[] = [];
  for (const c of next) {
    if (count.get(c.key) !== 1) continue;
    const p = prev.get(c.key);
    if (!p) continue;
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.5 || d > maxDist) continue;
    out.push({ el: c.el, dx, dy, vx: p.vx ?? 0, vy: p.vy ?? 0 });
  }
  return out;
}

/** Ranges edited since the last measure, kept in current-doc coordinates. */
export type Edits = [from: number, to: number][];

/** Map `edits` through a change and add the ranges it touched. */
export function mapEdits(edits: Edits, changes: ChangeDesc): Edits {
  const out: Edits = edits.map(([a, b]) => [changes.mapPos(a, -1), changes.mapPos(b, 1)]);
  changes.iterChangedRanges((_fa, _ta, fb, tb) => void out.push([fb, tb]));
  return out;
}

/** A caret at `pos` follows an edit (typing, a remote change) when it
 *  sits inside or right at the edge of one: that move never glides. */
export function touchesEdit(pos: number, edits: Edits): boolean {
  return edits.some(([a, b]) => pos >= a && pos <= b);
}

function inFlight(el: HTMLElement): { x: number; y: number; vx: number; vy: number } {
  return { x: valueOf(el, 'x'), y: valueOf(el, 'y'), vx: velocityOf(el, 'x'), vy: velocityOf(el, 'y') };
}

/** Whose caret a widget is (one person may be here twice). */
const caretKey = (el: HTMLElement): string => el.dataset.peer ?? '';

interface AwarenessLike {
  doc: { clientID: number };
  on(ev: 'change', fn: (ch: { added: number[]; updated: number[]; removed: number[] }) => void): void;
  off(ev: 'change', fn: (ch: { added: number[]; updated: number[]; removed: number[] }) => void): void;
}

/** Where a peer's caret was drawn at the last measure. */
interface Baseline {
  el: HTMLElement;
  /** Document position of the widget, mapped through every edit since. */
  pos: number;
  /** Caret layout centre − coordsAtPos(pos) centre (shape, margins). */
  ox: number;
  oy: number;
}

interface MeasuredCaret extends CaretPos {
  pos: number;
  /** coordsAtPos(pos) centre, content-relative (null: not rendered). */
  at: { x: number; y: number } | null;
}

interface Measured {
  carets: MeasuredCaret[];
  /** Previous LAYOUT position per key, resolved against today's layout. */
  prev: Map<string, { x: number; y: number }>;
}

class CaretGlidePlugin {
  private base = new Map<string, Baseline>();
  private edits: Edits = [];
  /** In-flight offsets captured at the move: the redraw may have
   *  detached a gliding caret, and the spring engine drops a detached
   *  node's track on its next frame — before our measure runs. */
  private flight = new Map<HTMLElement, { x: number; y: number; vx: number; vy: number }>();
  private readonly onChange: (ch: { added: number[]; updated: number[]; removed: number[] }) => void;

  constructor(
    private readonly view: EditorView,
    private readonly awareness: AwarenessLike | null,
  ) {
    this.onChange = ({ added, updated, removed }) => {
      const me = this.awareness?.doc.clientID;
      if (![...added, ...updated, ...removed].some((id) => id !== me)) return;
      for (const b of this.base.values()) if (!this.flight.has(b.el) && engine.tracks.has(b.el)) this.flight.set(b.el, inFlight(b.el));
      this.schedule(true);
    };
    this.awareness?.on('change', this.onChange);
    // First baseline, off any input path.
    this.schedule(false);
  }

  update(u: ViewUpdate): void {
    // Typing (local or remote): map the remembered positions, no layout
    // read. Geometry changes need nothing: positions resolve at the move.
    if (!u.docChanged || !this.base.size) return;
    for (const b of this.base.values()) b.pos = u.changes.mapPos(b.pos, 1);
    this.edits = mapEdits(this.edits, u.changes);
  }

  private schedule(glide: boolean): void {
    if (!motionAllowed()) {
      this.base.clear();
      this.edits = [];
      this.flight.clear();
      this.rest();
      return;
    }
    this.view.requestMeasure<Measured>({
      key: this,
      read: () => this.read(),
      write: (m) => this.write(m, glide),
    });
  }

  private read(): Measured {
    const view = this.view;
    const content = view.contentDOM;
    const els = content.querySelectorAll<HTMLElement>('.cm-ySelectionCaret');
    const prev = new Map<string, { x: number; y: number }>();
    if (!els.length) return { carets: [], prev };
    const base = content.getBoundingClientRect();
    const len = view.state.doc.length;
    const centre = (pos: number) => {
      const r = view.coordsAtPos(Math.min(pos, len), 1);
      return r ? { x: r.left - base.left, y: (r.top + r.bottom) / 2 - base.top } : null;
    };
    const carets: MeasuredCaret[] = [];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      let pos = -1;
      try {
        pos = view.posAtDOM(el);
      } catch {
        // not in the doc view (being torn down)
      }
      carets.push({
        key: caretKey(el),
        x: r.left - base.left - valueOf(el, 'x'),
        // Vertical centre: the arrival grow (scaleY) keeps it fixed.
        y: r.top + r.height / 2 - base.top - valueOf(el, 'y'),
        el,
        pos,
        at: pos < 0 ? null : centre(pos),
      });
    }
    for (const [key, b] of this.base) {
      const at = centre(b.pos);
      if (at) prev.set(key, { x: at.x + b.ox, y: at.y + b.oy });
    }
    return { carets, prev };
  }

  private write(m: Measured, glide: boolean): void {
    if (glide && motionAllowed() && m.prev.size) {
      // Previous VISUAL position = previous layout + offset in flight.
      const from = new Map<string, { x: number; y: number; vx: number; vy: number }>();
      for (const [key, p] of m.prev) {
        const el = this.base.get(key)!.el;
        const f = engine.tracks.has(el) ? inFlight(el) : (this.flight.get(el) ?? { x: 0, y: 0, vx: 0, vy: 0 });
        from.set(key, { x: p.x + f.x, y: p.y + f.y, vx: f.vx, vy: f.vy });
      }
      // A caret that followed an edit (the peer typing) just moves.
      const movers = m.carets.filter((c) => !touchesEdit(c.pos, this.edits));
      const glides = planGlides(from, movers);
      // A caret DOM that was replaced keeps no orphan spring running.
      const live = new Set(m.carets.map((c) => c.el));
      for (const b of this.base.values()) if (!live.has(b.el)) stopSpring(b.el);
      for (const g of glides) this.glide(g);
    }
    this.rest();
    const next = new Map<string, Baseline>();
    for (const c of m.carets) {
      if (c.pos < 0 || !c.at) continue;
      next.set(c.key, { el: c.el, pos: c.pos, ox: c.x - c.at.x, oy: c.y - c.at.y });
    }
    this.base = next;
    this.edits = [];
    this.flight.clear();
  }

  /** The peer's name tag keeps the caret's offset. */
  private carry(el: HTMLElement, x: number, y: number): void {
    carryTag(this.view, caretKey(el), x, y);
  }

  /** A caret that doesn't glide leaves its tag no offset of an older one. */
  private rest(): void {
    for (const el of this.view.contentDOM.querySelectorAll<HTMLElement>('.cm-ySelectionCaret')) if (!engine.tracks.has(el)) this.carry(el, 0, 0);
  }

  private glide(g: CaretGlide): void {
    g.el.classList.add('cm-ySelectionCaret-glide');
    const t0 = engine.now();
    let done = false;
    springTo(g.el, { x: 0, y: 0 }, {
      spring: 'glide',
      from: { x: g.dx, y: g.dy },
      absolute: true,
      jump: true,
      velocity: { x: g.vx, y: g.vy },
      // Lands on its first pass through the target (after the rise) or
      // at the 220 ms cap, whichever comes first: never a visible snap,
      // never longer than the budget.
      render: (node, v) => {
        if (!done) {
          const t = engine.now() - t0;
          done = t >= CARET_GLIDE_MS || (t >= 100 && v.x * g.dx + v.y * g.dy <= 0);
          if (done) queueMicrotask(() => stopSpring(node));
        }
        if (done) node.style.removeProperty('transform');
        else node.style.transform = `translate3d(${v.x.toFixed(2)}px, ${v.y.toFixed(2)}px, 0)`;
        this.carry(node, done ? 0 : v.x, done ? 0 : v.y);
      },
    });
  }

  destroy(): void {
    this.awareness?.off('change', this.onChange);
    for (const b of this.base.values()) stopSpring(b.el);
  }
}

/** Gliding remote carets; add AFTER remotePresence (its widgets must exist). */
export function remoteCaretGlide(awareness: AwarenessLike | null): Extension {
  if (!awareness) return [];
  return ViewPlugin.define((view) => new CaretGlidePlugin(view, awareness));
}
