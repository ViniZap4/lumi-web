// @vitest-environment jsdom
import { rideTag } from './peer-tags.ts';
import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { EditorView, ViewPlugin, Decoration, WidgetType, type DecorationSet } from '@codemirror/view';
import { ChangeSet, EditorState, StateEffect } from '@codemirror/state';
import { mapEdits, planGlides, remoteCaretGlide, touchesEdit, type CaretPos } from './remote-caret-glide.ts';
import { engine, setMotionLevel } from './motion.ts';

const el = () => document.createElement('span');

describe('planGlides', () => {
  it('glides a known peer that moved, from its old visual position', () => {
    const a = el();
    const next: CaretPos[] = [{ key: 'ana', x: 100, y: 40, el: a }];
    expect(planGlides(new Map([['ana', { x: 20, y: 40, vx: 5, vy: 0 }]]), next)).toEqual([{ el: a, dx: -80, dy: 0, vx: 5, vy: 0 }]);
  });

  it('new peers, peers that did not move, far jumps and ambiguous keys just appear', () => {
    const prev = new Map([['ana', { x: 0, y: 0 }], ['bo', { x: 10, y: 10 }], ['cy', { x: 0, y: 0 }]]);
    const next: CaretPos[] = [
      { key: 'ana', x: 0.2, y: 0, el: el() }, // did not move
      { key: 'bo', x: 10, y: 2000, el: el() }, // another screen
      { key: 'cy', x: 50, y: 0, el: el() }, // same name+colour twice
      { key: 'cy', x: 60, y: 0, el: el() },
      { key: 'dee', x: 5, y: 5, el: el() }, // new
    ];
    expect(planGlides(prev, next)).toEqual([]);
  });
});

describe('edits since the last measure', () => {
  it('a caret at or inside an edited range followed the edit; elsewhere it moved', () => {
    // The peer typed "ab" at 10, then a third party deleted 0..2.
    let e = mapEdits([], ChangeSet.of({ from: 10, insert: 'ab' }, 40));
    expect(e).toEqual([[10, 12]]);
    e = mapEdits(e, ChangeSet.of({ from: 0, to: 2 }, 42));
    expect(e).toEqual([[8, 10], [0, 0]]);
    expect(touchesEdit(10, e)).toBe(true); // right after what they typed
    expect(touchesEdit(8, e)).toBe(true);
    expect(touchesEdit(20, e)).toBe(false); // a pure move elsewhere
    expect(touchesEdit(-1, e)).toBe(false);
  });
});

// ---- plugin over a real EditorView -------------------------------------------
// A stand-in for y-codemirror's remote selections: one caret widget at
// `peerPos`, redrawn on every awareness change (a fresh DOM node each
// time, like the real widget).
class Caret extends WidgetType {
  constructor(readonly pos: number) { super(); }
  eq(o: Caret) { return o.pos === this.pos; }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'cm-ySelectionCaret';
    s.style.borderColor = 'rgb(255, 0, 0)';
    s.dataset.pos = String(this.pos);
    s.dataset.peer = '2';
    return s;
  }
}
const redraw = StateEffect.define<number>();

function setup() {
  let peerPos = 0;
  const listeners = new Set<(c: { added: number[]; updated: number[]; removed: number[] }) => void>();
  const awareness = {
    doc: { clientID: 1 },
    on: (_: 'change', fn: (c: { added: number[]; updated: number[]; removed: number[] }) => void) => void listeners.add(fn),
    off: (_: 'change', fn: (c: { added: number[]; updated: number[]; removed: number[] }) => void) => void listeners.delete(fn),
  };
  const carets = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor() { this.decorations = Decoration.set([Decoration.widget({ widget: new Caret(peerPos) }).range(peerPos)]); }
      update() { this.decorations = Decoration.set([Decoration.widget({ widget: new Caret(peerPos) }).range(peerPos)]); }
    },
    { decorations: (v) => v.decorations },
  );
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const view = new EditorView({ state: EditorState.create({ doc: 'abcdefghijklmnopqrstuvwxyz', extensions: [carets, remoteCaretGlide(awareness)] }), parent });
  // jsdom has no layout: a document position sits at x = 10 px / char.
  view.coordsAtPos = (pos: number) => ({ left: pos * 10, right: pos * 10, top: 0, bottom: 20 });
  const caret = () => view.contentDOM.querySelector<HTMLElement>('.cm-ySelectionCaret')!;
  const measure = () => (view as unknown as { measure(): void }).measure();
  /** The peer moved: redraw (like remote-presence) then notify. */
  const move = (to: number, beforeMeasure?: () => void) => {
    peerPos = to;
    view.dispatch({ effects: redraw.of(to) });
    for (const fn of listeners) fn({ added: [], updated: [2], removed: [] });
    beforeMeasure?.();
    measure();
  };
  /** A document change with no awareness event (peer or local typing). */
  const edit = (from: number, insert: string) => {
    if (peerPos >= from) peerPos += insert.length; // the caret follows the text
    view.dispatch({ changes: { from, insert } });
    measure();
  };
  return { view, caret, move, edit, parent };
}

const proto = HTMLElement.prototype as unknown as { getBoundingClientRect: () => DOMRect };
const realRect = proto.getBoundingClientRect;
// jsdom has no layout: CodeMirror measures text ranges.
const R = Range.prototype as unknown as Record<string, unknown>;
R.getClientRects ??= () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] });
R.getBoundingClientRect ??= () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
afterAll(() => {
  proto.getBoundingClientRect = realRect;
});

describe('remoteCaretGlide', () => {
  let ctx: ReturnType<typeof setup> | null = null;
  // 10 px per character, one line.
  proto.getBoundingClientRect = function (this: HTMLElement) {
    const x = this.dataset?.pos ? Number(this.dataset.pos) * 10 : 0;
    return { left: x, top: 0, right: x + 2, bottom: 20, width: 2, height: 20, x, y: 0, toJSON() {} } as DOMRect;
  };
  afterEach(() => {
    ctx?.view.destroy();
    ctx?.parent.remove();
    ctx = null;
    setMotionLevel('full', null);
    engine.tracks.clear();
  });

  it('an awareness move glides the redrawn caret from where it was (and skips the re-grow)', () => {
    ctx = setup();
    const tag = document.createElement('div');
    tag.className = 'cm-peer-tag';
    tag.dataset.peer = '2';
    ctx.view.scrollDOM.append(tag);
    ctx.move(2); // baseline (positions start stale)
    expect(ctx.caret().style.transform).toBe('');
    ctx.move(8);
    const c = ctx.caret();
    expect(c.classList.contains('cm-ySelectionCaret-glide')).toBe(true);
    // Pushed back to x = 20 from its new x = 80, springing home.
    expect(c.style.transform).toMatch(/^translate3d\(-60(\.00)?px, 0(\.00)?px, 0\)/);
    expect(tag.style.translate).toBe(''); // no room known yet: the tag stays in the pane
  });

  it('the name tag goes with it; a caret that no longer glides leaves it no offset (LUMI-406)', () => {
    ctx = setup();
    const tag = document.createElement('div');
    tag.className = 'cm-peer-tag';
    tag.dataset.peer = '2';
    ctx.view.scrollDOM.append(tag);
    ctx.move(2);
    rideTag(tag, { min: -40, max: 40 });
    ctx.move(8);
    expect(tag.style.translate).toBe('-40.00px 0.00px'); // the caret is at -60: stopped at the pane's edge
    engine.tracks.clear(); // the glide was dropped halfway
    ctx.move(8);
    expect(tag.style.translate).toBe('');
    rideTag(tag, { x: 12 });
    setMotionLevel('reduced', null);
    ctx.move(4);
    expect(tag.style.translate).toBe('');
  });

  const tx = () => {
    const m = /^translate3d\((-?[\d.]+)px/.exec(ctx!.caret().style.transform);
    return m ? Math.round(Number(m[1])) : null;
  };

  it('the next move glides from where the last glide LANDED (regression: it restarted from the old origin)', () => {
    ctx = setup();
    ctx.move(2);
    ctx.move(8); // 20 → 80
    expect(tx()).toBe(-60);
    engine.tracks.clear(); // the glide landed
    ctx.caret().style.removeProperty('transform');
    ctx.move(4); // 80 → 40: starts at +40, not at 20 (-20)
    expect(tx()).toBe(40);
    ctx.move(6); // interrupted at once: still at 80 visually → 80 - 60
    expect(tx()).toBe(20);
  });

  it('a re-created caret interrupted mid-glide starts from its in-flight spot, even once the engine dropped the detached node', () => {
    ctx = setup();
    ctx.move(2);
    ctx.move(8);
    const old = ctx.caret();
    // The spring engine forgets detached nodes on its next frame, which
    // can run between the redraw and our measure.
    ctx.move(4, () => engine.tracks.delete(old));
    expect(ctx.caret()).not.toBe(old);
    expect(tx()).toBe(-20); // visually at 20 (80 - 60) → new spot 40
  });

  it('typing never glides: the caret lands right at the edit', () => {
    ctx = setup();
    ctx.move(2);
    ctx.edit(2, 'x'); // the peer types at its caret...
    ctx.move(3); // ...and its cursor update follows
    expect(ctx.caret().style.transform).toBe('');
    expect(ctx.caret().classList.contains('cm-ySelectionCaret-glide')).toBe(false);
  });

  it('a pure move right after typing still glides, from the spot the text carried the caret to', () => {
    ctx = setup();
    ctx.move(2);
    ctx.edit(0, 'xy'); // text inserted before it: the caret now sits at 4 (x = 40)
    ctx.move(9); // no wait: 40 → 90
    expect(tx()).toBe(-50);
  });

  it('a doc change alone never measures (the typing path stays free of layout reads)', () => {
    ctx = setup();
    ctx.move(2);
    let reads = 0;
    const orig = ctx.view.requestMeasure.bind(ctx.view);
    ctx.view.requestMeasure = ((r?: Parameters<typeof orig>[0]) => {
      if (r && r.key !== undefined) reads++;
      orig(r);
    }) as typeof orig;
    for (let i = 0; i < 5; i++) ctx.edit(i, 'a');
    expect(reads).toBe(0);
  });

  it('Reduce Motion: no glide', () => {
    ctx = setup();
    setMotionLevel('reduced', null);
    ctx.move(2);
    ctx.move(8);
    expect(ctx.caret().style.transform).toBe('');
    expect(ctx.caret().classList.contains('cm-ySelectionCaret-glide')).toBe(false);
  });
});
