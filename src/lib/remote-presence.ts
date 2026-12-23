// Collaborator presence in the editor (CRDT client protocol §4.5):
// publishes the local selection + editing mode over awareness and draws
// every peer's selection and mode-shaped caret. Replaces y-codemirror's
// yRemoteSelections (same DOM class names, so the theme and the caret
// glide keep working) with three differences:
//
//  - Shape: a peer in vim NORMAL / VISUAL gets a block over the
//    character under their cursor, REPLACE an underline, INSERT (or no
//    vim) the thin line (lib/presence-shape.ts, shared vectors).
//  - The caret DOM is reused across moves (`updateDOM`): no re-created
//    widget per awareness tick, so the glide measures a stable element.
//  - The name tag (lib/peer-tags.ts) is not part of the text: inside it,
//    it was cut at the pane's edge, made the pane scroll sideways, and a
//    browser could leave a piece of it behind when the caret moved on.
//    A timer drives it, not a CSS animation: it shows while the peer moves
//    or types and hides after LABEL_HOLD_MS, also under Reduce Motion.
//  - The person's own other window (same `self`, lib/presence-self.ts: a hint that
//    chooses this label and nothing else) has a calmer caret and
//    says who it is only when pointed at.

import * as Y from 'yjs';
import { Annotation, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { PeerTags, type PeerTag } from './peer-tags.ts';
import t from './i18n/catalog/editor.ts';
import { MAX_CARETS, MAX_NAMES, peerName, safeColor } from './presence-user.ts';
import { caretCell, charLength, peerMode, type CaretShape, type PeerMode } from './presence-shape.ts';

/** The name tag holds this long after the peer's last move. */
export const LABEL_HOLD_MS = 1500;
/** A caret still this long dims. */
export const IDLE_MS = 12_000;
/** Mode changes reach awareness at most this often (trailing edge kept). */
export const MODE_THROTTLE_MS = 100;

type ChangeEv = { added: number[]; updated: number[]; removed: number[] };

/** The slice of y-protocols' Awareness this module uses. */
export interface PresenceAwareness {
  doc: Y.Doc;
  clientID: number;
  getLocalState(): Record<string, unknown> | null;
  setLocalStateField(field: string, value: unknown): void;
  getStates(): Map<number, Record<string, unknown>>;
  on(ev: 'change', fn: (ch: ChangeEv) => void): void;
  off(ev: 'change', fn: (ch: ChangeEv) => void): void;
}

const presenceTick = Annotation.define<boolean>();

interface CaretSpec {
  peer: number;
  color: string;
  shape: CaretShape;
  /** Character a block / underline covers (a space at line end). */
  cell: string | null;
  own: boolean;
  idle: boolean;
}

class PeerCaretWidget extends WidgetType {
  constructor(readonly spec: CaretSpec) {
    super();
  }

  eq(o: PeerCaretWidget): boolean {
    const a = this.spec;
    const b = o.spec;
    return a.peer === b.peer && a.color === b.color && a.shape === b.shape && a.cell === b.cell && a.own === b.own && a.idle === b.idle;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-ySelectionCaret';
    el.setAttribute('aria-hidden', 'true');
    const dot = document.createElement('div');
    dot.className = 'cm-ySelectionCaretDot';
    el.append('⁠', dot, '⁠');
    this.apply(el);
    return el;
  }

  updateDOM(dom: HTMLElement): boolean {
    if (!dom.classList.contains('cm-ySelectionCaret')) return false;
    this.apply(dom);
    return true;
  }

  private apply(el: HTMLElement): void {
    const s = this.spec;
    el.dataset.peer = String(s.peer);
    el.style.backgroundColor = s.color;
    el.style.borderColor = s.color;
    el.style.setProperty('--peer', s.color);
    el.classList.toggle('cm-peer-bar', s.shape === 'bar');
    el.classList.toggle('cm-peer-block', s.shape === 'block');
    el.classList.toggle('cm-peer-underline', s.shape === 'underline');
    el.classList.toggle('cm-peer-own', s.own);
    el.classList.toggle('cm-peer-idle', s.idle);
    let cell = el.querySelector<HTMLElement>('.cm-peer-cell');
    if (s.cell == null) {
      cell?.remove();
    } else {
      if (!cell) {
        cell = document.createElement('span');
        cell.className = 'cm-peer-cell';
        el.append(cell);
      }
      if (cell.textContent !== s.cell) cell.textContent = s.cell;
    }
  }

  get estimatedHeight(): number {
    return -1;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

interface Seen {
  key: string;
  moved: number;
}

/** Label / idle state of one peer at `now`, and when it next changes. */
export function peerTiming(moved: number, now: number): { label: boolean; idle: boolean; next: number } {
  const label = now - moved < LABEL_HOLD_MS;
  const idle = now - moved >= IDLE_MS;
  const next = label ? moved + LABEL_HOLD_MS : idle ? Infinity : moved + IDLE_MS;
  return { label, idle, next };
}

class PresencePlugin {
  decorations: DecorationSet = Decoration.none;
  private seen = new Map<number, Seen>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerAt = Infinity;
  private readonly tags: PeerTags;
  private mine: unknown;
  /** The peer whose caret the pointer is on. */
  private hover: number | null = null;
  private readonly onChange: (ch: ChangeEv) => void;
  private readonly onScroll = () => this.tags.place();
  private readonly onPointer = (e: PointerEvent) => {
    const at = e.type === 'pointerover' && e.target instanceof Element ? e.target.closest<HTMLElement>('.cm-ySelectionCaret')?.dataset.peer : null;
    const id = at == null ? null : Number(at);
    if (id === this.hover) return;
    this.hover = id;
    this.tick();
  };

  constructor(
    private readonly view: EditorView,
    private readonly ytext: Y.Text,
    private readonly awareness: PresenceAwareness,
  ) {
    this.onChange = ({ added, updated, removed }) => {
      const me = this.awareness.doc.clientID;
      if (this.self() !== this.mine || [...added, ...updated, ...removed].some((id) => id !== me)) this.tick();
    };
    this.tags = new PeerTags(view);
    awareness.on('change', this.onChange);
    view.contentDOM.addEventListener('pointerover', this.onPointer);
    view.contentDOM.addEventListener('pointerout', this.onPointer);
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
    this.decorations = this.build();
    this.tags.place();
  }

  /** What this account's windows know each other by. */
  private self(): unknown {
    return (this.awareness.getLocalState()?.user as { self?: unknown } | undefined)?.self;
  }

  private tick(): void {
    this.view.dispatch({ annotations: presenceTick.of(true) });
  }

  update(u: ViewUpdate): void {
    this.publishLocal(u);
    this.decorations = this.build();
    this.tags.place();
  }

  /** y-codemirror's rule: the focused editor publishes its selection as
   *  relative positions; a blurred one keeps the last one. */
  private publishLocal(u: ViewUpdate): void {
    const aw = this.awareness;
    const local = aw.getLocalState();
    if (local == null) return; // read-only / headless: no presence
    const focused = u.view.hasFocus && u.view.dom.ownerDocument.hasFocus();
    if (!focused) return;
    const sel = u.state.selection.main;
    const cur = local.cursor as { anchor?: unknown; head?: unknown } | null | undefined;
    const anchor = Y.createRelativePositionFromTypeIndex(this.ytext, sel.anchor);
    const head = Y.createRelativePositionFromTypeIndex(this.ytext, sel.head);
    if (
      cur?.anchor == null ||
      cur.head == null ||
      !Y.compareRelativePositions(Y.createRelativePositionFromJSON(cur.anchor), anchor) ||
      !Y.compareRelativePositions(Y.createRelativePositionFromJSON(cur.head), head)
    ) {
      aw.setLocalStateField('cursor', { anchor, head });
    }
  }

  private build(): DecorationSet {
    const doc = this.view.state.doc;
    const ydoc = this.ytext.doc;
    if (!ydoc) return Decoration.none;
    const text = { length: doc.length, charCodeAt: (i: number) => doc.sliceString(i, i + 1).charCodeAt(0) };
    const now = Date.now();
    const me = this.awareness.doc.clientID;
    const decos: Range<Decoration>[] = [];
    const live = new Set<number>();
    let next = Infinity;
    const tags = new Map<number, PeerTag>();
    const mine = (this.mine = this.self());
    this.awareness.getStates().forEach((state, id) => {
      if (id === me || live.size >= MAX_CARETS) return;
      const cursor = state.cursor as { anchor?: unknown; head?: unknown } | null | undefined;
      if (cursor?.anchor == null || cursor.head == null) return;
      let a: Y.AbsolutePosition | null = null;
      let h: Y.AbsolutePosition | null = null;
      try {
        a = Y.createAbsolutePositionFromRelativePosition(cursor.anchor as Y.RelativePosition, ydoc);
        h = Y.createAbsolutePositionFromRelativePosition(cursor.head as Y.RelativePosition, ydoc);
      } catch {
        return; // malformed position from a peer: draw nothing
      }
      if (!a || !h || a.type !== this.ytext || h.type !== this.ytext) return;
      const anchor = Math.min(a.index, doc.length);
      const head = Math.min(h.index, doc.length);
      const user = (state.user ?? {}) as { self?: unknown; color?: unknown; name?: unknown; colorLight?: unknown };
      const color = safeColor(user.color, '#30bced');
      const name = peerName(user.name, 'Anonymous');
      const colorLight = safeColor(user.colorLight, color.slice(0, 7) + '33');
      const mode: PeerMode = peerMode(state.mode);

      live.add(id);
      const key = JSON.stringify(cursor) + '\u0000' + mode;
      let s = this.seen.get(id);
      if (!s || s.key !== key) {
        s = { key, moved: now };
        this.seen.set(id, s);
      }
      const time = peerTiming(s.moved, now);
      next = Math.min(next, time.next);
      const own = typeof mine === 'string' && user.self === mine;
      if (this.hover === id || (time.label && !own && tags.size < MAX_NAMES)) tags.set(id, { name: own ? t.peer.you : name, color });

      pushSelection(decos, doc, anchor, head, colorLight);
      const c = caretCell(mode, anchor, head, text);
      const cell = c.shape === 'bar' ? null : c.eol ? ' ' : doc.sliceString(c.at, c.at + charLength(text, c.at));
      decos.push(
        Decoration.widget({
          // A line sits outside the peer's selection (the local caret
          // never lands inside it); a block / underline sits right
          // before the character it covers.
          side: c.shape === 'bar' ? (head - anchor > 0 ? -1 : 1) : 1,
          widget: new PeerCaretWidget({ peer: id, color, shape: c.shape, cell, own, idle: time.idle }),
        }).range(c.at),
      );
    });
    for (const id of [...this.seen.keys()]) if (!live.has(id)) this.seen.delete(id);
    if (this.hover != null && !live.has(this.hover)) this.hover = null;
    this.tags.set(tags, live, this.hover);
    this.armTimer(next, now);
    return Decoration.set(decos, true);
  }

  private armTimer(at: number, now: number): void {
    if (at === this.timerAt) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.timerAt = at;
    if (!Number.isFinite(at)) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.timerAt = Infinity;
      this.tick();
    }, Math.max(0, at - now) + 5);
  }

  destroy(): void {
    this.awareness.off('change', this.onChange);
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
    this.view.contentDOM.removeEventListener('pointerover', this.onPointer);
    this.view.contentDOM.removeEventListener('pointerout', this.onPointer);
    this.tags.destroy();
    if (this.timer) clearTimeout(this.timer);
  }
}

function pushSelection(decos: Range<Decoration>[], doc: EditorView['state']['doc'], anchor: number, head: number, colorLight: string): void {
  const start = Math.min(anchor, head);
  const end = Math.max(anchor, head);
  if (start === end) return;
  const attrs = { style: `background-color: ${colorLight}` };
  const startLine = doc.lineAt(start);
  const endLine = doc.lineAt(end);
  if (startLine.number === endLine.number) {
    decos.push(Decoration.mark({ attributes: attrs, class: 'cm-ySelection' }).range(start, end));
    return;
  }
  if (startLine.to > start) decos.push(Decoration.mark({ attributes: attrs, class: 'cm-ySelection' }).range(start, startLine.to));
  if (end > endLine.from) decos.push(Decoration.mark({ attributes: attrs, class: 'cm-ySelection' }).range(endLine.from, end));
  for (let i = startLine.number + 1; i < endLine.number; i++) {
    const from = doc.line(i).from;
    decos.push(Decoration.line({ attributes: { style: `background-color: ${colorLight}`, class: 'cm-yLineSelection' } }).range(from));
  }
}

/** Structural styles (the look lives in editor-theme.ts). */
const presenceBaseTheme = EditorView.baseTheme({
  '.cm-yLineSelection': { padding: '0', margin: '0px 2px 0px 4px' },
  '.cm-ySelectionCaret': {
    position: 'relative',
    // Above the editor's text and its decorations (code-block lines,
    // embeds, headings), below the local cursor layer (150), the
    // gutters (200) and tooltips. `.cm-scroller` is a stacking context
    // (z-index 0), so app chrome — hover card, palette, explorer —
    // always covers it.
    zIndex: '3',
    boxSizing: 'border-box',
    display: 'inline-block',
    borderStyle: 'solid',
    borderWidth: '0 0 0 2px',
    marginLeft: '-1px',
    marginRight: '-1px',
    pointerEvents: 'auto',
  },
  '.cm-ySelectionCaretDot': {
    borderRadius: '50%',
    position: 'absolute',
    width: '.4em',
    height: '.4em',
    top: '-.2em',
    left: '-.2em',
    backgroundColor: 'inherit',
    boxSizing: 'border-box',
  },
  // The name tags' layer (lib/peer-tags.ts). It has no size, so it never makes
  // the pane scroll; each tag is composited, so it moves without a repaint.
  '.cm-peer-tags': { position: 'absolute', left: '0', top: '0', width: '0', height: '0', zIndex: '3', pointerEvents: 'none' },
  '.cm-peer-tag': { position: 'absolute', left: '0', top: '0', width: 'max-content', maxWidth: '240px', willChange: 'transform' },
  // Block / underline: the caret is a zero-width anchor; the cell is
  // the covered character re-drawn in the peer's colour on top of it.
  '.cm-peer-block, .cm-peer-underline': { borderLeftWidth: '0', marginLeft: '0', marginRight: '0', width: '0' },
  '.cm-peer-cell': {
    position: 'absolute',
    left: '0',
    top: '0',
    bottom: '0',
    whiteSpace: 'pre',
    pointerEvents: 'none',
  },
  '.cm-peer-block > .cm-peer-cell': { backgroundColor: 'var(--peer)', color: 'rgb(14 16 26)' },
  '.cm-peer-underline > .cm-peer-cell': { color: 'transparent', borderBottom: '2px solid var(--peer)' },
  '.cm-peer-block > .cm-ySelectionCaretDot, .cm-peer-underline > .cm-ySelectionCaretDot': { display: 'none' },
});

/** Peer selections + mode-shaped carets; publishes the local cursor. */
export function remotePresence(ytext: Y.Text, awareness: PresenceAwareness | null): Extension {
  if (!awareness) return [];
  return [presenceBaseTheme, ViewPlugin.define((view) => new PresencePlugin(view, ytext, awareness), { decorations: (v) => v.decorations })];
}

// ---- local mode -------------------------------------------------------------

interface ModeState {
  want: PeerMode;
  last: number;
  timer: ReturnType<typeof setTimeout> | null;
}
const modeStates = new WeakMap<object, ModeState>();

/**
 * Publish the local editing mode (`mode` field). Throttled to one
 * awareness update per MODE_THROTTLE_MS, the latest value always lands;
 * unchanged values send nothing. No-op without a local state
 * (read-only / headless sessions publish no presence).
 */
export function publishPresenceMode(awareness: PresenceAwareness | null | undefined, mode: PeerMode, now: () => number = Date.now): void {
  if (!awareness || awareness.getLocalState() == null) return;
  let s = modeStates.get(awareness);
  if (!s) {
    s = { want: mode, last: -Infinity, timer: null };
    modeStates.set(awareness, s);
  }
  s.want = mode;
  if (s.timer) return;
  const st = s;
  const flush = () => {
    st.timer = null;
    const local = awareness.getLocalState();
    if (local == null || local.mode === st.want) return;
    awareness.setLocalStateField('mode', st.want);
    st.last = now();
  };
  const wait = st.last + MODE_THROTTLE_MS - now();
  if (wait <= 0) flush();
  else st.timer = setTimeout(flush, wait);
}
