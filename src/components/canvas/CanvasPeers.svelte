<script lang="ts">
  // Presence on a canvas (CRDT protocol §4.5, `at`): says where this person
  // is, and draws the others (lib/canvas/peer-layer.ts). Its own lazy chunk;
  // it lives inside the canvas's world layer, which pans and zooms it.
  // Display only: it reads the canvas and never writes it.
  import { untrack } from 'svelte';
  import { DONE_MS, publishAt, quietEcho, takeAt, watchPeers, type CanvasAt, type CanvasDrag, type LiveProvider, type LivePeer, type Side } from '../../lib/live-presence.ts';
  import { PeerLayer } from '../../lib/canvas/peer-layer.ts';
  import { toWorld, type Rect, type Viewport } from '../../lib/canvas/canvas-view.ts';
  import { fmt, locale } from '../../lib/i18n/core.svelte.ts';
  import tv from '../../lib/i18n/catalog/canvas.ts';
  import tp from '../../lib/i18n/catalog/presence.ts';

  type Rects = Record<string, Rect>;
  interface Hands {
    kind: string;
    origin?: Rects;
    id?: string;
    w0?: number;
    h0?: number;
    from?: string;
    side?: Side;
  }
  interface Person { id: number; name: string; color: string; own: boolean }
  interface Props {
    provider: LiveProvider;
    root: HTMLElement;
    view: Viewport;
    /** The canvas's size on screen, and the height its title bar covers. */
    size: { w: number; h: number; top: number };
    /** As drawn here, with this person's drafts. */
    nodes: ReadonlyMap<string, Rect>;
    /** As saved. */
    base: readonly (Rect & { id: string })[];
    selected: readonly string[];
    gesture: Hands | null;
    draft: Rects;
    /** The block being edited. */
    edit: string | null;
    onpeople: (people: Person[]) => void;
  }
  const { provider, root, view, size, nodes, base, selected, gesture, draft, edit, onpeople }: Props = $props();
  const awareness = $derived(provider.awareness);
  const saved = $derived(new Map(base.map((n) => [n.id, n])));

  // ---- this person -----------------------------------------------------------------
  /** The pointer leaves the canvas: it stays this long. */
  const LEAVE_MS = 1500;
  const TICK_MS = 50;
  const me = {};
  let pointer: { x: number; y: number } | null = null;
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let rect: DOMRect | null = null;
  let rectAt = 0;
  let said = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The drag going on, with where its first block was. */
  let drag: { d: CanvasDrag; from: Rect } | null = null;
  let done: CanvasDrag | null = null;
  let doneTimer: ReturnType<typeof setTimeout> | undefined;

  const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1;
  function dragNow(g: Hands | null, now: Rects): typeof drag {
    if (g?.kind === 'move') {
      const ids = Object.keys(g.origin!);
      const from = g.origin![ids[0]!];
      const to = now[ids[0]!];
      return from && to ? { d: { ids: ids.slice(0, 50), dx: to.x - from.x, dy: to.y - from.y }, from } : null;
    }
    if (g?.kind === 'resize') {
      const to = now[g.id!];
      const from = { x: to?.x ?? 0, y: to?.y ?? 0, width: g.w0!, height: g.h0! };
      return to ? { d: { ids: [g.id!], dx: 0, dy: 0, dw: to.width - g.w0!, dh: to.height - g.h0! }, from } : null;
    }
    return null;
  }

  function say(): void {
    clearTimeout(timer);
    timer = undefined;
    said = Date.now();
    const at: CanvasAt = { v: 'canvas' };
    if (pointer) {
      // The place of the canvas is not read on every move: it is a layout.
      if (!rect || said - rectAt > 1000) {
        rect = root.getBoundingClientRect();
        rectAt = said;
      }
      const p = toWorld(view, { x: pointer.x - rect.left, y: pointer.y - rect.top });
      at.x = p.x;
      at.y = p.y;
    }
    if (selected.length) at.sel = selected.slice(0, 50);
    const d = drag?.d ?? done;
    if (d) at.drag = d;
    if (gesture?.kind === 'connect') at.link = { from: gesture.from!, side: gesture.side! };
    if (edit) at.edit = edit;
    publishAt(awareness, at, me);
  }
  function soon(): void {
    if (timer === undefined) timer = setTimeout(say, Math.max(0, said + TICK_MS - Date.now()));
  }

  $effect(() => {
    const now = dragNow(gesture, draft);
    untrack(() => {
      if (now) {
        drag = now;
        done = null;
        soon();
        return;
      }
      if (!drag) return;
      // Dropped (the edit went out before this) or taken back.
      const { d, from } = drag;
      drag = null;
      const at = saved.get(d.ids[0]!);
      const landed = !!at && near(at.x, from.x + d.dx) && near(at.y, from.y + d.dy) && near(at.width, from.width + (d.dw ?? 0)) && near(at.height, from.height + (d.dh ?? 0));
      done = landed ? { ...d, done: true } : null;
      clearTimeout(doneTimer);
      if (done) doneTimer = setTimeout(() => { done = null; say(); }, DONE_MS);
      say();
    });
  });
  $effect(() => {
    void [selected, gesture, edit, view];
    untrack(soon);
  });

  $effect(() => {
    const el = root;
    const aw = awareness;
    quietEcho(provider);
    const used = (): void => {
      takeAt(aw, me);
      soon();
    };
    const move = (e: PointerEvent): void => {
      clearTimeout(leaving);
      if (e.type !== 'pointermove') rect = null;
      pointer = { x: e.clientX, y: e.clientY };
      used();
    };
    const leave = (): void => {
      clearTimeout(leaving);
      leaving = setTimeout(() => {
        pointer = null;
        soon();
      }, LEAVE_MS);
    };
    const pointers = ['pointerenter', 'pointerdown', 'pointermove'] as const;
    for (const t of pointers) el.addEventListener(t, move, { passive: true });
    el.addEventListener('pointerleave', leave);
    el.addEventListener('focusin', used);
    el.addEventListener('keydown', used);
    untrack(say);
    return () => {
      for (const t of pointers) el.removeEventListener(t, move);
      el.removeEventListener('pointerleave', leave);
      el.removeEventListener('focusin', used);
      el.removeEventListener('keydown', used);
      for (const t of [timer, leaving, doneTimer]) clearTimeout(t);
      timer = undefined;
      drag = done = null;
      publishAt(aw, null, me);
    };
  });

  // ---- the others ----------------------------------------------------------------------
  let boxes = $state<HTMLElement>();
  let hands = $state<HTMLElement>();
  let lines = $state<SVGElement>();
  let layer: PeerLayer | null = null;
  let peers: LivePeer[] = [];
  let known = '';
  let again: ReturnType<typeof setTimeout> | undefined;

  function paint(): void {
    if (!layer) return;
    clearTimeout(again);
    const now = Date.now();
    layer.update(peers, nodes, saved, now);
    layer.edges(view, size.w, size.h, size.top);
    if (layer.next !== Infinity) again = setTimeout(paint, Math.max(0, layer.next - now) + 5);
  }
  $effect(() => {
    void locale();
    layer = new PeerLayer(boxes!, hands!, lines!, root, {
      someone: tp.someone,
      you: tp.you,
      editing: (name) => fmt(tv.view.peerEditing, { name }),
    });
    const stop = watchPeers(awareness, (all) => {
      peers = all;
      const people = all.map((p) => ({ id: p.id, name: p.name || tp.someone, color: p.color, own: p.own }));
      const key = JSON.stringify(people);
      if (key !== known) onpeople(people);
      known = key;
      untrack(paint);
    });
    return () => {
      stop();
      clearTimeout(again);
      layer?.destroy();
      layer = null;
      known = '';
      onpeople([]);
    };
  });
  $effect(() => {
    layer?.edges(view, size.w, size.h, size.top);
  });
  $effect(() => {
    void [nodes, saved];
    untrack(paint);
  });
</script>

<div class="cp" aria-hidden="true" style="--iz: {1 / view.zoom}" data-testid="canvas-peers">
  <div bind:this={boxes}></div>
  <svg bind:this={lines}></svg>
  <div bind:this={hands}></div>
</div>

<style>
  .cp, .cp > div { position: absolute; left: 0; top: 0; width: 0; height: 0; }
  .cp { pointer-events: none; z-index: 3; }
  .cp :global(*) { pointer-events: none !important; }
  .cp > svg { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; }

  .cp :global(.cp-line) { fill: none; stroke: var(--peer); stroke-width: calc(2px * var(--iz)); stroke-dasharray: calc(6px * var(--iz)) calc(4px * var(--iz)); }
  /* Other people's frames are dashed, one's own is solid: a colour alone
     does not say whose it is (and one of theirs can be like the accent). */
  .cp :global(.cp-box) {
    position: absolute;
    left: 0;
    top: 0;
    border-radius: var(--radius-lg);
    outline: calc(2px * var(--iz)) dashed var(--peer);
    outline-offset: calc((3px + 4px * var(--n)) * var(--iz));
    transition: opacity 400ms linear;
  }
  .cp :global(.cp-box > .cp-tag) {
    position: absolute;
    left: 0;
    bottom: 100%;
    opacity: 1;
    transform-origin: bottom left;
    transform: scale(var(--iz)) translateY(calc(-5px - 100% * var(--n)));
  }
  .cp :global(.cp-moved) { position: absolute; left: 0; top: 0; will-change: transform; }
  .cp :global(.cp-ghost) {
    position: absolute;
    box-sizing: border-box;
    border-radius: var(--radius-lg);
    outline: calc(2px * var(--iz)) dashed var(--peer);
    outline-offset: 0;
    background-color: color-mix(in srgb, var(--peer) 14%, var(--color-background));
    opacity: 0.88;
    animation: none;
  }
  .cp :global(.cp-hand) { position: absolute; left: 0; top: 0; will-change: transform; transition: opacity 400ms linear; }
  .cp :global(.cp-hand-in) { position: absolute; left: 0; top: 0; transform-origin: 0 0; transform: scale(var(--iz)); }
  .cp :global(.cp-hand svg) { display: block; position: absolute; left: -1.5px; top: -1.5px; width: 18px; height: 20px; overflow: visible; }
  .cp :global(.cp-hand path) { fill: var(--peer); stroke: var(--color-background); stroke-width: 1.5; stroke-linejoin: round; }
  .cp :global(.cp-tag) {
    max-width: 240px;
    width: max-content;
    box-sizing: border-box;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 1px 6px;
    border-radius: 5px 5px 5px 1px;
    background: var(--peer);
    /* Dark ink on the person's colour, as on the carets of a note. */
    color: rgb(14 16 26);
    font: 650 10.5px/1.5 var(--font-sans);
    letter-spacing: 0.01em;
    box-shadow: 0 2px 8px -2px rgb(0 0 0 / 0.35);
  }
  .cp :global(.cp-hand .cp-tag) {
    position: absolute;
    left: 13px;
    top: 17px;
    border-radius: 1px 5px 5px 5px;
    opacity: 0;
    transition: opacity 160ms var(--ease);
  }
  .cp :global(.cp-hand.named .cp-tag) { opacity: 1; }
  .cp :global(.cp-edge) { position: absolute; left: 0; top: 0; width: 0; height: 0; }
  .cp :global(.cp-edge > span) {
    position: absolute;
    left: -9px;
    top: -9px;
    width: 18px;
    height: 18px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    background: var(--peer);
    color: rgb(14 16 26);
    font: 700 10px/1 var(--font-sans);
    box-shadow: 0 0 0 2px var(--color-background), 0 0 0 3.5px color-mix(in oklch, var(--peer) 45%, transparent);
    transform: scale(var(--iz));
  }
  .cp :global(.own) { opacity: 0.7; }
  .cp :global(.dim) { opacity: 0.45; }
  :global(.cv-node[data-peer-moving]) { filter: opacity(0.35); }
  @media (prefers-reduced-motion: reduce) { .cp :global(*) { transition: none !important; } }
  :global([data-motion='reduce']) .cp :global(*) { transition: none !important; }
</style>
