// Collaborator presence in the editor (CRDT client protocol §4.4):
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
//  - The name tag is driven by a timer, not a CSS animation: it shows
//    while the peer moves or types and hides after LABEL_HOLD_MS — also
//    under Reduce Motion, where CSS animations are off (it used to stay
//    up forever there). It flips below the caret at the top of the
//    viewport and hides while anything outside the editor (hover card,
//    palette, explorer) covers the caret or the tag.

import * as Y from 'yjs';
import { Annotation, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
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
  color: string;
  name: string;
  shape: CaretShape;
  /** Character a block / underline covers (a space at line end). */
  cell: string | null;
  label: boolean;
  idle: boolean;
}

class PeerCaretWidget extends WidgetType {
  constructor(readonly spec: CaretSpec) {
    super();
  }

  eq(o: PeerCaretWidget): boolean {
    const a = this.spec;
    const b = o.spec;
    return a.color === b.color && a.name === b.name && a.shape === b.shape && a.cell === b.cell && a.label === b.label && a.idle === b.idle;
  }

  toDOM(): HTMLElement {
    const el = document.createElement('span');
    el.className = 'cm-ySelectionCaret';
    el.setAttribute('aria-hidden', 'true');
    const dot = document.createElement('div');
    dot.className = 'cm-ySelectionCaretDot';
    const info = document.createElement('div');
    info.className = 'cm-ySelectionInfo';
    el.append('⁠', dot, '⁠', info, '⁠');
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
    el.style.backgroundColor = s.color;
    el.style.borderColor = s.color;
    el.style.setProperty('--peer', s.color);
    el.classList.toggle('cm-peer-bar', s.shape === 'bar');
    el.classList.toggle('cm-peer-block', s.shape === 'block');
    el.classList.toggle('cm-peer-underline', s.shape === 'underline');
    el.classList.toggle('cm-peer-label-on', s.label);
    el.classList.toggle('cm-peer-idle', s.idle);
    const info = el.querySelector<HTMLElement>('.cm-ySelectionInfo');
    if (info && info.textContent !== s.name) info.textContent = s.name;
    let cell = el.querySelector<HTMLElement>('.cm-peer-cell');
    if (s.cell == null) {
      cell?.remove();
    } else {
      if (!cell) {
        cell = document.createElement('span');
        cell.className = 'cm-peer-cell';
        el.insertBefore(cell, info);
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
  private anyLabel = false;
  private readonly onChange: (ch: ChangeEv) => void;
  private readonly onScroll = () => {
    if (this.anyLabel) this.measureLabels();
  };

  constructor(
    private readonly view: EditorView,
    private readonly ytext: Y.Text,
    private readonly awareness: PresenceAwareness,
  ) {
    this.onChange = ({ added, updated, removed }) => {
      const me = this.awareness.doc.clientID;
      if ([...added, ...updated, ...removed].some((id) => id !== me)) this.tick();
    };
    awareness.on('change', this.onChange);
    view.scrollDOM.addEventListener('scroll', this.onScroll, { passive: true });
    this.decorations = this.build();
  }

  private tick(): void {
    this.view.dispatch({ annotations: presenceTick.of(true) });
  }

  update(u: ViewUpdate): void {
    this.publishLocal(u);
    this.decorations = this.build();
    const presence = u.transactions.some((t) => t.annotation(presenceTick));
    if (this.anyLabel && (presence || u.viewportChanged || u.geometryChanged)) this.measureLabels();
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
    let anyLabel = false;
    this.awareness.getStates().forEach((state, id) => {
      if (id === me) return;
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
      const user = (state.user ?? {}) as { color?: unknown; name?: unknown; colorLight?: unknown };
      const color = typeof user.color === 'string' ? user.color : '#30bced';
      const name = typeof user.name === 'string' ? user.name : 'Anonymous';
      const colorLight = typeof user.colorLight === 'string' ? user.colorLight : color + '33';
      const mode: PeerMode = peerMode(state.mode);

      live.add(id);
      const key = JSON.stringify(cursor) + '\u0000' + mode;
      let s = this.seen.get(id);
      if (!s || s.key !== key) {
        s = { key, moved: now };
        this.seen.set(id, s);
      }
      const t = peerTiming(s.moved, now);
      next = Math.min(next, t.next);
      anyLabel ||= t.label;

      pushSelection(decos, doc, anchor, head, colorLight);
      const c = caretCell(mode, anchor, head, text);
      const cell = c.shape === 'bar' ? null : c.eol ? ' ' : doc.sliceString(c.at, c.at + charLength(text, c.at));
      decos.push(
        Decoration.widget({
          // A line sits outside the peer's selection (the local caret
          // never lands inside it); a block / underline sits right
          // before the character it covers.
          side: c.shape === 'bar' ? (head - anchor > 0 ? -1 : 1) : 1,
          widget: new PeerCaretWidget({ color, name, shape: c.shape, cell, label: t.label, idle: t.idle }),
        }).range(c.at),
      );
    });
    for (const id of [...this.seen.keys()]) if (!live.has(id)) this.seen.delete(id);
    this.anyLabel = anyLabel;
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

  /** Flip the tag below the caret near the viewport top; hide it while
   *  something outside the editor covers the caret or the tag. */
  private measureLabels(): void {
    const view = this.view;
    view.requestMeasure<{ el: HTMLElement; below: boolean; covered: boolean }[]>({
      key: this,
      read: () => {
        const els = view.contentDOM.querySelectorAll<HTMLElement>('.cm-peer-label-on');
        if (!els.length) return [];
        const sc = view.scrollDOM.getBoundingClientRect();
        const root = view.root as Document | ShadowRoot;
        const inside = (x: number, y: number): boolean => {
          const hit = root.elementFromPoint?.(x, y);
          return !!hit && view.dom.contains(hit);
        };
        const out: { el: HTMLElement; below: boolean; covered: boolean }[] = [];
        for (const el of els) {
          const r = el.getBoundingClientRect();
          const info = el.querySelector<HTMLElement>('.cm-ySelectionInfo');
          const lh = info?.offsetHeight || 18;
          const below = r.top - lh - 2 < sc.top;
          const ly = below ? r.bottom + lh / 2 : r.top - lh / 2;
          const x = Math.min(r.left + 4, sc.right - 2);
          const offscreen = r.bottom <= sc.top || r.top >= sc.bottom;
          const covered = offscreen || !inside(r.left + 1, r.top + r.height / 2) || !inside(x, ly);
          out.push({ el, below, covered });
        }
        return out;
      },
      write: (rows) => {
        for (const { el, below, covered } of rows) {
          el.classList.toggle('cm-peer-label-below', below);
          el.classList.toggle('cm-peer-covered', covered);
        }
      },
    });
  }

  destroy(): void {
    this.awareness.off('change', this.onChange);
    this.view.scrollDOM.removeEventListener('scroll', this.onScroll);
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
  '.cm-ySelectionInfo': {
    position: 'absolute',
    top: '-1.05em',
    left: '-1px',
    whiteSpace: 'nowrap',
    userSelect: 'none',
    pointerEvents: 'none',
    backgroundColor: 'inherit',
    zIndex: '1',
    opacity: '0',
  },
  '.cm-peer-label-on > .cm-ySelectionInfo, .cm-ySelectionCaret:hover > .cm-ySelectionInfo': { opacity: '1' },
  '.cm-peer-covered > .cm-ySelectionInfo': { visibility: 'hidden' },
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
