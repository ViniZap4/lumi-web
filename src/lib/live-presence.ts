// Where a person is inside a canvas, a board or a project: the optional
// field `at` of the awareness state (docs/CRDT-CLIENT-PROTOCOL.md §4.5).
// Pure of Yjs, CodeMirror and Svelte; loaded with the canvas and the boards.
//
//  - Display only. Nothing here writes into the Y.Doc, marks a note as
//    edited or decides a permission.
//  - What a peer says is untrusted: the server relays it unread, so it only
//    gets out of here through `parseAt` and presence-user.ts.
//  - A session without a local state (read-only, headless) publishes nothing.

import { MAX_CARETS, MAX_NAMES, peerName, safeColor } from './presence-user.ts';

/** Everything but the pointer and a drag: at most one update per this. */
export const SLOW_MS = 100;
/** A name tag holds this long after the last move (as in a note). */
export const TAG_MS = 1500;
/** Someone still for this long is dimmed. */
export const DIM_MS = 12_000;
/** A dropped drag (`done`) is shown at most this long. */
export const DONE_MS = 2000;
/** People drawn, and name tags and discs shown, at most. */
export const MAX_PEERS = MAX_CARETS;
export const MAX_TAGS = MAX_NAMES;

const MAX_COORD = 1e7;
const MAX_STR = 128;
const MAX_IDS = 50;

/** Pointer and drag: at most one update per this, by how many others are in
 *  the room. The server drops a receiver that cannot keep up. */
export const fastMs = (others: number): number => (others <= 4 ? 50 : others <= 10 ? 100 : 250);

export type Side = 'top' | 'right' | 'bottom' | 'left';
/** `ids` moved by dx, dy from where they were when the drag began; a resize
 *  has dw, dh. World coordinates. `done`: dropped, the edit is on its way. */
export interface CanvasDrag {
  ids: string[];
  dx: number;
  dy: number;
  dw?: number;
  dh?: number;
  done?: true;
}
export interface CanvasAt {
  v: 'canvas';
  x?: number;
  y?: number;
  sel?: string[];
  drag?: CanvasDrag;
  /** A connection being drawn from this side of a node to x, y. */
  link?: { from: string; side: Side };
  edit?: string;
}
/** `before`: the neighbour it would land in front of; none: the end. */
export interface BoardAt {
  v: 'board';
  card?: string;
  drag?: { card: string; col: string; before?: string; done?: true };
  edit?: true;
}
export const PROJECT_VIEWS = ['home', 'backlog', 'sprint', 'roadmap', 'issues', 'reports', 'board'] as const;
export type ProjectView = (typeof PROJECT_VIEWS)[number];
export interface ProjectAt {
  v: 'project';
  view?: ProjectView;
  issue?: string;
  drag?: { issue: string; col: string; before?: string; done?: true };
  edit?: true;
}
export type LiveAt = CanvasAt | BoardAt | ProjectAt;

// ---- parse -------------------------------------------------------------------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Obj) : null);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= MAX_COORD ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' && v.length <= MAX_STR ? v : undefined);
function ids(v: unknown): string[] {
  return Array.isArray(v) ? [...new Set(v.slice(0, MAX_IDS).map(str).filter((s) => s !== undefined))] : [];
}
const SIDES: readonly unknown[] = ['top', 'right', 'bottom', 'left'];

/** A valid `at`, or null. A field that is wrong is left out; an unknown `v`
 *  is nothing. The result is new, with its keys in a fixed order. */
export function parseAt(raw: unknown): LiveAt | null {
  const r = obj(raw);
  if (r?.v === 'canvas') return canvasAt(r);
  if (r?.v === 'board') {
    const out: BoardAt = { v: 'board' };
    const card = str(r.card);
    if (card) out.card = card;
    const d = slot(r.drag, 'card');
    if (d) out.drag = { card: d.ref, ...d.to };
    if (r.edit === true) out.edit = true;
    return out;
  }
  if (r?.v === 'project') {
    const out: ProjectAt = { v: 'project' };
    if (PROJECT_VIEWS.includes(r.view as ProjectView)) out.view = r.view as ProjectView;
    const issue = str(r.issue);
    if (issue) out.issue = issue;
    const d = slot(r.drag, 'issue');
    if (d) out.drag = { issue: d.ref, ...d.to };
    if (r.edit === true) out.edit = true;
    return out;
  }
  return null;
}

function slot(v: unknown, key: 'card' | 'issue'): { ref: string; to: { col: string; before?: string; done?: true } } | null {
  const d = obj(v);
  const ref = str(d?.[key]);
  const col = str(d?.col);
  if (!ref || !col) return null;
  const before = str(d!.before);
  return { ref, to: { col, ...(before ? { before } : {}), ...(d!.done === true ? { done: true } : {}) } };
}

function canvasAt(r: Obj): CanvasAt {
  const out: CanvasAt = { v: 'canvas' };
  const x = num(r.x);
  const y = num(r.y);
  if (x !== undefined && y !== undefined) {
    out.x = x;
    out.y = y;
  }
  const sel = ids(r.sel);
  if (sel.length) out.sel = sel;
  const d = obj(r.drag);
  if (d) {
    const dx = num(d.dx);
    const dy = num(d.dy);
    const moved = ids(d.ids);
    if (moved.length && dx !== undefined && dy !== undefined) {
      const drag: CanvasDrag = { ids: moved, dx, dy };
      const dw = num(d.dw);
      const dh = num(d.dh);
      if (dw !== undefined && dh !== undefined) {
        drag.dw = dw;
        drag.dh = dh;
      }
      if (d.done === true) drag.done = true;
      out.drag = drag;
    }
  }
  const l = obj(r.link);
  const from = str(l?.from);
  if (from && SIDES.includes(l?.side)) out.link = { from, side: l!.side as Side };
  const edit = str(r.edit);
  if (edit) out.edit = edit;
  return out;
}

// ---- publish -----------------------------------------------------------------

type ChangeEv = { added: number[]; updated: number[]; removed: number[] };

/** The slice of y-protocols' Awareness used here. */
export interface LiveAwareness {
  clientID: number;
  getLocalState(): Obj | null;
  setLocalStateField(field: string, value: unknown): void;
  getStates(): Map<number, Obj>;
  on(ev: 'change', fn: (ch: ChangeEv) => void): void;
  off(ev: 'change', fn: (ch: ChangeEv) => void): void;
}

/** What the views need of the session's provider. */
export interface LiveProvider {
  awareness: LiveAwareness;
}

type EchoHandler = (ch: ChangeEv, origin: unknown) => void;
interface Echoing {
  awareness: { clientID: number; on(ev: 'update', fn: EchoHandler): void; off(ev: 'update', fn: EchoHandler): void };
  _awarenessUpdateHandler?: EchoHandler;
}
const quiet = new WeakSet<object>();

/** y-websocket sends every awareness update to its socket, also those that
 *  came from it: with n people here each move would go out n - 1 times more.
 *  After this only what this person says is sent (and our own state again,
 *  when somebody said we had left). Call it once the session is there; a
 *  second call does nothing. The handler stays in the provider's own field,
 *  so its `destroy()` takes it off. */
export function quietEcho(provider: LiveProvider | null | undefined): void {
  const p = provider as unknown as Echoing | null | undefined;
  const send = p?._awarenessUpdateHandler;
  if (!p || !send || quiet.has(p)) return;
  quiet.add(p);
  p.awareness.off('update', send);
  p._awarenessUpdateHandler = (ch, origin) => {
    if (origin !== p) return send(ch, origin);
    const me = p.awareness.clientID;
    if ([ch.added, ch.updated, ch.removed].some((l) => l.includes(me))) send({ added: [], updated: [me], removed: [] }, origin);
  };
  p.awareness.on('update', p._awarenessUpdateHandler);
}

type Fields = Partial<Record<string, unknown>>;
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
/** `at` without what only lasts while the hand is on it. */
function still(at: LiveAt): LiveAt {
  const { x: _x, y: _y, drag, link: _l, edit: _e, ...rest } = at as CanvasAt;
  if (rest.v === 'canvas' && drag && !rest.sel) rest.sel = drag.ids;
  return rest as LiveAt;
}
const HAND = ['x', 'y', 'drag', 'link'] as const;
const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
const tenth = (n: number): number => Math.round(n * 10) / 10;

/** What goes out: checked like what comes in, one decimal, and no `sel` when
 *  it is what is being dragged (`selOf` puts it back). */
function outgoing(at: LiveAt | null): LiveAt | null {
  const a = parseAt(at);
  if (a?.v !== 'canvas') return a;
  if (a.x !== undefined) {
    a.x = tenth(a.x);
    a.y = tenth(a.y!);
  }
  const d = a.drag;
  if (d) {
    d.dx = tenth(d.dx);
    d.dy = tenth(d.dy);
    if (d.dw !== undefined) {
      d.dw = tenth(d.dw);
      d.dh = tenth(d.dh!);
    }
    if (same(a.sel, d.ids)) delete a.sel;
  }
  return a;
}
/** What a person has selected: what they drag, when they say nothing else. */
export const selOf = (at: CanvasAt): readonly string[] => at.sel ?? at.drag?.ids ?? [];

class Publisher {
  owner: unknown = null;
  /** Who said what is out there now. */
  private by: unknown = null;
  private want: LiveAt | null = null;
  private last = -Infinity;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listening = false;

  constructor(private readonly aw: LiveAwareness) {}

  private readonly onVisibility = (): void => this.flush();

  private now(): LiveAt | null {
    return parseAt(this.aw.getLocalState()?.at);
  }

  take(owner: unknown): void {
    if (owner === this.owner) return;
    this.owner = owner;
    this.rest();
    const now = this.now();
    if (now) this.put(still(now), now);
  }

  set(at: LiveAt | null, owner: unknown): void {
    if (!at) {
      if (owner === this.owner) {
        this.owner = null;
        this.rest();
      } else if (owner !== this.by) return;
      this.by = null;
      this.put(null, this.now());
      return;
    }
    if (this.owner !== null && this.owner !== owner) return;
    this.owner = owner;
    this.want = at;
    this.listen(this.aw.getLocalState() !== null);
    clearTimeout(this.timer);
    const sent = this.now() as (CanvasAt & Fields) | null;
    const w = at as CanvasAt & Fields;
    // A drop, and a drag that ended, are told at once.
    const ended = (!!sent?.drag && (!w.drag || (!!w.drag.done && !sent.drag.done))) || (!!sent?.link && !w.link);
    const ms = fastMs(this.aw.getStates().size - 1);
    const fast = HAND.some((k) => !same(w[k], sent?.[k]));
    const wait = ended ? 0 : this.last + (fast ? ms : Math.max(SLOW_MS, ms)) - performance.now();
    if (wait <= 0) this.flush();
    else this.timer = setTimeout(() => this.flush(), wait);
  }

  /** Nothing waits and nothing is wanted any more. */
  private rest(): void {
    clearTimeout(this.timer);
    this.want = null;
    this.listen(false);
  }

  private listen(on: boolean): void {
    if (on === this.listening || typeof document === 'undefined') return;
    this.listening = on;
    if (on) document.addEventListener('visibilitychange', this.onVisibility);
    else document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private flush(): void {
    clearTimeout(this.timer);
    if (!this.want) return;
    const now = this.now();
    let next: LiveAt | null = this.want;
    if (hidden()) {
      // Hidden: what the hand did goes, what is not so any more goes, and
      // nothing new is said.
      const want = still(next) as unknown as Fields;
      next = now && now.v === next.v ? still(now) : null;
      const left = (next ?? {}) as unknown as Fields;
      for (const k of Object.keys(left)) if (!same(left[k], want[k])) delete left[k];
    }
    this.put(next, now);
    this.by = next ? this.owner : null;
  }

  private put(next: LiveAt | null, now: LiveAt | null): void {
    // Read-only, headless or closed: no presence.
    if (same(next, now) || !this.aw.getLocalState()) return;
    this.aw.setLocalStateField('at', next);
    this.last = performance.now();
  }
}

const publishers = new WeakMap<object, Publisher>();
function publisherOf(aw: LiveAwareness): Publisher {
  let p = publishers.get(aw);
  if (!p) publishers.set(aw, (p = new Publisher(aw)));
  return p;
}

/** Two panes of one note share one awareness, and the one used last speaks:
 *  call this when a view is used (pointer, focus, key), and publish right
 *  after. The other one's pointer, drag and edit go at once. */
export function takeAt(awareness: LiveAwareness | null | undefined, owner: unknown): void {
  if (awareness) publisherOf(awareness).take(owner);
}

/** Say where this person is; null: nowhere. Throttled, the latest wins,
 *  nothing is sent when nothing changed. A view that is not the owner
 *  (`takeAt`) is not heard, unless nobody is; what it said before it can
 *  always take away. */
export function publishAt(awareness: LiveAwareness | null | undefined, at: LiveAt | null, owner: unknown = null): void {
  if (awareness) publisherOf(awareness).set(outgoing(at), owner);
}

// ---- peers -------------------------------------------------------------------

export interface LivePeer {
  id: number;
  /** '' for a person without a name: the view has the words. */
  name: string;
  /** `#rrggbb` or `#rrggbbaa`: safe in a style string. */
  color: string;
  /** This account's other window (a hint: chooses a label, nothing else). */
  own: boolean;
  at: LiveAt | null;
}

type Read = Omit<LivePeer, 'id' | 'own'> & { self: unknown };
const reads = new WeakMap<object, Read>();
/** A state is replaced, never changed, so each one is read once. */
function read(state: Obj): Read | null {
  const known = reads.get(state);
  if (known) return known;
  const user = obj(state.user);
  if (!user) return null;
  const r: Read = { name: peerName(user.name, ''), color: safeColor(user.color, '#30bced'), self: user.self, at: parseAt(state.at) };
  reads.set(state, r);
  return r;
}

const selfOf = (aw: LiveAwareness): unknown => obj(aw.getLocalState()?.user)?.self;

/** The others in this room, at most MAX_PEERS, in a steady order. */
export function peersAt(awareness: LiveAwareness | null | undefined): LivePeer[] {
  if (!awareness) return [];
  const mine = selfOf(awareness);
  const out: LivePeer[] = [];
  for (const [id, state] of awareness.getStates()) {
    if (id === awareness.clientID || out.length >= MAX_PEERS) continue;
    const r = read(state);
    if (r) out.push({ id, name: r.name, color: r.color, own: typeof mine === 'string' && r.self === mine, at: r.at });
  }
  return out.sort((a, b) => a.id - b.id);
}

/** Calls `fn` with the others now and after they change, at most once per
 *  frame. The result stops it. */
export function watchPeers(awareness: LiveAwareness | null | undefined, fn: (peers: LivePeer[]) => void): () => void {
  if (!awareness) {
    fn([]);
    return () => {};
  }
  let raf = 0;
  let mine = selfOf(awareness);
  const run = (): void => {
    raf = 0;
    fn(peersAt(awareness));
  };
  const on = ({ added, updated, removed }: ChangeEv): void => {
    const self = selfOf(awareness);
    const others = [added, updated, removed].some((l) => l.some((id) => id !== awareness.clientID));
    if (!others && self === mine) return;
    mine = self;
    if (!raf) raf = requestAnimationFrame(run);
  };
  awareness.on('change', on);
  run();
  return () => {
    awareness.off('change', on);
    if (raf) cancelAnimationFrame(raf);
  };
}

// ---- time --------------------------------------------------------------------

/** What shows of a person who last moved at `moved`, and when that changes. */
export function timing(moved: number, now: number): { tag: boolean; dim: boolean; next: number } {
  const age = now - moved;
  if (age < TAG_MS) return { tag: true, dim: false, next: moved + TAG_MS };
  if (age < DIM_MS) return { tag: false, dim: false, next: moved + DIM_MS };
  return { tag: false, dim: true, next: Infinity };
}

/** When each person last did something. `see` on every change of the peers;
 *  `next` is when to look again (Infinity: when they change). */
export class PeerClock {
  private readonly seen = new Map<number, { at: LiveAt | null; key: string; moved: number }>();
  next = Infinity;

  see(peers: readonly LivePeer[], now: number): Map<number, { tag: boolean; dim: boolean }> {
    const out = new Map<number, { tag: boolean; dim: boolean }>();
    this.next = Infinity;
    let tags = 0;
    for (const p of peers) {
      let s = this.seen.get(p.id);
      if (!s || s.at !== p.at) {
        // Another object can say the same: then nobody moved.
        const key = JSON.stringify(p.at);
        s = { at: p.at, key, moved: s?.key === key ? s.moved : now };
        this.seen.set(p.id, s);
      }
      const t = timing(s.moved, now);
      this.next = Math.min(this.next, t.next);
      out.set(p.id, { tag: t.tag && !p.own && ++tags <= MAX_TAGS, dim: t.dim });
    }
    for (const id of [...this.seen.keys()]) if (!out.has(id)) this.seen.delete(id);
    return out;
  }
}

// ---- refs ----------------------------------------------------------------------

/** Card and column refs: each hash (`cardHash` for a card, `hash` of the
 *  title for a column, lib/ops) with its occurrence among equal ones, in
 *  board order: `3f9a12c0:0`. */
export function occurrenceRefs(hashes: readonly string[]): string[] {
  const n = new Map<string, number>();
  return hashes.map((h) => {
    const i = n.get(h) ?? 0;
    n.set(h, i + 1);
    return `${h}:${i}`;
  });
}

/** How a project's people name an issue to each other without its id, which
 *  can be a path with the title in it: 16 hex digits, or null without
 *  WebCrypto (plain http): then it is left out. The note id is used exactly
 *  as the server sends it. */
export async function issueRef(vaultId: string, issueNoteId: string): Promise<string | null> {
  if (!vaultId || !issueNoteId || !globalThis.crypto?.subtle) return null;
  try {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(['lumi-presence/1', 'at', vaultId.toLowerCase(), issueNoteId].join('\0')));
    return Array.from(new Uint8Array(d, 0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}
