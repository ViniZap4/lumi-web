<script lang="ts" module>
  // Last text that parsed, per note (memoKey), for "Restaurar última
  // versão válida" after the view remounts. Memory only (this tab).
  const lastValidTexts = new Map<string, string>();
</script>

<script lang="ts">
  // JSON Canvas 1.0 view + editor (SPEC-PARTE2 §6) over a LiveText.
  //
  // Rendering is derived from the CURRENT text. Gestures keep a local
  // draft (positions/sizes) and commit once on drop; every commit
  // plans the gesture's registry ops (canvas.node.update, …) with the
  // lumi-ops/1 planners against the current text and writes the minimal
  // ranged edits, in the file's own JSON style, in ONE transaction
  // (canvas-commit.ts). Selection is by node/edge id, so remote edits
  // never drop it.
  import { filesIn } from '../../lib/attachments/action.ts';
  import { faviconHost, linkFollowed } from '../../lib/favicons.ts';
  import DateIcon from '../DateIcon.svelte';
  import tv from '../../lib/i18n/catalog/canvas.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import { vaultForElement } from '../../lib/attachments/host.ts';
  import { overlayHoldsFocus } from '../../lib/view-focus.ts';
  import { getTranscludeHost } from '../../lib/transclusion/host.svelte.ts';
  import { transcludeIn } from '../../lib/transclusion/action.ts';
  import { fragment } from '@lumi/lfm/fragment';
  import { tick, type Snippet } from 'svelte';
  import type { LiveProvider } from '../../lib/live-presence.ts';
  import type { LiveText } from '../../lib/live-text.ts';
  import {
    parseCanvas, patchNodes, patchEdge, addNode, addEdge, removeItems, newCanvasId, canvasColor, seqOps,
    type CanvasNode, type CanvasEdge, type CanvasNoteRef, type CanvasOp, type CanvasSide, type FileNode, type LinkNode, type TextNode, type GroupNode,
  } from '../../lib/canvas/canvas.ts';
  import {
    zoomAt, panBy, toWorld, toScreen, fitRect, boundsOf, wheel as wheelView, edgeGeometry, curve, sidePoint, nearestSide,
    hitNode, readingOrder, arrowHead, contains, snap, type Viewport, type Point,
  } from '../../lib/canvas/canvas-view.ts';
  import { CanvasKeys } from '../../lib/canvas/canvas-keys.ts';
  import { datedNodes, movesOf, takeBack } from '../../lib/canvas/arrange.ts';
  import { toasts, UNDO_TOAST_MS } from '../../lib/toasts.svelte.ts';
  import { planCanvasCommit } from '../../lib/canvas/canvas-commit.ts';
  import { DEFAULT_DAILY, dailyDate, nodeDates, primaryDate } from '../../lib/ops/dates.ts';
  import { dueLabel } from '../../lib/kanban/card-view.ts';
  import { splitJsonDocuments, newerDocument, keepDocumentText } from '../../lib/canvas/canvas-recover.ts';
  import { diffRange } from '../../lib/text-diff.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { modeKey, type StructuredMode } from '../../lib/structured-mode.svelte.ts';

  interface Props {
    doc: LiveText;
    title?: string;
    /** Open the JSON source; `line` (1-based) puts the cursor there. */
    onsource?: (o?: { line?: number }) => void;
    /** Identity of the note (vault/note) for the last-valid-text memo. */
    memoKey?: string;
    /** Open a vault file (file node): current pane or a split. */
    onopenfile?: (path: string, opts: { split: boolean }) => void;
    /** Open an external URL (link node). Default: new tab, noopener. */
    onopenlink?: (url: string) => void;
    /** Links inside rendered text nodes. */
    onlink?: (href: string, e: MouseEvent) => void;
    /** Notes for the file-node picker. */
    notes?: readonly CanvasNoteRef[];
    /** Markdown of a vault file for file-node previews (null = unavailable). */
    loadNote?: (path: string) => Promise<string | null>;
    status?: string | null;
    autofocus?: boolean;
    /** Reading | Edit (SPEC-PARTE2 §5a). Reading never writes. */
    mode?: StructuredMode;
    /** Mode switch (Reading | Edit | Source control, i/e, Esc/q, ⌘E). */
    onmode?: (m: StructuredMode) => void;
    /** Pane controls at the end of the bar (split panes: one header row). */
    paneControls?: Snippet;
    /** The user may edit this note (role): Reading offers Edit (the
     *  empty state's button, a double-click on empty space). */
    canEdit?: boolean;
    /** A link to the note `id` written in this canvas, in the "Formato
     *  dos links" (a note dropped into a text node being edited). */
    linkFor?: (noteID: string) => string | null;
    /** Who else is here (a live canvas); null: nobody can be. */
    provider?: LiveProvider | null;
  }
  let { provider = null, doc, title = '', onsource, memoKey, onopenfile, onopenlink, onlink, notes = [], loadNote, status = null, autofocus = true, mode = 'edit', onmode, paneControls, canEdit = true, linkFor }: Props = $props();

  // ---- text → canvas ------------------------------------------------------------
  let text = $state('');
  $effect(() => {
    const d = doc;
    text = d.read();
    return d.subscribe(() => {
      text = d.read();
    });
  });
  const parsed = $derived(parseCanvas(text));
  let lastGood = $state<{ nodes: CanvasNode[]; edges: CanvasEdge[] }>({ nodes: [], edges: [] });
  // The last text that parsed (memory, per note): what "Restaurar
  // última versão válida" writes back.
  // svelte-ignore state_referenced_locally
  let lastGoodText = $state<string | null>(memoKey ? (lastValidTexts.get(memoKey) ?? null) : null);
  $effect(() => {
    if (parsed.ok) {
      lastGood = { nodes: parsed.nodes, edges: parsed.edges };
      if (text.trim()) {
        lastGoodText = text;
        if (memoKey) lastValidTexts.set(memoKey, text);
      }
    }
  });
  const invalid = $derived(parsed.ok ? null : parsed.error);
  const stillValid = (t: string): boolean => parseCanvas(t).ok;
  /** The text a repair left: `u` right after it goes back, as it says. */
  let repaired: string | null = null;
  const invalidAt = $derived(parsed.ok ? null : (parsed.at ?? null));
  /** Two whole documents back to back (concurrent first writes). */
  const twoDocs = $derived(invalid ? splitJsonDocuments(text) : null);

  function openSourceAtError(): void {
    onsource?.(invalidAt ? { line: invalidAt.line } : undefined);
  }
  /** Write `next` over the CURRENT text as ONE minimal ranged edit
   *  (one undo step). Allowed while the JSON is invalid. */
  function replaceText(next: string): boolean {
    if (!doc.editable) {
      flash(tv.flash.readOnly);
      return false;
    }
    const e = diffRange(doc.read(), next);
    if (e) doc.apply([e]);
    repaired = doc.read();
    return !!e;
  }
  function restoreLastValid(): void {
    if (lastGoodText != null && replaceText(lastGoodText)) flash(tv.flash.restored);
  }
  function keepNewer(): void {
    const cur = doc.read();
    const docs = splitJsonDocuments(cur);
    if (!docs) return;
    if (replaceText(keepDocumentText(cur, newerDocument(docs, lastGoodText)))) flash(tv.flash.keptNewer);
  }
  const reading = $derived(mode === 'read');
  /** Reading on a canvas the user may switch to Edit (role, live doc). */
  const canRequestEdit = $derived(reading && canEdit && !!onmode && doc.editable && !invalid);
  /** The empty canvas's message (SPEC-PARTE2 §6; Mac `CanvasEmptyState`):
   *  null with nodes or invalid JSON (its banner speaks). */
  const emptyState = $derived.by<'reading' | 'edit' | 'readonly' | null>(() => {
    if (invalid || baseNodes.length) return null;
    if (reading) return canRequestEdit ? 'reading' : 'readonly';
    return editable ? 'edit' : 'readonly';
  });
  const editable = $derived(doc.editable && !invalid && !reading);
  const lockedMsg = $derived(reading ? tv.flash.readingLocked : invalid ? tv.flash.invalidLocked : tv.flash.readOnly);
  const baseNodes = $derived(parsed.ok ? parsed.nodes : lastGood.nodes);

  // Local drafts during gestures (never written until drop).
  let draft = $state<Record<string, { x: number; y: number; width: number; height: number }>>({});
  /** A text node being created (double-click, Texto, a handle dropped on
   *  empty space) and the edge to it: local until the text is done, then
   *  ONE commit (node + edge), one undo step. Empty text: nothing written. */
  let pendingNode = $state<TextNode | null>(null);
  let pendingEdge = $state<CanvasEdge | null>(null);
  const baseEdges = $derived(parsed.ok ? parsed.edges : lastGood.edges);
  const edges = $derived(pendingEdge ? [...baseEdges, pendingEdge] : baseEdges);
  const nodes = $derived([
    ...baseNodes.map((n) => (draft[n.id] ? ({ ...n, ...draft[n.id] } as CanvasNode) : n)),
    ...(pendingNode ? [pendingNode] : []),
  ]);
  const byId = $derived(new Map(nodes.map((n) => [n.id, n])));
  const groups = $derived(nodes.filter((n) => n.type === 'group') as GroupNode[]);
  const cards = $derived(nodes.filter((n) => n.type !== 'group'));

  // Rendered text-node HTML by source. Every edit re-parses the canvas
  // into new node objects; unchanged text skips the markdown renderer.
  // Bounded by the node count (cleared when it outgrows it).
  const textHTML = new Map<string, string>();
  function textNodeHTML(text: string): string {
    let html = textHTML.get(text);
    if (html === undefined) {
      if (textHTML.size > 2 * nodes.length + 64) textHTML.clear();
      html = renderMarkdown(text);
      textHTML.set(text, html);
    }
    return html;
  }

  // ---- dates (SPEC-DATES): a chip on dated text / file nodes -------------------------
  const todayStr = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  type DateChip = { label: string; title: string; tone: string; remind?: boolean; recur?: boolean };
  const dateMemo = new Map<string, DateChip | null>();
  /** The node's date chip (text: its tokens; file: a daily note's day).
   *  Icons (lib/date-icons.ts) lead and trail the label; no emoji. */
  function dateChip(n: CanvasNode): DateChip | null {
    const key = n.type === 'text' ? 't' + (n as TextNode).text : n.type === 'file' ? 'f' + (n as FileNode).file : '';
    if (!key) return null;
    let v = dateMemo.get(key);
    if (v !== undefined) return v;
    v = null;
    if (n.type === 'text') {
      const d = nodeDates((n as TextNode).text);
      const p = primaryDate(d);
      if (p) {
        const done = !!(d.done || d.cancelled);
        const tone = done ? 'done' : d.due && d.due < todayStr ? 'overdue' : '';
        v = { label: `${dueLabel(todayStr, p)}${d.time ? ' · ' + d.time : ''}`, title: `${fmt(tv.node.dateTitle, { date: `${p}${d.time ? ' ' + d.time : ''}` })}${d.remind ? tv.node.dateReminder : ''}${d.recurrence ? tv.node.dateRepeats : ''}`, tone, remind: !!d.remind, recur: !!d.recurrence };
      }
    } else {
      const day = dailyDate((n as FileNode).file, DEFAULT_DAILY);
      if (day) v = { label: dueLabel(todayStr, day), title: fmt(tv.node.dailyTitle, { day }), tone: '' };
    }
    if (dateMemo.size > 4 * nodes.length + 64) dateMemo.clear();
    dateMemo.set(key, v);
    return v;
  }

  /** A date axis when the canvas reads as a timeline: ≥ 2 distinct
   *  primary dates among text nodes, each date in one column (one x), x
   *  growing with the date — what canvas.layout timeline produces. */
  const axis = $derived.by((): { x0: number; x1: number; y: number; cols: { date: string; x: number; label: string }[] } | null => {
    const byDate = new Map<string, number>();
    let x1 = -Infinity;
    let y = Infinity;
    for (const n of nodes) {
      if (n.type !== 'text') continue;
      const p = primaryDate(nodeDates((n as TextNode).text));
      if (!p) continue;
      const x = byDate.get(p);
      if (x !== undefined && x !== n.x) return null;
      byDate.set(p, n.x);
      x1 = Math.max(x1, n.x + n.width);
      y = Math.min(y, n.y);
    }
    if (byDate.size < 2) return null;
    const cols = [...byDate].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, x]) => ({ date, x, label: dueLabel(todayStr, date) }));
    for (let i = 1; i < cols.length; i++) if (cols[i].x <= cols[i - 1].x) return null;
    return { x0: cols[0].x, x1, y: y - 34, cols };
  });

  /** "Organizar por data" (SPEC-DATES §3.5): canvas.layout timeline over
   *  the blocks with a date (of the selection, with 2+ selected), outside
   *  groups. The others stay. One commit, one undo step, and a toast that
   *  takes back these moves only. */
  let arrangeToast: number | null = null;
  function arrangeByDate(): void {
    if (!editable) return flash(lockedMsg);
    const { ids, held } = datedNodes(baseNodes, selected.length > 1 ? selected : []);
    if (ids.length < 2) {
      toasts.push(held ? tv.flash.datedInGroups : ids.length ? tv.flash.oneDated : tv.flash.noneDated);
      return;
    }
    const before = baseNodes;
    const op = Object.assign((d: never) => d, { calls: () => [{ op: 'canvas.layout', args: { algo: 'timeline', ids } }] });
    commit(op as unknown as CanvasOp);
    const moves = movesOf(before, baseNodes);
    if (!moves.length) return flash(tv.flash.nothingToMove);
    arrangeToast = toasts.push(plural(tv.flash.arranged, ids.length), 'info', UNDO_TOAST_MS, { label: tv.flash.undo, run: () => {
      const { patch, kept } = takeBack(moves, baseNodes);
      if (Object.keys(patch).length && !commit(patchNodes(patch))) return;
      if (kept) toasts.push(plural(tv.flash.arrangeKept, kept));
    } });
    fitAll();
  }
  // Its button acts on this canvas: it goes with it.
  $effect(() => () => {
    if (arrangeToast !== null) toasts.dismiss(arrangeToast);
  });

  const MAX_BYTES = 4 * 1024 * 1024;
  /** Plans `op` with the lumi-ops/1 planners against the CURRENT text
   *  and applies every step in one transaction (canvas-commit.ts). */
  function commit(op: CanvasOp): boolean {
    if (!editable) {
      flash(lockedMsg);
      return false;
    }
    const cur = doc.read();
    const plan = planCanvasCommit(cur, op);
    if (plan.error) console.warn('canvas: op not applied', plan.error.code, plan.error.message);
    // Server limit: 4 MiB of UTF-8 per file.
    if (plan.steps.length && plan.text.length > 1_000_000 && new TextEncoder().encode(plan.text).length > MAX_BYTES) {
      flash(tv.flash.tooLarge);
      return false;
    }
    if (plan.steps.length === 1) doc.apply(plan.steps[0]);
    else if (plan.steps.length) doc.applySeq(plan.steps);
    return plan.steps.length > 0;
  }

  // ---- viewport ---------------------------------------------------------------------
  let root = $state<HTMLElement | null>(null);
  let w = $state(0);
  let h = $state(0);
  let view = $state<Viewport>({ x: 0, y: 0, zoom: 1 });

  // Viewport culling (WP0.5): a big canvas mounts only the cards near
  // the viewport. The window is the visible world rect grown by one
  // viewport on each side, snapped to half-viewport steps, so a pan
  // re-filters only when it crosses a step, never per frame (the key is
  // a string, so an unchanged window does not invalidate anything).
  // Selected and edited cards always stay mounted.
  const CULL_MIN = 120;
  const cullKey = $derived.by((): string => {
    if (cards.length < CULL_MIN || w <= 0 || h <= 0) return '';
    const z = view.zoom || 1;
    const vw = w / z;
    const vh = h / z;
    const x0 = -view.x / z;
    const y0 = -view.y / z;
    const sx = vw / 2;
    const sy = vh / 2;
    const l = Math.floor((x0 - vw) / sx) * sx;
    const t = Math.floor((y0 - vh) / sy) * sy;
    const r = Math.ceil((x0 + 2 * vw) / sx) * sx;
    const b = Math.ceil((y0 + 2 * vh) / sy) * sy;
    return `${l} ${t} ${r} ${b}`;
  });
  const shownCards = $derived.by((): CanvasNode[] => {
    if (!cullKey) return cards;
    const [l, t, r, b] = cullKey.split(' ').map(Number);
    const keep = new Set(selected);
    if (editing) keep.add(editing.id);
    return cards.filter((n) => keep.has(n.id) || (n.x < r && n.x + n.width > l && n.y < b && n.y + n.height > t));
  });
  // The opening reveal staggers node pops; after it, spawns are instant.
  let opening = $state(true);
  $effect(() => {
    const t = setTimeout(() => (opening = false), 900);
    return () => clearTimeout(t);
  });
  let fitted = false;
  let easing = $state(false);
  let easeTimer: ReturnType<typeof setTimeout> | null = null;

  // Inertia (docs/DESIGN-LANGUAGE.md §6.5): a released pan keeps the
  // pointer's velocity and coasts to rest (exponential friction, time
  // based so it is frame-rate independent). Any new gesture, wheel or
  // key stops it at once. Transform-only: the world layer moves on the
  // compositor.
  let panTrail: { x: number; y: number; t: number }[] = [];
  let coastRaf = 0;
  function stopCoast(): void {
    if (coastRaf) cancelAnimationFrame(coastRaf);
    coastRaf = 0;
  }
  function coast(): void {
    stopCoast();
    if (!motionAllowed() || panTrail.length < 2) return;
    const a = panTrail[0];
    const b = panTrail[panTrail.length - 1];
    const dt = b.t - a.t;
    if (dt <= 0 || performance.now() - b.t > 60) return;
    let vx = (b.x - a.x) / dt;
    let vy = (b.y - a.y) / dt;
    if (Math.hypot(vx, vy) < 0.15) return;
    let last = performance.now();
    const step = (now: number) => {
      const ms = Math.min(48, now - last);
      last = now;
      view = { ...view, x: view.x + vx * ms, y: view.y + vy * ms };
      const k = Math.exp(-ms / 260);
      vx *= k;
      vy *= k;
      coastRaf = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    coastRaf = requestAnimationFrame(step);
  }

  function setView(v: Viewport, ease = false): void {
    if (coastRaf && !ease) stopCoast();
    if (ease && motionAllowed()) {
      easing = true;
      if (easeTimer) clearTimeout(easeTimer);
      easeTimer = setTimeout(() => (easing = false), 320);
    }
    view = v;
  }
  /** Height of the floating title bar (.cv-bar) over the board. */
  const BAR_H = 36;
  function fitAll(ease = true): void {
    setView(fitRect(boundsOf(nodes), w, h - BAR_H, 40), ease);
    view = { ...view, y: view.y + BAR_H };
  }
  $effect(() => {
    if (!fitted && w > 0 && h > 0 && parsed.ok) {
      fitted = true;
      fitAll(false);
    }
  });
  $effect(() => {
    if (autofocus && root && !overlayHoldsFocus()) root.focus({ preventScroll: true });
  });

  function screenPoint(e: { clientX: number; clientY: number }): Point {
    const r = root!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function worldPoint(e: { clientX: number; clientY: number }): Point {
    return toWorld(view, screenPoint(e));
  }
  function centerWorld(): Point {
    return toWorld(view, { x: w / 2, y: h / 2 });
  }
  function reveal(n: CanvasNode): void {
    const a = toScreen(view, { x: n.x, y: n.y });
    const b = toScreen(view, { x: n.x + n.width, y: n.y + n.height });
    if (a.x >= 0 && a.y >= BAR_H && b.x <= w && b.y <= h) return;
    setView({ ...view, x: w / 2 - (n.x + n.width / 2) * view.zoom, y: (h + BAR_H) / 2 - (n.y + n.height / 2) * view.zoom }, true);
  }

  // Wheel: non-passive so Ctrl/Cmd+wheel (and trackpad pinch) can zoom.
  $effect(() => {
    const el = root;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const sc = (e.target as HTMLElement).closest?.('.cv-scrollable') as HTMLElement | null;
      // Node content scrolls inside its box when it overflows; otherwise
      // the wheel pans the board.
      if (sc && !(e.ctrlKey || e.metaKey) && sc.scrollHeight > sc.clientHeight + 1) return;
      e.preventDefault();
      setView(wheelView(view, e, screenPoint(e)));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); stopCoast(); };
  });

  // ---- selection / editing ------------------------------------------------------------
  let selected = $state<string[]>([]);
  let selectedEdge = $state<string | null>(null);
  const selNode = $derived(selected.length === 1 ? (byId.get(selected[0]) ?? null) : null);
  const hasSelection = $derived(selected.length > 0 || !!selectedEdge);
  $effect(() => {
    // Drop ids that no longer exist (deleted remotely).
    const ids = new Set(nodes.map((n) => n.id));
    if (selected.some((id) => !ids.has(id))) selected = selected.filter((id) => ids.has(id));
    if (selectedEdge && !edges.some((e) => e.id === selectedEdge)) selectedEdge = null;
  });
  function select(ids: string[], edge: string | null = null): void {
    selected = ids;
    selectedEdge = edge;
  }

  type Editing =
    | { kind: 'text'; id: string; draft: string; isNew: boolean }
    | { kind: 'label'; id: string; draft: string }
    | { kind: 'edge'; id: string; draft: string };
  let editing = $state<Editing | null>(null);

  function startEdit(n: CanvasNode, isNew = false): void {
    if (!editable) return flash(lockedMsg);
    select([n.id]);
    if (n.type === 'text') editing = { kind: 'text', id: n.id, draft: (n as TextNode).text, isNew };
    else if (n.type === 'group') editing = { kind: 'label', id: n.id, draft: (n as GroupNode).label ?? '' };
  }
  function startEdgeEdit(e: CanvasEdge): void {
    if (!editable) return flash(lockedMsg);
    select([], e.id);
    editing = { kind: 'edge', id: e.id, draft: e.label ?? '' };
  }
  // The inline editors' binding. Svelte re-reads a bound value one tick
  // after an input event; Esc may have closed the editor by then.
  const draftGet = () => editing?.draft ?? '';
  const draftSet = (v: string) => {
    if (editing) editing.draft = v;
  };
  function finishEdit(): void {
    const e = editing;
    if (!e) return;
    editing = null;
    if (e.kind === 'text') {
      // One commit per edit (Esc / click-out), never per keystroke.
      const pn = pendingNode;
      const pe = pendingEdge;
      if (pn && pn.id === e.id) {
        pendingNode = null;
        pendingEdge = null;
        if (e.draft.trim()) {
          const add = addNode({ ...pn, text: e.draft });
          commit(pe ? seqOps(add, addEdge(pe)) : add);
        } else select([]);
      } else {
        const cur = byId.get(e.id);
        if (e.isNew && !e.draft.trim()) commit(removeItems([e.id]));
        else if (!cur || cur.type !== 'text' || (cur as TextNode).text !== e.draft) commit(patchNodes({ [e.id]: { text: e.draft } }));
      }
    } else if (e.kind === 'label') {
      commit(patchNodes({ [e.id]: { label: e.draft.trim() || undefined } }));
    } else {
      commit(patchEdge(e.id, { label: e.draft.trim() || undefined }));
    }
    void tick().then(() => root?.focus({ preventScroll: true }));
  }
  /** An explorer note dropped into the text node being edited → a link
   *  to it at the caret (links contract §2). */
  function onEditDrop(e: DragEvent): void {
    const key = e.dataTransfer?.getData('text/x-lumi-key') ?? '';
    if (!key.startsWith('n:') || !linkFor || editing?.kind !== 'text') return;
    const link = linkFor(key.slice(2));
    if (!link) return;
    e.preventDefault();
    e.stopPropagation();
    const ta = e.currentTarget as HTMLTextAreaElement;
    const at = ta.selectionStart ?? editing.draft.length;
    editing.draft = editing.draft.slice(0, at) + link + editing.draft.slice(ta.selectionEnd ?? at);
    void tick().then(() => ta.setSelectionRange(at + link.length, at + link.length));
  }
  function onEditDragOver(e: DragEvent): void {
    if (!linkFor || ![...(e.dataTransfer?.types ?? [])].includes('text/x-lumi-key')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'link';
  }
  function onEditKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      finishEdit();
    } else if (e.key === 'Enter' && editing?.kind !== 'text') {
      e.preventDefault();
      finishEdit();
    }
  }
  /** Marks a clipped node body (`data-clip`: a soft bottom fade) while
   *  more content sits below its box (#11, #19). */
  function clipFade(el: HTMLElement) {
    const check = () => {
      const more = el.scrollHeight - el.clientHeight - el.scrollTop > 1;
      if (more !== el.hasAttribute('data-clip')) el.toggleAttribute('data-clip', more);
    };
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(check) : null;
    mo?.observe(el, { childList: true, subtree: true });
    el.addEventListener('scroll', check, { passive: true });
    queueMicrotask(check);
    return {
      destroy() {
        ro?.disconnect();
        mo?.disconnect();
        el.removeEventListener('scroll', check);
      },
    };
  }
  function focusEl(el: HTMLInputElement | HTMLTextAreaElement): void {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }

  // ---- creating -----------------------------------------------------------------------------
  /** Grid for moves, resizes and new nodes (Alt frees them). */
  const GRID = 20;
  const NEW_W = 260;
  const NEW_H = 80;
  /** A new text node in edit mode; written once its text is done. */
  function addTextAt(p: Point, edge: { from: string; side: CanvasSide } | null = null, centred = true): void {
    if (!editable) return flash(lockedMsg);
    if (editing) finishEdit();
    let x = p.x - NEW_W / 2;
    let y = p.y - NEW_H / 2;
    let toSide: CanvasSide = 'left';
    if (edge && !centred) {
      // The new node's facing side sits where the handle was dropped.
      const opp: Record<CanvasSide, CanvasSide> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
      toSide = opp[edge.side];
      if (edge.side === 'right') x = p.x;
      else if (edge.side === 'left') x = p.x - NEW_W;
      else if (edge.side === 'bottom') y = p.y;
      else y = p.y - NEW_H;
      if (edge.side === 'left' || edge.side === 'right') y = p.y - NEW_H / 2;
      else x = p.x - NEW_W / 2;
    }
    const node: TextNode = { id: newCanvasId(), type: 'text', text: '', x: snap(x, GRID), y: snap(y, GRID), width: NEW_W, height: NEW_H };
    pendingNode = node;
    pendingEdge = edge ? { id: newCanvasId(), fromNode: edge.from, fromSide: edge.side, toNode: node.id, toSide } : null;
    select([node.id]);
    editing = { kind: 'text', id: node.id, draft: '', isNew: true };
  }
  function addGroupAt(p: Point): void {
    if (!editable) return flash(lockedMsg);
    const g: GroupNode = { id: newCanvasId(), type: 'group', label: tv.node.groupDefault, x: snap(p.x - 240, GRID), y: snap(p.y - 160, GRID), width: 480, height: 320 };
    if (commit(addNode(g))) {
      select([g.id]);
      editing = { kind: 'label', id: g.id, draft: tv.node.groupDefault };
    }
  }
  let linkPrompt = $state<{ url: string; at: Point } | null>(null);
  function addLink(): void {
    const lp = linkPrompt;
    linkPrompt = null;
    if (!lp) return;
    let u = lp.url.trim();
    if (u && !/^[a-z]+:\/\//i.test(u)) u = 'https://' + u;
    if (!u) return;
    if (!safeURL(u)) return flash(tv.flash.httpOnly);
    const node: LinkNode = { id: newCanvasId(), type: 'link', url: u, x: snap(lp.at.x - 180, GRID), y: snap(lp.at.y - 60, GRID), width: 360, height: 120 };
    if (commit(addNode(node))) select([node.id]);
    void tick().then(() => root?.focus({ preventScroll: true }));
  }
  function onLinkKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      addLink();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      linkPrompt = null;
      root?.focus();
    }
  }
  function nextSlot(wd: number): Point {
    const s = selNode;
    if (s) return { x: s.x + s.width + 60 + wd / 2, y: s.y + 30 };
    return centerWorld();
  }

  let picker = $state<{ query: string; at: Point; cursor: number; images?: boolean } | null>(null);
  const pickList = $derived.by(() => {
    if (!picker) return [];
    const q = picker.query.trim().toLowerCase();
    const img = !!picker.images;
    return notes.filter((n) => IMAGE.test(n.path) === img && (!q || n.path.toLowerCase().includes(q) || (n.title ?? '').toLowerCase().includes(q))).slice(0, 50);
  });
  function openPicker(at?: Point, images = false): void {
    if (!editable) return flash(lockedMsg);
    linkPrompt = null;
    picker = { query: '', at: at ?? nextSlot(400), cursor: 0, images };
  }
  function pickNote(n: CanvasNoteRef): void {
    const at = picker?.at ?? centerWorld();
    picker = null;
    const node: FileNode = { id: newCanvasId(), type: 'file', file: n.path, x: snap(at.x - 200, GRID), y: snap(at.y - 150, GRID), width: 400, height: 300 };
    if (commit(addNode(node))) select([node.id]);
    void tick().then(() => root?.focus({ preventScroll: true }));
  }
  // ---- dropped files (attachments) → file nodes -------------------------------------
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  function onFileDragOver(e: DragEvent): void {
    if (!hasFiles(e) || !editable || !vaultForElement(root)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }
  /** Upload each dropped file and add a `file` node at the drop point
   *  (one commit per node, CRDT §13.1). */
  function onFileDrop(e: DragEvent): void {
    if (!hasFiles(e)) return;
    e.preventDefault();
    // Uploads go to the canvas's book (a cross-book pane's, §3.1).
    const vaultID = vaultForElement(root);
    if (!editable || !vaultID) return flash(lockedMsg);
    const at = worldPoint(e);
    const files = Array.from(e.dataTransfer?.files ?? []);
    void import('../../lib/attachments/canvas-drop.ts').then((m) => m.dropOnCanvas(vaultID, files, {
      flash,
      add: (file, i) => {
        const node: FileNode = { id: newCanvasId(), type: 'file', file, x: Math.round(at.x - 160 + i * 30), y: Math.round(at.y - 120 + i * 30), width: 320, height: 240 };
        if (commit(addNode(node))) select([node.id]);
      },
    }));
  }

  function onPickerKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (!picker) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      picker = null;
      root?.focus();
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault();
      picker.cursor = Math.min(pickList.length - 1, picker.cursor + 1);
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault();
      picker.cursor = Math.max(0, picker.cursor - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const n = pickList[picker.cursor];
      if (n) pickNote(n);
    }
  }

  // ---- opening --------------------------------------------------------------------------------
  function safeURL(u: string): string | null {
    try {
      const x = new URL(u);
      return x.protocol === 'http:' || x.protocol === 'https:' ? x.toString() : null;
    } catch {
      return null;
    }
  }
  /** A file node's `subpath` (`#Título`, `#^id`) without its `#`. */
  function subOf(n: CanvasNode): string {
    return ((n as FileNode).subpath ?? '').replace(/^#/, '').trim();
  }
  function openNode(n: CanvasNode, split = false): void {
    if (n.type === 'file') {
      const f = (n as FileNode).file;
      const sub = subOf(n);
      // The heading / block travels as the link fragment (SPEC-PARTE2 §14).
      if (f) onopenfile?.(sub ? `${f}#${encodeURIComponent(sub)}` : f, { split });
    } else if (n.type === 'link') {
      const u = safeURL((n as LinkNode).url);
      if (!u) return flash(tv.flash.httpOnly);
      linkFollowed(u, root);
      if (onopenlink) onopenlink(u);
      else window.open(u, '_blank', 'noopener,noreferrer');
    }
  }
  function activate(): void {
    if (selectedEdge) {
      const e = edges.find((x) => x.id === selectedEdge);
      if (e && !reading) startEdgeEdit(e);
      return;
    }
    const n = selNode;
    if (!n) return;
    if (n.type === 'text' || n.type === 'group') {
      if (!reading) startEdit(n);
    }
    else openNode(n);
  }

  // ---- file previews ------------------------------------------------------------------------
  let previews = $state<Record<string, { state: 'loading' | 'ok' | 'missing'; html: string }>>({});
  const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i;
  /** Book media / PDFs: not notes, no markdown preview. */
  const MEDIA = /\.(mp4|webm|mov|m4v|mp3|m4a|ogg|wav|flac|pdf)$/i;
  /** Preview key: the file plus its subpath (one node may show a section). */
  const pvKey = (n: CanvasNode) => (n as FileNode).file + '\u0000' + subOf(n);
  $effect(() => {
    for (const n of baseNodes) {
      if (n.type !== 'file') continue;
      const f = (n as FileNode).file;
      const key = pvKey(n);
      const sub = subOf(n);
      if (!f || previews[key] || IMAGE.test(f) || MEDIA.test(f) || /\.canvas$/i.test(f)) continue;
      if (!loadNote) {
        previews[key] = { state: 'missing', html: '' };
        continue;
      }
      previews[key] = { state: 'loading', html: '' };
      void loadNote(f).then(
        (md) => {
          // `subpath` shows that fragment (SPEC-LFM 1.2 §3.16), else the first lines.
          const text = md == null ? null : sub ? fragment(md, sub) : md.split('\n').slice(0, 40).join('\n');
          previews[key] = text == null ? { state: 'missing', html: '' } : { state: 'ok', html: renderMarkdown(text) };
        },
        () => {
          previews[key] = { state: 'missing', html: '' };
        },
      );
    }
  });
  const txHost = getTranscludeHost();
  function baseName(p: string): string {
    return p.split('/').pop()!.replace(/\.md$/i, '');
  }
  function hostOf(u: string): string {
    try {
      return new URL(u).host;
    } catch {
      return u;
    }
  }

  // ---- color -------------------------------------------------------------------------------
  function colorCSS(c: unknown): string | null {
    const v = canvasColor(c);
    if (!v) return null;
    return 'preset' in v ? `var(--canvas-${v.preset})` : v.hex;
  }
  function setColor(c: string | null): void {
    if (selectedEdge) commit(patchEdge(selectedEdge, { color: c ?? undefined }));
    else if (selected.length) commit(patchNodes(Object.fromEntries(selected.map((id) => [id, { color: c ?? undefined }]))));
  }
  const PRESETS = ['1', '2', '3', '4', '5', '6'];

  // ---- pointer gestures ------------------------------------------------------------------------
  type Gesture =
    | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }
    | { kind: 'move'; start: Point; origin: Record<string, { x: number; y: number; width: number; height: number }>; moved: boolean }
    | { kind: 'resize'; id: string; start: Point; w0: number; h0: number; x0: number; y0: number }
    | { kind: 'connect'; from: string; side: CanvasSide; to: Point }
    | { kind: 'marquee'; start: Point; to: Point; base: string[] }
    | { kind: 'pinch'; d0: number; z0: Viewport; m0: Point };
  let gesture = $state<Gesture | null>(null);
  const pointers = new Map<number, Point>();
  /** Last client position per pointer (no layout read while panning). */
  const clientPts = new Map<number, Point>();
  let spaceDown = $state(false);

  function isTyping(t: EventTarget | null): boolean {
    return !!(t as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]');
  }

  function onpointerdown(e: PointerEvent): void {
    if (!root) return;
    stopCoast();
    panTrail = [];
    const t = e.target as HTMLElement;
    if (isTyping(t) || t.closest('.cv-ui')) return;
    root.focus({ preventScroll: true });
    pointers.set(e.pointerId, screenPoint(e));
    clientPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      flushPan();
      for (const [id, c] of clientPts) if (pointers.has(id)) pointers.set(id, screenPoint({ clientX: c.x, clientY: c.y }));
      const [a, b] = [...pointers.values()];
      draft = {};
      gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: view, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
      return;
    }
    if (e.button !== 0 && e.button !== 1) return;
    root.setPointerCapture?.(e.pointerId);
    if (picker) picker = null;
    if (linkPrompt) linkPrompt = null;
    if (editing) finishEdit();

    if (spaceDown || e.button === 1) {
      gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      return;
    }
    const handle = t.closest<HTMLElement>('[data-handle]');
    const nodeEl = t.closest<HTMLElement>('[data-node-id]');
    const edgeEl = t.closest<HTMLElement>('[data-edge-id]');
    if (handle && nodeEl && editable) {
      gesture = { kind: 'connect', from: nodeEl.dataset.nodeId!, side: handle.dataset.handle as CanvasSide, to: worldPoint(e) };
      return;
    }
    if (t.closest('[data-resize]') && nodeEl && editable) {
      const n = byId.get(nodeEl.dataset.nodeId!)!;
      select([n.id]);
      gesture = { kind: 'resize', id: n.id, start: worldPoint(e), w0: n.width, h0: n.height, x0: n.x, y0: n.y };
      return;
    }
    if (nodeEl) {
      const id = nodeEl.dataset.nodeId!;
      if (t.closest('a[href]')) {
        // Links inside text nodes: captured, the click would go to the canvas.
        root.releasePointerCapture?.(e.pointerId);
        return;
      }
      if (e.shiftKey) select(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
      else if (!selected.includes(id)) select([id]);
      if (!editable) return;
      // Moving a group carries the nodes inside it.
      const ids = new Set(selected.includes(id) ? selected : [id]);
      for (const g of nodes) if (ids.has(g.id) && g.type === 'group') for (const n of nodes) if (n !== g && contains(g, n)) ids.add(n.id);
      const origin: Record<string, { x: number; y: number; width: number; height: number }> = {};
      for (const nid of ids) {
        const n = byId.get(nid);
        if (n) origin[nid] = { x: n.x, y: n.y, width: n.width, height: n.height };
      }
      gesture = { kind: 'move', start: worldPoint(e), origin, moved: false };
      return;
    }
    if (edgeEl) {
      select([], edgeEl.dataset.edgeId!);
      return;
    }
    if (!e.shiftKey) select([]);
    // Edit: a drag on empty space draws a marquee (pan: space+drag, the
    // middle button, the trackpad). Reading: it pans.
    if (editable) {
      const p = worldPoint(e);
      gesture = { kind: 'marquee', start: p, to: p, base: e.shiftKey ? [...selected] : [] };
      return;
    }
    gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
  }
  function marqueeRect(g: { start: Point; to: Point }) {
    return { x: Math.min(g.start.x, g.to.x), y: Math.min(g.start.y, g.to.y), width: Math.abs(g.to.x - g.start.x), height: Math.abs(g.to.y - g.start.y) };
  }

  // Pan perf: pointermove can fire several times per frame; the view
  // is written once per animation frame, and a pan never reads layout
  // (screenPoint's getBoundingClientRect forced a style recalc of the
  // just-moved layers on every event).
  let panRaf = 0;
  let panNext: Viewport | null = null;
  function schedulePan(v: Viewport): void {
    panNext = v;
    if (panRaf) return;
    panRaf = requestAnimationFrame(() => {
      panRaf = 0;
      if (panNext) setView(panNext);
      panNext = null;
    });
  }
  function flushPan(): void {
    if (panRaf) cancelAnimationFrame(panRaf);
    panRaf = 0;
    if (panNext) setView(panNext);
    panNext = null;
  }
  $effect(() => () => {
    if (panRaf) cancelAnimationFrame(panRaf);
  });

  function onpointermove(e: PointerEvent): void {
    if (pointers.has(e.pointerId)) {
      clientPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size > 1 || gesture?.kind !== 'pan') pointers.set(e.pointerId, screenPoint(e));
    }
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = zoomAt(g.z0, g.m0.x, g.m0.y, d / (g.d0 || 1));
      setView(panBy(z, m.x - g.m0.x, m.y - g.m0.y));
      return;
    }
    if (g.kind === 'pan') {
      schedulePan({ ...view, x: g.vx + e.clientX - g.sx, y: g.vy + e.clientY - g.sy });
      const t = performance.now();
      panTrail.push({ x: e.clientX, y: e.clientY, t });
      while (panTrail.length > 2 && t - panTrail[0].t > 80) panTrail.shift();
      return;
    }
    const p = worldPoint(e);
    if (g.kind === 'move') {
      const dx = p.x - g.start.x;
      const dy = p.y - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) * view.zoom < 3) return;
      g.moved = true;
      // Snap the move by the first node's corner (the group keeps its
      // shape); Alt frees it.
      const first = Object.values(g.origin)[0];
      let sdx = dx;
      let sdy = dy;
      if (first && !e.altKey) {
        sdx = snap(first.x + dx, GRID) - first.x;
        sdy = snap(first.y + dy, GRID) - first.y;
      }
      const next: typeof draft = {};
      for (const [id, o] of Object.entries(g.origin)) next[id] = { ...o, x: Math.round(o.x + sdx), y: Math.round(o.y + sdy) };
      draft = next;
    } else if (g.kind === 'resize') {
      const fit = (v: number, min: number) => Math.max(min, e.altKey ? Math.round(v) : snap(v, GRID));
      draft = { [g.id]: { x: g.x0, y: g.y0, width: fit(g.w0 + p.x - g.start.x, 120), height: fit(g.h0 + p.y - g.start.y, 60) } };
    } else if (g.kind === 'connect') {
      gesture = { ...g, to: p };
    } else if (g.kind === 'marquee') {
      const next = { ...g, to: p };
      gesture = next;
      const r = marqueeRect(next);
      if (r.width * view.zoom < 4 && r.height * view.zoom < 4) return;
      const hit = nodes.filter((n) => n.x < r.x + r.width && n.x + n.width > r.x && n.y < r.y + r.height && n.y + n.height > r.y && !(n.type === 'group' && contains(n, r))).map((n) => n.id);
      const ids = [...new Set([...g.base, ...hit])];
      if (ids.length !== selected.length || ids.some((id, i) => selected[i] !== id)) select(ids);
    }
  }

  function onpointerup(e: PointerEvent): void {
    flushPan();
    pointers.delete(e.pointerId);
    clientPts.delete(e.pointerId);
    const g = gesture;
    if (g?.kind === 'pinch') {
      if (pointers.size < 2) gesture = null;
      return;
    }
    gesture = null;
    if (!g) return;
    if (g.kind === 'pan') {
      coast();
      return;
    }
    const d = draft;
    if (g.kind === 'move' || g.kind === 'resize') {
      // Commit once, on drop (no per-frame CRDT traffic).
      draft = {};
      if ((g.kind === 'move' && g.moved) || g.kind === 'resize') {
        commit(patchNodes(Object.fromEntries(Object.entries(d).map(([id, r]) => [id, g.kind === 'move' ? { x: r.x, y: r.y } : { width: r.width, height: r.height }]))));
      }
    } else if (g.kind === 'connect') {
      const target = hitNode(nodes.filter((n) => n.id !== g.from), g.to);
      if (target) {
        const edge: CanvasEdge = { id: newCanvasId(), fromNode: g.from, fromSide: g.side, toNode: target.id, toSide: nearestSide(target, g.to) };
        if (commit(addEdge(edge))) select([], edge.id);
      } else {
        // Dropped on empty space: a new text node there plus the edge,
        // open for typing; written together when the text is done.
        const a = byId.get(g.from);
        const sp = a ? sidePoint(a, g.side) : g.to;
        if (Math.hypot(g.to.x - sp.x, g.to.y - sp.y) * view.zoom > 24) addTextAt(g.to, { from: g.from, side: g.side }, false);
      }
    }
  }

  function ondblclick(e: MouseEvent): void {
    // The press captured the pointer, so the event names the canvas itself:
    // what is under the pointer is asked, or a block would get a new one on top.
    const under = e.target === root ? document.elementFromPoint?.(e.clientX, e.clientY) : null;
    const t = (under && root?.contains(under) ? under : e.target) as HTMLElement;
    if (isTyping(t) || t.closest('.cv-ui')) return;
    const nodeEl = t.closest<HTMLElement>('[data-node-id]');
    const edgeEl = t.closest<HTMLElement>('[data-edge-id]');
    if (reading) {
      // Reading: double-click opens file / link nodes; on empty space it
      // is the way into Edit (the gesture that creates a card there).
      const n = nodeEl ? byId.get(nodeEl.dataset.nodeId!) : null;
      if (n && (n.type === 'file' || n.type === 'link')) openNode(n, e.metaKey || e.ctrlKey);
      else if (!nodeEl && !edgeEl) {
        if (canRequestEdit) onmode?.('edit');
        else flash(lockedMsg);
      }
      return;
    }
    if (nodeEl) {
      const n = byId.get(nodeEl.dataset.nodeId!);
      if (!n) return;
      if (n.type === 'text') startEdit(n);
      else if (n.type === 'group') {
        if (t.closest('.cv-group-label')) startEdit(n);
        else addTextAt(worldPoint(e));
      } else openNode(n, e.metaKey || e.ctrlKey);
      return;
    }
    if (edgeEl) {
      const ed = edges.find((x) => x.id === edgeEl.dataset.edgeId);
      if (ed) startEdgeEdit(ed);
      return;
    }
    addTextAt(worldPoint(e));
  }

  /** Mini bar over the one selected node: color, edit, open, delete. */
  const miniBar = $derived.by(() => {
    const n = selNode;
    if (!n || !editable || gesture || editing || picker || pendingNode) return null;
    const top = toScreen(view, { x: n.x + n.width / 2, y: n.y });
    if (top.y < BAR_H + 44 || top.x < 0 || top.x > w) return null;
    return { n, x: top.x, y: top.y - 10 };
  });
  let swatchesOpen = $state(false);
  $effect(() => {
    void selNode;
    swatchesOpen = false;
  });

  // ---- keyboard -------------------------------------------------------------------------------
  const keys = new CanvasKeys();
  let pending = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  function flash(msg: string): void {
    notice = msg;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), 2200);
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.target !== root || editing || picker) return;
    // Esc takes a drag back: nothing was written, and the others see it end.
    if (e.key === 'Escape' && gesture && gesture.kind !== 'pan' && gesture.kind !== 'pinch') {
      gesture = null;
      draft = {};
      e.preventDefault();
      return;
    }
    if (e.key === ' ') {
      // Held Space pans (with a drag); the key itself still reaches the
      // shell as the leader (Space g h, Space Space …), like every pane.
      spaceDown = true;
      if (e.repeat) e.preventDefault();
      return;
    }
    if (onmode) {
      const m = modeKey(e, mode, !hasSelection && !keys.pending);
      if (m) {
        keys.reset();
        pending = null;
        e.preventDefault();
        if (m !== mode) onmode(m);
        return;
      }
    }
    const had = keys.pending;
    const a = keys.feed(e, hasSelection, reading);
    pending = keys.pending;
    if (!a) {
      // `Ctrl-w …` other than f / Enter is a window command: leave both
      // keys to the shell's pane keys (lib/pane-nav.ts).
      if ((keys.pending && keys.pending !== 'C-w') || (had && had !== 'C-w')) e.preventDefault();
      return;
    }
    switch (a.kind) {
      case 'cycle': {
        const order = readingOrder(nodes);
        if (!order.length) break;
        const i = selNode ? order.findIndex((n) => n.id === selNode.id) : -1;
        const n = order[(i + a.dir + order.length) % order.length] ?? order[0];
        select([n.id]);
        reveal(n);
        break;
      }
      case 'activate':
        activate();
        break;
      case 'openFile':
        if (selNode?.type === 'file') openNode(selNode, a.split);
        break;
      case 'pan':
        setView(panBy(view, a.dx, a.dy), true);
        break;
      case 'nudge':
        if (selected.length) {
          commit(patchNodes(Object.fromEntries(selected.map((id) => {
            const n = byId.get(id)!;
            return [id, { x: n.x + a.dx, y: n.y + a.dy }];
          }))));
        } else setView(panBy(view, -a.dx, -a.dy), true);
        break;
      case 'zoom':
        setView(zoomAt(view, w / 2, h / 2, a.factor), true);
        break;
      case 'fit':
        fitAll();
        break;
      case 'addText':
        addTextAt(nextSlot(250));
        break;
      case 'addFile':
        openPicker();
        break;
      case 'delete':
        commit(removeItems(selected, selectedEdge ? [selectedEdge] : []));
        select([]);
        break;
      case 'color':
        setColor(a.color);
        break;
      case 'undo':
        if (editable && doc.undo?.(doc.read() === repaired ? undefined : stillValid) === false) flash(tv.flash.undoBreaks);
        break;
      case 'redo':
        if (editable && doc.redo?.(stillValid) === false) flash(tv.flash.undoBreaks);
        break;
      case 'escape':
        if (hasSelection) select([]);
        else return; // the shell's Esc
        break;
    }
    e.preventDefault();
  }
  function onkeyup(e: KeyboardEvent): void {
    if (e.key === ' ') spaceDown = false;
  }

  // ---- the other people here ----------------------------------------------------------------------
  let presence = $state.raw<typeof import('./canvas-presence.ts') | null>(null);
  let people = $state.raw<{ id: number; name: string; color: string; own: boolean }[]>([]);
  $effect(() => {
    if (provider && !presence) import('./canvas-presence.ts').then((m) => (presence = m), () => {});
  });

  // ---- edges ------------------------------------------------------------------------------------
  interface EdgeVM {
    edge: CanvasEdge;
    d: string;
    mid: Point;
    head: string | null;
    tail: string | null;
    color: string | null;
  }
  const edgeVMs = $derived.by((): EdgeVM[] => {
    const out: EdgeVM[] = [];
    for (const e of edges) {
      const a = byId.get(e.fromNode);
      const b = byId.get(e.toNode);
      if (!a || !b) continue;
      const g = edgeGeometry(e, a, b);
      out.push({
        edge: e,
        d: g.d,
        mid: g.mid,
        head: (e.toEnd ?? 'arrow') === 'arrow' ? arrowHead(g.to, g.endAngle, 11) : null,
        tail: e.fromEnd === 'arrow' ? arrowHead(g.from, g.startAngle, 11) : null,
        color: colorCSS(e.color),
      });
    }
    return out;
  });
  const connectPath = $derived.by(() => {
    const g = gesture;
    if (g?.kind !== 'connect') return null;
    const a = byId.get(g.from);
    if (!a) return null;
    const target = hitNode(nodes.filter((n) => n.id !== g.from), g.to);
    const ts = target ? nearestSide(target, g.to) : null;
    const end = target && ts ? sidePoint(target, ts) : g.to;
    const c = curve(sidePoint(a, g.side), g.side, end, ts);
    return { d: c.d, head: arrowHead(end, c.endAngle, 11) };
  });

  const gridSize = $derived(24 * view.zoom);
  // Pan perf: the dot grid is its own leaf layer, moved by a transform
  // (modulo one cell). It used to be the root's background driven by
  // inherited custom properties (--gx/--gy): every pan frame then
  // invalidated the style of every node's DOM (≈ 35 ms per frame with
  // 300 nodes). Nothing inherits from a leaf.
  const gridShift = $derived.by(() => {
    const g = gridSize > 0 ? gridSize : 24;
    const m = (v: number) => ((v % g) + g) % g;
    return `transform: translate3d(${(m(view.x) - g).toFixed(2)}px, ${(m(view.y) - g).toFixed(2)}px, 0); background-size: ${g}px ${g}px`;
  });
  const zoomPct = $derived(Math.round(view.zoom * 100));
  const SIDES: CanvasSide[] = ['top', 'right', 'bottom', 'left'];

  function onTextClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    e.preventDefault();
    e.stopPropagation();
    const wl = a.getAttribute('data-wiki-link');
    if (onlink) onlink(wl != null ? `[[${wl}]]` : (a.getAttribute('href') ?? ''), e);
  }
</script>

<svelte:window onkeyup={onkeyup} onblur={() => (spaceDown = false)} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="cv"
  class:panning={gesture?.kind === 'pan' || spaceDown}
  bind:this={root}
  bind:clientWidth={w}
  bind:clientHeight={h}
  tabindex="0"
  role="application"
  aria-label={title ? fmt(tv.view.label, { title }) : tv.view.labelUntitled}
  aria-roledescription="canvas"
  data-testid="canvas-view"
  {onkeydown}
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  onpointercancel={onpointerup}
  {ondblclick}
  ondragover={onFileDragOver}
  ondrop={onFileDrop}
>
  <div class="cv-grid" aria-hidden="true" style={gridShift}></div>
  <div class="cv-world" class:ease={easing} style="transform: translate({view.x}px, {view.y}px) scale({view.zoom})">
    {#if axis}
      <!-- Linha do tempo: a quiet date axis over date-aligned columns (view only). -->
      <div class="cv-axis" style="left: {axis.x0}px; top: {axis.y}px; width: {axis.x1 - axis.x0}px" aria-hidden="true" data-testid="canvas-axis">
        {#each axis.cols as c (c.date)}
          <span class="cv-tick" class:today={c.date === todayStr} class:past={c.date < todayStr} style="left: {c.x - axis.x0}px">{c.label}</span>
        {/each}
      </div>
    {/if}
    {#each groups as g (g.id)}
      {@const c = colorCSS(g.color)}
      <div
        class="cv-node cv-group"
        class:sel={selected.includes(g.id)}
        data-node-id={g.id}
        style="left: {g.x}px; top: {g.y}px; width: {g.width}px; height: {g.height}px; {c ? `--c: ${c}` : ''}"
      >
        {#if editing?.kind === 'label' && editing.id === g.id}
          <input class="cv-group-label cv-input" bind:value={draftGet, draftSet} use:focusEl onkeydown={onEditKey} onblur={finishEdit} aria-label={tv.node.groupLabel} />
        {:else}
          <div class="cv-group-label">{g.label || tv.node.groupDefault}</div>
        {/if}
        {#if selected.includes(g.id) && editable}<div class="cv-resize" data-resize="1"></div>{/if}
      </div>
    {/each}

    <svg class="cv-edges" aria-hidden="true">
      {#each edgeVMs as ev (ev.edge.id)}
        <g class="cv-edge" class:sel={selectedEdge === ev.edge.id} data-edge-id={ev.edge.id} style={ev.color ? `--c: ${ev.color}` : ''}>
          <path class="cv-edge-hit" d={ev.d} />
          <path class="cv-edge-line" d={ev.d} pathLength="1" />
          {#if ev.head}<polygon class="cv-edge-head" points={ev.head} />{/if}
          {#if ev.tail}<polygon class="cv-edge-head" points={ev.tail} />{/if}
        </g>
      {/each}
      {#if connectPath}
        <g class="cv-edge connecting"><path class="cv-edge-line" d={connectPath.d} /><polygon class="cv-edge-head" points={connectPath.head} /></g>
      {/if}
    </svg>

    {#each edgeVMs as ev (ev.edge.id)}
      {#if ev.edge.label || (editing?.kind === 'edge' && editing.id === ev.edge.id)}
        <div class="cv-edge-label" class:sel={selectedEdge === ev.edge.id} data-edge-id={ev.edge.id} style="left: {ev.mid.x}px; top: {ev.mid.y}px; {ev.color ? `--c: ${ev.color}` : ''}">
          {#if editing?.kind === 'edge' && editing.id === ev.edge.id}
            <input class="cv-input" bind:value={draftGet, draftSet} use:focusEl onkeydown={onEditKey} onblur={finishEdit} aria-label={tv.node.edgeLabel} />
          {:else}{ev.edge.label}{/if}
        </div>
      {/if}
    {/each}

    {#each shownCards as n, ni (n.id)}
      {@const c = colorCSS(n.color)}
      {@const sel = selected.includes(n.id)}
      <div
        class="cv-node cv-{n.type}"
        class:sel
        class:lifted={!!draft[n.id]}
        class:colored={!!c}
        data-node-id={n.id}
        style="left: {n.x}px; top: {n.y}px; width: {n.width}px; height: {n.height}px; {c ? `--c: ${c};` : ''} {opening ? `--i: ${Math.min(ni, 14)}` : ''}"
      >
        {#if n.type === 'file'}
          <!-- Text nodes show their dates inline (lib/date-chips.ts); a
               daily note's file node gets its day as a chip. -->
          {@const dc = dateChip(n)}
          {#if dc}<span class="cv-date tone-{dc.tone || 'none'}" title={dc.title} data-testid="canvas-date-chip"><DateIcon kind={dc.remind ? 'bell' : dc.tone === 'overdue' ? 'overdue' : dc.tone === 'done' ? 'done' : 'calendar'} size={11} />{dc.label}{#if dc.recur}<DateIcon kind="repeat" size={11} />{/if}</span>{/if}
        {/if}
        {#if n.type === 'text'}
          {#if editing?.kind === 'text' && editing.id === n.id}
            <textarea class="cv-text-edit" bind:value={draftGet, draftSet} use:focusEl onkeydown={onEditKey} onblur={finishEdit} ondragover={onEditDragOver} ondrop={onEditDrop} aria-label={tv.node.textLabel} placeholder={tv.node.textPlaceholder}></textarea>
          {:else}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div class="cv-body cv-scrollable lumi-prose compact md-body" onclick={onTextClick} use:clipFade use:transcludeIn={{ host: txHost, self: null, key: `${txHost?.version ?? 0}\u0000${(n as TextNode).text}` }}>{@html textNodeHTML((n as TextNode).text)}</div>
          {/if}
        {:else if n.type === 'file'}
          {@const f = (n as FileNode).file}
          {@const pv = previews[pvKey(n)]}
          <div class="cv-file-head" title={f}>
            <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M4 1.75h5.5L12.25 4.5v9.75H4z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M9.25 1.75V4.75h3" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>
            <span class="cv-file-name">{baseName(f) || tv.node.noFile}{#if subOf(n)}<span class="cv-sub"> › {subOf(n).replace(/^\^/, '^')}</span>{/if}</span>
          </div>
          {#if IMAGE.test(f)}
            <!-- A book image (attachments): book-root path, blob: URL via the files API. -->
            <div class="cv-body cv-image" use:filesIn={f}><img data-lumi-src={'/' + f} alt={baseName(f)} draggable="false" /></div>
          {:else if MEDIA.test(f)}
            <div class="cv-body cv-muted">{fmt(tv.node.file, { path: f })}</div>
          {:else if /\.canvas$/i.test(f)}
            <div class="cv-body cv-muted">{fmt(tv.node.canvasFile, { path: f })}</div>
          {:else if pv?.state === 'ok'}
            <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
            <div class="cv-body cv-scrollable lumi-prose compact md-body cv-embed" onclick={onTextClick} use:filesIn={pv.html} use:clipFade>{@html pv.html}</div>
          {:else if pv?.state === 'loading'}
            <div class="cv-body cv-muted">{tv.node.loading}</div>
          {:else if (n as FileNode).subpath}
            <div class="cv-body cv-muted">{fmt(tv.node.notFound, { target: baseName(f) + (n as FileNode).subpath })}</div>
          {:else}
            <div class="cv-body cv-muted">{tv.node.noteNotFound}</div>
          {/if}
        {:else if n.type === 'link'}
          {@const u = (n as LinkNode).url}
          {@const fh = faviconHost(u)}
          <div class="cv-link" use:filesIn={u}>
            <span class="cv-link-host">{#if fh}{#key fh}<span class="fav-ic" data-fav={fh} aria-hidden="true"></span>{/key}{/if}{hostOf(u)}</span>
            <span class="cv-link-url">{u}</span>
            <button class="ui-btn sm cv-link-open" type="button" onclick={() => openNode(n)} disabled={!safeURL(u)}>{tv.node.openLink}</button>
          </div>
        {/if}
        {#if sel && editable && selected.length === 1}
          {#each SIDES as s (s)}<div class="cv-handle cv-h-{s}" data-handle={s} title={tv.node.connectHandle}></div>{/each}
          <div class="cv-resize" data-resize="1" title={tv.node.resize}></div>
        {/if}
      </div>
    {/each}
    {#if gesture?.kind === 'marquee'}
      {@const r = marqueeRect(gesture)}
      <div class="cv-marquee" style="left: {r.x}px; top: {r.y}px; width: {r.width}px; height: {r.height}px" aria-hidden="true"></div>
    {/if}
    {#if presence && provider && root}
      <presence.Peers {provider} {root} {view} size={{ w, h, top: BAR_H }} nodes={byId} base={baseNodes} {selected} {gesture} {draft} edit={editing && editing.kind !== 'edge' ? editing.id : null} onpeople={(p) => (people = p)} />
    {/if}
  </div>

  {#if miniBar}
    {@const mn = miniBar.n}
    <div class="cv-mini cv-ui" role="toolbar" aria-label={tv.node.actions} style="left: {miniBar.x}px; top: {miniBar.y}px" data-testid="canvas-mini-bar">
      {#if swatchesOpen}
        <button type="button" class="cv-swatch none" onclick={() => setColor(null)} aria-label={tv.view.noColor} title={tv.view.noColorTitle}></button>
        {#each PRESETS as p, i (p)}
          <button type="button" class="cv-swatch" style="--c: var(--canvas-{p})" onclick={() => setColor(p)} aria-label={tv.view.colors[i]} title={fmt(tv.view.colorKeyTitle, { name: tv.view.colors[i], n: p })}></button>
        {/each}
      {:else}
        <button type="button" class="cv-mini-btn" onclick={() => (swatchesOpen = true)} title={tv.view.colorTitle}><span class="cv-dot" style="--c: {colorCSS(mn.color) ?? 'transparent'}"></span>{tv.view.color}</button>
        {#if mn.type === 'text' || mn.type === 'group'}<button type="button" class="cv-mini-btn" onclick={() => startEdit(mn)} title={tv.node.editTitle}>{tv.node.edit}</button>{/if}
        {#if mn.type === 'file' || mn.type === 'link'}<button type="button" class="cv-mini-btn" onclick={() => openNode(mn)} title={tv.node.openTitle}>{tv.node.open}</button>{/if}
        <button type="button" class="cv-mini-btn danger" onclick={() => { commit(removeItems([mn.id])); select([]); flash(tv.flash.nodeDeleted); }} title={tv.node.deleteTitle}>{tv.node.delete}</button>
      {/if}
    </div>
  {/if}

  <header class="cv-bar cv-ui">
    <div class="cv-lead">
      {#if title}<span class="cv-title">{title}</span>{/if}
      <span class="cv-meta">{plural(tv.view.nodes, baseNodes.length)} · {plural(tv.view.edges, baseEdges.length)}</span>
      {#if status}<span class="cv-status" data-testid="canvas-status">{status}</span>{/if}
      {#if pending}<span class="cv-pending">{pending}</span>{/if}
      {#if notice}<span class="cv-notice" role="status">{notice}</span>{/if}
    </div>
    <div class="cv-actions">
      {#if presence}<presence.Discs {people} />{/if}
      {#if onmode}
        <div class="ui-seg" role="group" aria-label={tv.view.mode} data-testid="canvas-mode">
          <button type="button" class:active={reading} aria-pressed={reading} onclick={() => onmode?.('read')} title={tv.view.readingTitle}>{tv.view.reading}</button>
          <button type="button" class:active={!reading} aria-pressed={!reading} onclick={() => onmode?.('edit')} title={tv.view.editTitle}>{tv.view.edit}</button>
          {#if onsource}<button type="button" aria-pressed="false" onclick={() => onsource?.()} title={tv.view.sourceTitle}>{tv.view.source}</button>{/if}
        </div>
      {:else if onsource}
        <div class="ui-seg" role="group" aria-label={tv.view.view}>
          <button type="button" class="active" aria-pressed="true">{tv.view.canvas}</button>
          <button type="button" aria-pressed="false" onclick={() => onsource?.()} title={tv.view.sourceTitleKey}>{tv.view.source}</button>
        </div>
      {/if}
      {#if paneControls}<span class="pane-controls">{@render paneControls()}</span>{/if}
    </div>
  </header>

  {#if invalid}
    <div class="cv-banner recover cv-ui" role="alert" data-testid="canvas-invalid">
      <p class="cv-banner-msg"><strong>{tv.invalid.title}</strong> {fmt(tv.invalid.showing, { error: invalid })}</p>
      {#if twoDocs}<p class="cv-banner-msg">{tv.invalid.twoDocs}</p>{/if}
      <div class="cv-banner-actions">
        {#if onsource}<button class="ui-btn sm" type="button" onclick={openSourceAtError} data-testid="canvas-open-source">{invalidAt ? fmt(tv.invalid.openSourceLine, { line: invalidAt.line }) : tv.invalid.openSource}</button>{/if}
        {#if twoDocs && doc.editable}<button class="ui-btn sm" type="button" onclick={keepNewer} data-testid="canvas-keep-newer">{tv.invalid.keepNewer}</button>{/if}
        {#if lastGoodText != null && doc.editable}<button class="ui-btn sm" type="button" onclick={restoreLastValid} data-testid="canvas-restore">{tv.invalid.restore}</button>{/if}
      </div>
    </div>
  {:else if parsed.ok && parsed.issues.length}
    <div class="cv-banner warn cv-ui" title={parsed.issues.join('\n')}>{plural(tv.invalid.issues, parsed.issues.length)}</div>
  {/if}

  {#if emptyState}
    <div class="cv-empty cv-ui" data-testid="canvas-empty" data-state={emptyState}>
      <p class="cv-empty-title">{tv.empty.title}</p>
      {#if emptyState === 'reading'}
        <p class="cv-empty-hint">{tv.empty.readingBefore} <kbd>e</kbd> {tv.empty.readingAfter}</p>
        <button class="ui-btn sm" type="button" onclick={() => onmode?.('edit')} title={tv.empty.editTitle} data-testid="canvas-empty-edit">{tv.empty.edit}</button>
      {:else if emptyState === 'edit'}
        <p class="cv-empty-hint"><kbd>a</kbd> {tv.empty.editCard} <kbd>f</kbd> {tv.empty.editNote}</p>
      {/if}
    </div>
  {/if}

  <div class="cv-tools cv-ui" role="toolbar" aria-label={tv.view.tools}>
    {#if hasSelection && editable && !miniBar}
      <div class="cv-palette" role="group" aria-label={tv.view.color}>
        <button type="button" class="cv-swatch none" onclick={() => setColor(null)} aria-label={tv.view.noColor} title={tv.view.noColorTitle}></button>
        {#each PRESETS as p, i (p)}
          <button type="button" class="cv-swatch" style="--c: var(--canvas-{p})" onclick={() => setColor(p)} aria-label={tv.view.colors[i]} title={fmt(tv.view.colorKeyTitle, { name: tv.view.colors[i], n: p })}></button>
        {/each}
      </div>
      <span class="cv-sep" aria-hidden="true"></span>
    {/if}
    {#if !reading}
      <button class="ui-btn ghost sm" type="button" onclick={() => addTextAt(centerWorld())} disabled={!editable} title={tv.view.textTitle}>{tv.view.text}</button>
      <button class="ui-btn ghost sm" type="button" onclick={() => openPicker(centerWorld())} disabled={!editable} title={tv.view.noteTitle}>{tv.view.note}</button>
      <button class="ui-btn ghost sm" type="button" onclick={() => { picker = null; linkPrompt = { url: '', at: centerWorld() }; }} disabled={!editable} title={tv.view.linkTitle}>{tv.view.link}</button>
      <button class="ui-btn ghost sm" type="button" onclick={() => addGroupAt(centerWorld())} disabled={!editable} title={tv.view.groupTitle}>{tv.view.group}</button>
      <button class="ui-btn ghost sm" type="button" onclick={() => openPicker(centerWorld(), true)} disabled={!editable} title={tv.view.imageTitle}>{tv.view.image}</button>
    {/if}
    <span class="cv-sep" aria-hidden="true"></span>
    <button class="ui-btn ghost sm icon" type="button" onclick={() => setView(zoomAt(view, w / 2, h / 2, 1 / 1.2), true)} aria-label={tv.view.zoomOut} title={tv.view.zoomOutTitle}>−</button>
    <span class="cv-zoom" aria-live="polite">{zoomPct}%</span>
    <button class="ui-btn ghost sm icon" type="button" onclick={() => setView(zoomAt(view, w / 2, h / 2, 1.2), true)} aria-label={tv.view.zoomIn} title={tv.view.zoomInTitle}>+</button>
    <button class="ui-btn ghost sm" type="button" onclick={() => fitAll()} title={tv.view.fitTitle}>{tv.view.fit}</button>
    {#if !reading}
      <span class="cv-sep" aria-hidden="true"></span>
      <button class="ui-btn ghost sm" type="button" onclick={arrangeByDate} disabled={!editable} title={tv.view.arrangeTitle} data-testid="canvas-arrange">{tv.view.arrange}</button>
    {/if}
  </div>

  {#if linkPrompt}
    <div class="cv-picker cv-ui" role="dialog" aria-label={tv.picker.addLink}>
      <input class="cv-input" bind:value={linkPrompt.url} use:focusEl onkeydown={onLinkKey} placeholder="https://…" aria-label={tv.picker.linkAddress} />
      <small class="cv-muted">{tv.picker.linkHint}</small>
    </div>
  {/if}

  {#if picker}
    <div class="cv-picker cv-ui" role="dialog" aria-label={picker.images ? tv.picker.addImage : tv.picker.addNote}>
      <input class="cv-input" bind:value={picker.query} use:focusEl onkeydown={onPickerKey} placeholder={picker.images ? tv.picker.searchImagePlaceholder : tv.picker.searchNotePlaceholder} aria-label={picker.images ? tv.picker.searchImage : tv.picker.searchNote} />
      <ul role="listbox">
        {#each pickList as n, i (n.path)}
          <li role="option" aria-selected={i === picker.cursor}>
            <button type="button" class:active={i === picker.cursor} onclick={() => pickNote(n)}>
              <span>{n.title || baseName(n.path)}</span><small>{n.path}</small>
            </button>
          </li>
        {:else}
          <li class="cv-muted">{picker.images ? tv.picker.noImages : tv.picker.noNotes}</li>
        {/each}
      </ul>
    </div>
  {/if}
</div>

<style>
  .cv {
    --canvas-1: var(--color-error);
    --canvas-2: color-mix(in oklch, var(--color-error) 50%, var(--color-warning));
    --canvas-3: var(--color-warning);
    --canvas-4: color-mix(in oklch, var(--color-info) 50%, var(--color-warning));
    --canvas-5: var(--color-info);
    --canvas-6: var(--color-secondary);
    --cv-node: color-mix(in srgb, var(--color-text) 2.5%, var(--color-background));
    --cv-line: color-mix(in srgb, var(--color-text) 38%, var(--color-background));
    position: relative;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    outline: none;
    background-color: var(--color-background);
    color: var(--color-text);
    touch-action: none;
    user-select: none;
    cursor: default;
  }
  .cv.panning { cursor: grabbing; }
  .cv-grid {
    position: absolute;
    left: 0;
    top: 0;
    /* One cell of slack on every side: the layer shifts by < 1 cell. */
    width: calc(100% + 96px * 4);
    height: calc(100% + 96px * 4);
    background-image: radial-gradient(circle, color-mix(in srgb, var(--color-text) 14%, transparent) 1px, transparent 1.2px);
    pointer-events: none;
    will-change: transform;
  }
  .cv-world { position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; }
  /* Being moved or resized: over the others, here only (the order in the file stays). */
  .cv-node.lifted { z-index: 2; }
  .cv-world.ease { transition: transform var(--spring-gentle-ms) var(--spring-gentle); }

  .cv-node {
    position: absolute;
    box-sizing: border-box;
    border-radius: var(--radius-lg);
    background: var(--cv-node);
    border: 1.5px solid color-mix(in oklch, var(--c, var(--color-border)) 70%, transparent);
    box-shadow: var(--elev-2), var(--edge-light);
    display: flex;
    flex-direction: column;
    overflow: visible;
    cursor: grab;
    /* Spawn: a node pops into being (also the canvas's opening reveal). */
    animation: node-in var(--spring-bouncy-ms) var(--spring-bouncy) backwards;
    transition: box-shadow var(--dur-fade) var(--ease), border-color var(--dur-fade) var(--ease);
  }
  .cv-node:hover { box-shadow: var(--elev-3), var(--edge-light); }
  /* Motion v2: on open the nodes pop in one after another (28 ms
     apart, ≤ 14 steps); a node created later pops at once. */
  .cv-node { animation-delay: calc(var(--i, 0) * 28ms); }
  @keyframes node-in { from { opacity: 0; scale: 0.6; translate: 0 14px; } 30% { opacity: 1; } }
  .cv-node.colored { background: color-mix(in srgb, var(--c) 9%, var(--cv-node)); }
  .cv-node.sel { border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring), 0 6px 18px color-mix(in srgb, #000 16%, transparent); }
  .cv-group {
    background: color-mix(in srgb, var(--c, var(--color-text)) 5%, transparent);
    border-style: solid;
    border-color: color-mix(in srgb, var(--c, var(--color-border)) 70%, transparent);
    box-shadow: none;
  }
  .cv-group-label {
    position: absolute;
    bottom: 100%;
    left: 0;
    margin-bottom: 6px;
    font-size: 18px;
    font-weight: 600;
    color: color-mix(in srgb, var(--c, var(--color-text)) 85%, var(--color-text));
    white-space: nowrap;
    cursor: text;
  }
  /* Content never paints outside its node (#11, #19): it scrolls inside
     the box, with a soft fade while more sits below. */
  .cv-body { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 12px 16px; cursor: inherit; scrollbar-width: thin; }
  .cv-body:global([data-clip]) { -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 32px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 32px), transparent); }
  .cv-node:not(.sel):not(:hover) .cv-body { scrollbar-width: none; }
  .cv-node:not(.sel):not(:hover) .cv-body::-webkit-scrollbar { display: none; }
  .cv-marquee { position: absolute; border: 1px solid var(--color-primary); background: color-mix(in srgb, var(--color-primary) 10%, transparent); border-radius: 2px; pointer-events: none; }
  .cv-mini {
    position: absolute;
    transform: translate(-50%, -100%);
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius);
    background: var(--color-overlay-bg);
    border: 1px solid var(--color-border);
    box-shadow: var(--shadow-pop);
    z-index: 4;
    white-space: nowrap;
  }
  .cv-mini-btn { display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 8px; border: none; border-radius: var(--radius-sm); background: transparent; color: var(--color-text); font: inherit; font-size: var(--text-xs); cursor: pointer; }
  .cv-mini-btn:hover { background: var(--tint-active); }
  .cv-mini-btn.danger { color: var(--color-error); }
  .cv-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--c); border: 1.5px solid color-mix(in srgb, var(--color-text) 30%, transparent); }
  /* Card-size prose: the shared `.lumi-prose.compact` system (app.css). */
  .cv-body.lumi-prose { max-width: none; user-select: text; }
  .cv-body :global(.md-b > :first-child) { margin-top: 0; }
  .cv-body :global(.md-b:last-child > :last-child) { margin-bottom: 0; }
  .cv-muted { color: var(--color-text-dim); font-size: var(--text-sm); }
  .cv-image { display: flex; align-items: center; justify-content: center; padding: 6px; overflow: hidden; }
  .cv-image :global(img) { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: var(--radius); }
  .cv-embed { --prose-size: 13px; }
  .cv-text-edit {
    flex: 1;
    width: 100%;
    resize: none;
    border: none;
    outline: none;
    border-radius: inherit;
    padding: 12px 16px;
    font: inherit;
    font-family: var(--font-mono);
    font-size: 13.5px;
    line-height: 1.5;
    background: var(--color-background);
    color: var(--color-text);
    box-sizing: border-box;
    user-select: text;
  }
  .cv-file-head { flex: none; display: flex; align-items: center; gap: 6px; padding: 8px 12px; font-size: var(--text-sm); font-weight: 600; color: var(--color-text); min-width: 0; border-bottom: 1px solid var(--hairline); }
  .cv-file-head svg { flex: none; }
  .cv-file-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cv-sub { color: var(--color-text-dim); font-weight: 400; }
  .cv-link { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; min-width: 0; height: 100%; box-sizing: border-box; }
  .cv-link-host { font-weight: 600; font-size: var(--text-md); display: flex; align-items: center; min-width: 0; }
  .cv-link-url { color: var(--md-link, var(--color-primary)); font-size: var(--text-xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cv-link-open { align-self: flex-start; margin-top: auto; }

  .cv-handle {
    position: absolute;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--color-background);
    border: 2px solid var(--color-primary);
    cursor: crosshair;
    z-index: 2;
  }
  .cv-h-top { top: -7px; left: calc(50% - 6px); }
  .cv-h-bottom { bottom: -7px; left: calc(50% - 6px); }
  .cv-h-left { left: -7px; top: calc(50% - 6px); }
  .cv-h-right { right: -7px; top: calc(50% - 6px); }
  .cv-resize {
    position: absolute;
    right: -5px;
    bottom: -5px;
    width: 12px;
    height: 12px;
    border-radius: 3px;
    background: var(--color-primary);
    cursor: nwse-resize;
    z-index: 2;
  }

  .cv-edges { position: absolute; left: 0; top: 0; width: 1px; height: 1px; overflow: visible; pointer-events: none; }
  .cv-edge { color: var(--c, var(--cv-line)); }
  .cv-edge-hit { fill: none; stroke: transparent; stroke-width: 14; pointer-events: stroke; cursor: pointer; }
  .cv-edge-line { fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; }
  /* Edges draw themselves from their source (new edges, and the reveal
     when the canvas opens); arrow heads fade in as the line arrives. */
  /* Fill BACKWARDS, never both: a finished animation with a forwards
     fill stays in effect, and 400 arrow heads holding a transform
     animation made every pan frame redraw the edge layer (≈ 130 ms per
     frame with 300 nodes / 400 edges, scripts/perf/canvas-pan-perf.mjs).
     Each end pose is the element's own style, so nothing changes at
     the end. */
  .cv-edge:not(.connecting) .cv-edge-line { stroke-dasharray: 1; animation: edge-draw 620ms var(--spring-soft) 260ms backwards; }
  .cv-edge:not(.connecting) .cv-edge-head { animation: pop-in var(--spring-bouncy-ms) var(--spring-bouncy) 760ms backwards; transform-box: fill-box; transform-origin: center; }
  @keyframes edge-draw { from { stroke-dashoffset: 1; } }
  .cv-edge.connecting .cv-edge-line { animation: edge-march 0.6s linear infinite; }
  @keyframes edge-march { to { stroke-dashoffset: -11; } }
  .cv-edge-head { fill: currentColor; }
  .cv-edge.sel { color: var(--color-primary); }
  .cv-edge.sel .cv-edge-line { stroke-width: 3; }
  .cv-edge.connecting { color: var(--color-primary); }
  .cv-edge.connecting .cv-edge-line { stroke-dasharray: 6 5; }
  .cv-edge-label {
    position: absolute;
    transform: translate(-50%, -50%);
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-background);
    border: 1px solid color-mix(in srgb, var(--c, var(--color-border)) 60%, transparent);
    font-size: 13px;
    white-space: nowrap;
    cursor: pointer;
  }
  .cv-edge-label.sel { border-color: var(--color-primary); }

  .cv-input {
    font: inherit;
    font-size: 13px;
    padding: 2px 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-primary);
    background: var(--color-background);
    color: var(--color-text);
    outline: none;
    user-select: text;
  }

  /* Pane controls (zoom, close, badges) when this bar is a split pane's header. */
  .pane-controls { display: inline-flex; align-items: center; gap: 2px; margin-left: 4px; padding-left: 6px; border-left: 1px solid var(--hairline); }
  .cv-bar {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 8px 0 14px;
    background: color-mix(in srgb, var(--color-background) 86%, transparent);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--hairline);
    box-sizing: border-box;
    z-index: 5;
  }
  .cv-lead { display: flex; align-items: baseline; gap: 10px; min-width: 0; overflow: hidden; }
  .cv-title { font-weight: 600; font-size: var(--text-md); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cv-meta, .cv-status { color: var(--color-text-dim); font-size: var(--text-xs); white-space: nowrap; }
  .cv-status { padding: 1px 6px; border-radius: 999px; background: var(--tint-hover); }
  .cv-pending { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--color-primary); }
  .cv-notice { font-size: var(--text-xs); color: var(--color-warning); }
  .cv-banner {
    position: absolute;
    top: 52px;
    left: 50%;
    transform: translateX(-50%);
    max-width: calc(100% - 32px);
    padding: 6px 12px;
    border-radius: var(--radius);
    font-size: var(--text-xs);
    background: color-mix(in srgb, var(--color-error) 16%, var(--color-background));
    border: 1px solid color-mix(in srgb, var(--color-error) 45%, transparent);
    z-index: 5;
  }
  .cv-banner.recover { display: grid; gap: 6px; width: min(560px, calc(100% - 32px)); padding: 10px 12px; }
  .cv-banner-msg { margin: 0; line-height: 1.45; }
  .cv-banner-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .cv-banner.warn { background: color-mix(in srgb, var(--color-warning) 14%, var(--color-background)); border-color: color-mix(in srgb, var(--color-warning) 40%, transparent); }
  /* Calm and centred; only the Editar button takes the pointer, so a
     double-click anywhere else still reaches the canvas. */
  .cv-empty { position: absolute; inset: 36px 0 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; color: var(--color-text-dim); font-size: var(--text-sm); text-align: center; padding: 24px; pointer-events: none; }
  .cv-empty p { margin: 0; }
  .cv-empty-title { font-size: var(--text-lg, 1.125rem); font-weight: 600; color: color-mix(in srgb, var(--color-text) 78%, transparent); }
  .cv-empty kbd { font-family: var(--font-mono, ui-monospace, monospace); font-weight: 600; color: var(--color-text); }
  .cv-empty .ui-btn { pointer-events: auto; margin-top: 4px; }
  .cv-axis { position: absolute; height: 22px; border-bottom: 1px solid var(--hairline); pointer-events: none; }
  .cv-tick { position: absolute; bottom: 0; padding: 0 0 5px 7px; border-left: 1px solid var(--hairline); font-size: 11px; line-height: 1; font-variant-numeric: tabular-nums; color: var(--ink-3); white-space: nowrap; }
  .cv-tick.past { opacity: 0.75; }
  .cv-tick.today { color: var(--color-accent); border-left-color: var(--color-accent); font-weight: 600; }
  .cv-date {
    position: absolute;
    top: -9px;
    right: 8px;
    z-index: 2;
    height: 18px;
    padding: 0 7px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    border-radius: 999px;
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    color: var(--ink-2);
    background: var(--surface-raised, var(--surface-1));
    border: 1px solid var(--hairline);
    box-shadow: var(--elev-1);
    pointer-events: none;
    white-space: nowrap;
  }
  .cv-date.tone-overdue { color: var(--color-error); border-color: color-mix(in srgb, var(--color-error) 45%, transparent); font-weight: 600; }
  .cv-date.tone-done { opacity: 0.6; text-decoration: line-through; }
  .cv-tools {
    position: absolute;
    right: 16px;
    bottom: 16px;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--color-background) 92%, transparent);
    border: 1px solid var(--hairline);
    box-shadow: var(--shadow-pop);
    backdrop-filter: blur(8px);
    z-index: 5;
    max-width: calc(100% - 32px);
    flex-wrap: wrap;
  }
  .cv-zoom { min-width: 42px; text-align: center; font-size: var(--text-xs); color: var(--color-text-dim); font-variant-numeric: tabular-nums; }
  .cv-sep { width: 1px; height: 16px; background: var(--hairline); margin: 0 4px; }
  .cv-palette { display: flex; gap: 4px; padding: 0 4px; }
  .cv-swatch {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1.5px solid color-mix(in srgb, var(--color-text) 25%, transparent);
    background: var(--c);
    cursor: pointer;
    padding: 0;
  }
  .cv-swatch.none { background: linear-gradient(135deg, transparent 45%, var(--color-error) 45%, var(--color-error) 55%, transparent 55%); }
  .cv-swatch:hover { transform: scale(1.12); }
  .cv-picker {
    position: absolute;
    left: 50%;
    top: 64px;
    transform: translateX(-50%);
    width: min(440px, calc(100% - 32px));
    max-height: 60%;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border-radius: var(--radius-lg);
    background: var(--color-overlay-bg);
    border: 1px solid var(--color-border);
    box-shadow: var(--shadow-pop);
    z-index: 6;
  }
  .cv-picker .cv-input { height: 30px; font-size: var(--text-sm); }
  .cv-picker ul { list-style: none; margin: 0; padding: 0; overflow: auto; }
  .cv-picker button {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 1px;
    padding: 6px 8px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    text-align: left;
    cursor: pointer;
  }
  .cv-picker button small { color: var(--color-text-dim); font-size: 11px; }
  .cv-picker button.active, .cv-picker button:hover { background: var(--tint-active); }
  @media (prefers-reduced-motion: reduce) { .cv-world.ease { transition: none; } }
</style>
