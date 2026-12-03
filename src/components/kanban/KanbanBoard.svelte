<script lang="ts">
  // Kanban board view (SPEC-PARTE2 §5) over a LiveText.
  //
  // The board is DERIVED from the text on every change (local or
  // remote); nothing is cached in a separate model. Every operation
  // re-parses the CURRENT text, finds its target by card key / sticky
  // anchor, and applies the planner's minimal ranged edits in one
  // transaction (kanban-edits.ts). Focus follows the focused card's key,
  // so a remote edit elsewhere never moves the cursor.
  //
  // Cards show their metadata tokens as chips (card-view.ts, parsed by
  // the ops planners' scanner); a click or Enter opens the card detail
  // panel (KanbanCardDetail.svelte, a lazy chunk) whose every field
  // change is one card op.
  import { overlayHoldsFocus } from '../../lib/view-focus.ts';
  import { getTranscludeHost } from '../../lib/transclusion/host.svelte.ts';
  import { transcludeIn } from '../../lib/transclusion/action.ts';
  import { flip } from 'svelte/animate';
  import { tick, type Component, type Snippet } from 'svelte';
  import type { LiveText } from '../../lib/live-text.ts';
  import { parseKanban, showCheckboxes, type KanbanBoard, type KanbanCard, type KanbanLane } from '../../lib/kanban/kanban.ts';
  import { planKanban, type KanbanOp } from '../../lib/kanban/kanban-edits.ts';
  import { KanbanKeys, clampCursor, type KanbanCursor } from '../../lib/kanban/kanban-keys.ts';
  import { cardView, dayDiff, todayISO, type CardView, type Chip, type MetaArgs } from '../../lib/kanban/card-view.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { motionAllowed, animate, SPRING, springEase } from '../../lib/motion.ts';
  import { modeKey, type StructuredMode } from '../../lib/structured-mode.svelte.ts';

  interface Props {
    doc: LiveText;
    title?: string;
    /** Switch to the markdown source (Board ↔ Source toggle). */
    onsource?: () => void;
    /** Links inside cards (internal notes / external URLs). */
    onlink?: (href: string, e: MouseEvent) => void;
    /** Shown in the toolbar (e.g. "connecting…", "read-only"). */
    status?: string | null;
    autofocus?: boolean;
    /** Reading | Edit (SPEC-PARTE2 §5a). Reading never writes. */
    mode?: StructuredMode;
    /** Mode switch (Reading | Edit | Source control, i/e, Esc/q, ⌘E). */
    onmode?: (m: StructuredMode) => void;
    /** Pane controls at the end of the bar (split panes: one header row). */
    paneControls?: Snippet;
    /** WIP limits by lane title (frontmatter `lumi-wip`, SPEC-OPS §7.4). */
    wip?: Record<string, number>;
    /** `lane.setWip` (frontmatter: the executor writes it). Absent → no WIP menu item. */
    onwip?: (lane: string, limit: number | null) => Promise<string | null> | string | null | void;
    /** `card.promote` (multi-note: the executor runs it). Absent → hidden. */
    onpromote?: (card: { lane: number; index: number; text: string }) => Promise<string | null> | string | null | void;
    /** Today (YYYY-MM-DD) for due chips; tests pin it. */
    today?: string;
  }
  let { doc, title = '', onsource, onlink, status = null, autofocus = true, mode = 'edit', onmode, paneControls, wip = {}, onwip, onpromote, today = todayISO() }: Props = $props();

  // ---- text → board ---------------------------------------------------------
  let text = $state('');
  $effect(() => {
    const d = doc;
    text = d.read();
    return d.subscribe(() => {
      text = d.read();
    });
  });
  const board = $derived(parseKanban(text));
  /** The card checkbox is hidden unless the board's own settings turn it
   *  on (`"show-checkboxes": true`, owner 2026-12-03): done is the
   *  `**Complete**` lane. `x`/`gt` and the detail panel still toggle. */
  const showChecks = $derived(showCheckboxes(board));

  interface CardVM {
    key: string;
    card: KanbanCard;
    view: CardView;
    html: string;
  }
  interface LaneVM {
    key: string;
    lane: KanbanLane;
    cards: CardVM[];
    total: number;
  }

  /** Stable keys: source text + occurrence (moves keep their key). */
  function keysOf(b: KanbanBoard): { lanes: string[]; cards: string[][] } {
    const seen = new Map<string, number>();
    const k = (s: string) => {
      const n = (seen.get(s) ?? 0) + 1;
      seen.set(s, n);
      return `${n}\u0001${s}`;
    };
    return {
      lanes: b.lanes.map((l) => k('L\u0002' + b.text.slice(l.start, l.headingEnd))),
      cards: b.lanes.map((l) => l.cards.map((c) => k('C\u0002' + c.raw.replace(/\r?\n$/, '')))),
    };
  }

  let filter = $state('');
  let filterOpen = $state(false);
  const needle = $derived(filter.trim().toLowerCase());
  /** Toolbar "Vencendo" (due today … +7 days) / "Atrasados" (past due). */
  let dueFilter = $state<'all' | 'soon' | 'overdue'>('all');
  /** The board's cards on a calendar (lazy CalendarView). */
  let calendarOn = $state(false);
  function dueMatch(v: CardView, checked: boolean): boolean {
    if (dueFilter === 'all') return true;
    const d = v.meta.due;
    if (!d || checked) return false;
    const n = dayDiff(today, d);
    return dueFilter === 'overdue' ? n < 0 : n >= 0 && n <= 7;
  }

  /** The markdown a card shows: its text without the metadata tokens. */
  const shown = (v: CardView) => (v.rest ? `${v.title}\n${v.rest}` : v.title);

  // Card HTML memo (two generations): each pass looks up the previous
  // pass's map, so a board edit or a filter keystroke renders only the
  // cards whose text changed, and the memo never outgrows the board.
  let cardHTML = new Map<string, string>();
  const lanesVM = $derived.by((): LaneVM[] => {
    const keys = keysOf(board);
    const prev = cardHTML;
    const next = new Map<string, string>();
    const html = (md: string): string => {
      let h = next.get(md) ?? prev.get(md);
      if (h === undefined) h = renderMarkdown(md);
      next.set(md, h);
      return h;
    };
    const vm = board.lanes.map((lane, li) => ({
      key: keys.lanes[li],
      lane,
      total: lane.cards.length,
      cards: lane.cards.flatMap((card, ci) => {
        if (needle && !card.text.toLowerCase().includes(needle)) return [];
        const view = cardView(card.text, card.checked, today);
        if (!dueMatch(view, card.checked)) return [];
        return [{ key: keys.cards[li][ci], card, view, html: html(shown(view)) }];
      }),
    }));
    cardHTML = next;
    return vm;
  });
  const shape = $derived(lanesVM.map((l) => l.cards.length));

  // ---- cursor ---------------------------------------------------------------
  let cursor = $state<KanbanCursor>({ lane: 0, card: 0 });
  let focusKey = $state<string | null>(null);
  const cur = $derived.by((): KanbanCursor => {
    if (focusKey) {
      for (let li = 0; li < lanesVM.length; li++) {
        const ci = lanesVM[li].cards.findIndex((c) => c.key === focusKey);
        if (ci >= 0) return { lane: li, card: ci };
      }
    }
    return clampCursor(cursor, shape);
  });
  function setCursor(c: KanbanCursor): void {
    const cl = clampCursor(c, shape);
    cursor = cl;
    focusKey = cl.card >= 0 ? (lanesVM[cl.lane]?.cards[cl.card]?.key ?? null) : null;
  }

  let root = $state<HTMLElement | null>(null);
  $effect(() => {
    const c = cur;
    if (drag) return;
    void tick().then(() => {
      const el = root?.querySelector<HTMLElement>(`[data-lane-index="${c.lane}"] [data-card-index="${c.card}"]`)
        ?? root?.querySelector<HTMLElement>(`[data-lane-index="${c.lane}"]`);
      el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
  });
  $effect(() => {
    if (autofocus && root && !overlayHoldsFocus()) root.focus({ preventScroll: true });
  });

  // ---- operations -----------------------------------------------------------
  const reading = $derived(mode === 'read');
  const editable = $derived(doc.editable && !reading);
  /** Card moves and checkbox toggles are explicit, undoable gestures:
   *  allowed in Reading too (owner 2026-12-02; SPEC-PARTE2 §5). Text
   *  edits, adds and deletes stay in Edit. */
  const movable = $derived(doc.editable);
  const lockedMsg = $derived(reading ? 'Leitura — aperte e para editar' : 'Somente leitura');
  let notice = $state<string | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  function flash(msg: string): void {
    notice = msg;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), 2200);
  }

  /** Plan against the CURRENT text and apply in one transaction. */
  function exec(build: (b: KanbanBoard) => KanbanOp | null, gesture = false): KanbanBoard | null {
    if (!(gesture ? movable : editable)) {
      flash(lockedMsg);
      return null;
    }
    const b = parseKanban(doc.read());
    const op = build(b);
    if (!op) return null;
    const edits = planKanban(b, op);
    if (edits.length) doc.apply(edits);
    return b;
  }

  function findByKey(b: KanbanBoard, key: string): KanbanCard | null {
    const keys = keysOf(b);
    for (let li = 0; li < b.lanes.length; li++) {
      const ci = keys.cards[li].indexOf(key);
      if (ci >= 0) return b.lanes[li].cards[ci];
    }
    return null;
  }
  function keyAt(lane: number, index: number): string | null {
    const b = parseKanban(doc.read());
    const keys = keysOf(b);
    return keys.cards[lane]?.[index] ?? null;
  }
  function focusAfter(lane: number, index: number): void {
    const k = keyAt(lane, index);
    cursor = { lane, card: index };
    focusKey = k;
  }

  const filtering = $derived(needle !== '' || dueFilter !== 'all');
  function needsNoFilter(): boolean {
    if (filtering) flash('Limpe o filtro (Esc) para reordenar ou adicionar');
    return !filtering;
  }

  function moveCurrent(toLane: number, toIndex: number): void {
    const vm = lanesVM[cur.lane]?.cards[cur.card];
    if (!vm || !needsNoFilter()) return;
    const key = vm.key;
    exec((b) => {
      const c = findByKey(b, key);
      return c ? { type: 'moveCard', lane: c.lane, card: c.index, toLane, toIndex } : null;
    }, true);
    focusKey = key;
    cursor = { lane: toLane, card: toIndex };
  }

  function toggle(vm: CardVM): void {
    exec((b) => {
      const c = findByKey(b, vm.key);
      return c ? { type: 'toggleCard', lane: c.lane, card: c.index } : null;
    }, true);
    // The raw (and so the key) changed: refocus by position.
    focusAfter(vm.card.lane, vm.card.index);
  }

  function remove(key: string): void {
    const pos = { ...cur };
    exec((b) => {
      const c = findByKey(b, key);
      return c ? { type: 'deleteCard', lane: c.lane, card: c.index } : null;
    });
    focusKey = null;
    cursor = pos;
  }

  // ---- "Calendário": the board's cards on a calendar (lazy) ----------------------
  let Cal = $state<Component<any> | null>(null);
  let calMod = $state.raw<typeof import('../../lib/kanban/board-calendar.ts') | null>(null);
  // svelte-ignore state_referenced_locally
  let calAnchor = $state(today);
  let calMode = $state<'month' | 'week'>('month');
  function toggleCalendar(): void {
    calendarOn = !calendarOn;
    if (calendarOn && !Cal)
      void Promise.all([import('../dates/CalendarView.svelte'), import('../../lib/kanban/board-calendar.ts')]).then(([c, m]) => {
        calMod = m;
        Cal = c.default as Component<any>;
      });
  }
  const calItems = $derived(Cal && calMod && calendarOn ? calMod.boardItems(text, title) : []);
  /** Drag on the calendar = date.set on the card (a move gesture). */
  function calMove(it: { addr?: Record<string, unknown>; time?: string }, date: string, time?: string): void {
    if (!movable) return flash(lockedMsg);
    const edits = calMod?.planReschedule(doc.read(), it.addr ?? {}, date, time) ?? [];
    if (edits.length) doc.apply(edits);
  }
  function calOpen(it: { line?: number }): void {
    calendarOn = false;
    const b = board;
    for (const l of b.lanes) {
      const c = l.cards.find((x) => b.text.slice(0, x.start).split('\n').length === it.line);
      if (c) {
        void tick().then(() => setCursor({ lane: l.index, card: lanesVM[l.index].cards.findIndex((v) => v.card.start === c.start) }));
        return;
      }
    }
  }

  // ---- card detail panel (lazy) -----------------------------------------------
  let Detail = $state<Component<any> | null>(null);
  let detail = $state<{ anchor: () => number | null; key: string; focus: 'title' | 'due'; seq: number } | null>(null);
  let detailSeq = 0;
  function openDetail(vm: CardVM, focus: 'title' | 'due' = 'title'): void {
    focusKey = vm.key;
    detail = { anchor: doc.anchor(vm.card.start), key: vm.key, focus, seq: ++detailSeq };
    if (!Detail) void import('./KanbanCardDetail.svelte').then((m) => (Detail = m.default as Component<any>));
  }
  // Prefetch the panel in Edit, so Enter on a card opens it at once.
  $effect(() => {
    if (reading || Detail) return;
    const t = setTimeout(() => void import('./KanbanCardDetail.svelte').then((m) => (Detail ??= m.default as Component<any>)), 400);
    return () => clearTimeout(t);
  });
  function closeDetail(): void {
    detail = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }
  /** The card the panel shows: followed by its sticky start anchor. */
  const detailCard = $derived.by((): { card: KanbanCard; lane: KanbanLane; view: CardView } | null => {
    const d = detail;
    if (!d) return null;
    const b = board;
    const at = d.anchor();
    for (const l of b.lanes) {
      for (const c of l.cards) if (c.start === at) return { card: c, lane: l, view: cardView(c.text, c.checked, today) };
    }
    const c = findByKey(b, d.key);
    return c ? { card: c, lane: b.lanes[c.lane], view: cardView(c.text, c.checked, today) } : null;
  });
  $effect(() => {
    // Deleted (here or remotely): the panel closes.
    if (detail && !detailCard) detail = null;
  });
  function detailOp(build: (c: KanbanCard) => KanbanOp): void {
    const d = detail;
    if (!d) return;
    const at = d.anchor();
    exec((b) => {
      const c = b.lanes.flatMap((l) => l.cards).find((x) => x.start === at) ?? findByKey(b, d.key);
      return c ? build(c) : null;
    });
  }
  const detailHandlers = {
    onedit: (t: string) => detailOp((c) => ({ type: 'editCard', lane: c.lane, card: c.index, text: t })),
    onmeta: (m: MetaArgs) => {
      const { dates, ...rest } = m;
      if (rest.set || rest.tags || rest.assignees) detailOp((c) => ({ type: 'setMeta', lane: c.lane, card: c.index, ...rest }));
      for (const [field, value] of Object.entries(dates ?? {})) detailOp((c) => ({ type: 'setDate', lane: c.lane, card: c.index, field, value: value ?? null }));
    },
    ontoggle: () => detailOp((c) => ({ type: 'toggleCard', lane: c.lane, card: c.index })),
    onarchive: () => {
      detailOp((c) => ({ type: 'archiveCard', lane: c.lane, card: c.index }));
      flash('Cartão arquivado (u desfaz)');
      closeDetail();
    },
    ondelete: () => {
      detailOp((c) => ({ type: 'deleteCard', lane: c.lane, card: c.index }));
      flash('Cartão excluído (u desfaz)');
      closeDetail();
    },
  };
  async function promote(): Promise<void> {
    const c = detailCard?.card;
    if (!c || !onpromote) return;
    const err = await onpromote({ lane: c.lane, index: c.index, text: c.text });
    if (err) flash(err);
    else flash('Cartão promovido a nota');
  }

  // ---- inline editing ---------------------------------------------------------
  type Editing =
    | { kind: 'card'; key: string; anchor: () => number | null; draft: string }
    | { kind: 'new'; lane: number; laneAnchor: () => number | null; index: number; draft: string }
    | { kind: 'lane'; lane: number; laneAnchor: () => number | null; draft: string }
    | { kind: 'newLane'; draft: string };
  let editing = $state<Editing | null>(null);
  let confirmKey = $state<string | null>(null);

  function laneByAnchor(b: KanbanBoard, anchor: () => number | null, fallback: number): KanbanLane | null {
    const at = anchor();
    return b.lanes.find((l) => l.start === at) ?? b.lanes[fallback] ?? null;
  }

  function startEdit(vm: CardVM): void {
    if (!editable) return flash(lockedMsg);
    editing = { kind: 'card', key: vm.key, anchor: doc.anchor(vm.card.start), draft: vm.card.text };
    focusKey = vm.key;
  }
  function startNew(lane: number, index: number): void {
    if (!editable) return flash(lockedMsg);
    if (!needsNoFilter()) return;
    const l = board.lanes[lane];
    if (!l) return;
    editing = { kind: 'new', lane, laneAnchor: doc.anchor(l.start), index, draft: '' };
  }
  function startRename(lane: number): void {
    if (!editable) return flash(lockedMsg);
    const l = board.lanes[lane];
    if (!l) return;
    laneMenu = null;
    editing = { kind: 'lane', lane, laneAnchor: doc.anchor(l.start), draft: l.title };
  }
  function startNewLane(): void {
    if (!editable) return flash(lockedMsg);
    laneMenu = null;
    editing = { kind: 'newLane', draft: '' };
  }

  /** `keepOpen`: quick add (Enter) commits and opens the next card below. */
  function commitEdit(keepOpen = false): void {
    const e = editing;
    editing = null;
    if (!e) return;
    const draft = e.draft;
    if (e.kind === 'card') {
      if (!draft.trim()) return;
      const at = e.anchor();
      let lane = -1;
      let index = -1;
      exec((b) => {
        const c = b.lanes.flatMap((l) => l.cards).find((x) => x.start === at) ?? findByKey(b, e.key);
        if (!c) return null;
        lane = c.lane;
        index = c.index;
        return { type: 'editCard', lane: c.lane, card: c.index, text: draft };
      });
      if (lane >= 0) focusAfter(lane, index);
    } else if (e.kind === 'new') {
      if (!draft.trim()) return;
      let li = -1;
      exec((b) => {
        const l = laneByAnchor(b, e.laneAnchor, e.lane);
        if (!l) return null;
        li = l.index;
        return { type: 'addCard', lane: l.index, index: e.index, text: draft };
      });
      if (li >= 0) {
        focusAfter(li, Math.min(e.index, (parseKanban(doc.read()).lanes[li]?.cards.length ?? 1) - 1));
        if (keepOpen) {
          const l = parseKanban(doc.read()).lanes[li];
          if (l) {
            // The composer moves one slot down (a DOM move blurs it):
            // ignore that blur and give it the focus back.
            refocusing = true;
            editing = { kind: 'new', lane: li, laneAnchor: doc.anchor(l.start), index: e.index + 1, draft: '' };
            void tick().then(() => {
              const ta = root?.querySelector<HTMLTextAreaElement>('.kb-card-new .kb-edit');
              if (ta) {
                ta.style.height = 'auto';
                ta.focus();
                ta.scrollIntoView?.({ block: 'nearest' });
              }
              refocusing = false;
            });
            return;
          }
        }
      }
    } else if (e.kind === 'lane') {
      if (!draft.trim()) return;
      exec((b) => {
        const l = laneByAnchor(b, e.laneAnchor, e.lane);
        return l ? { type: 'renameLane', lane: l.index, title: draft } : null;
      });
    } else {
      if (!draft.trim()) return;
      let at = 0;
      exec((b) => {
        at = b.lanes.length;
        return { type: 'addLane', index: b.lanes.length, title: draft };
      });
      cursor = { lane: at, card: -1 };
      focusKey = null;
    }
    void tick().then(() => root?.focus({ preventScroll: true }));
  }
  function cancelEdit(): void {
    editing = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }
  function onEditKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      // Quick add: Esc keeps what was typed (one card), then closes.
      if (editing?.kind === 'new' && editing.draft.trim()) commitEdit(false);
      else cancelEdit();
    } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      commitEdit(editing?.kind === 'new');
    }
  }
  let refocusing = false;
  function onEditBlur(): void {
    // Blur fires when a quick-add commit re-renders the composer: only a
    // real focus loss (the composer still focused is not) commits.
    if (refocusing) return;
    queueMicrotask(() => {
      if (!editing || refocusing) return;
      const a = document.activeElement;
      if (a && (a as HTMLElement).closest?.('.kb-edit, .kb-lane-input')) return;
      commitEdit(false);
    });
  }
  function autosize(el: HTMLTextAreaElement): void {
    const fit = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
    el.addEventListener('input', fit);
  }
  function focusInput(el: HTMLInputElement): void {
    el.focus();
    el.select();
  }
  /** Chips of the quick-add draft: tokens typed inline are recognised. */
  const draftChips = $derived(editing && (editing.kind === 'new' || editing.kind === 'card') && editing.draft ? cardView(editing.draft, false, today).chips : []);

  // ---- lane menu / WIP ----------------------------------------------------------
  let laneMenu = $state<number | null>(null);
  let laneConfirm = $state<number | null>(null);
  let wipDraft = $state<{ lane: number; value: string } | null>(null);
  function wipOf(l: KanbanLane): number | null {
    const n = wip[l.title];
    return typeof n === 'number' && n > 0 ? n : null;
  }
  function wipTone(l: LaneVM): 'at' | 'over' | null {
    const n = wipOf(l.lane);
    if (n == null) return null;
    return l.total > n ? 'over' : l.total === n ? 'at' : null;
  }
  function openLaneMenu(i: number): void {
    laneConfirm = null;
    wipDraft = null;
    laneMenu = laneMenu === i ? null : i;
  }
  function moveLane(from: number, to: number): void {
    laneMenu = null;
    if (!needsNoFilter() || to < 0 || to >= board.lanes.length) return;
    exec(() => ({ type: 'moveLane', lane: from, toIndex: to }));
    cursor = { lane: to, card: cur.card };
  }
  function deleteLane(i: number): void {
    laneMenu = null;
    laneConfirm = null;
    exec(() => ({ type: 'deleteLane', lane: i }));
    flash('Coluna excluída (u desfaz)');
    cursor = { lane: Math.max(0, i - 1), card: 0 };
    focusKey = null;
  }
  async function saveWip(i: number): Promise<void> {
    const d = wipDraft;
    const l = board.lanes[i];
    wipDraft = null;
    laneMenu = null;
    if (!d || !l || !onwip) return;
    const v = d.value.trim();
    const n = v === '' || v === '0' ? null : Math.trunc(Number(v));
    if (n !== null && (!Number.isFinite(n) || n < 1)) return flash('Limite inválido');
    const err = await onwip(l.title, n);
    if (err) flash(err);
  }
  function onMenuKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      laneMenu = null;
      root?.focus({ preventScroll: true });
    }
  }
  $effect(() => {
    if (laneMenu == null) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.kb-menu, .kb-lane-more')) laneMenu = null;
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  });

  // ---- board menu (⋯ in the toolbar) ---------------------------------------------
  let boardMenu = $state(false);
  /** "Mostrar caixa de concluir": `board.settings.set show-checkboxes`, one
   *  op and one undo step (an explicit gesture, so Reading allows it). */
  function setShowChecks(on: boolean): void {
    boardMenu = false;
    exec(() => ({ type: 'setSetting', key: 'show-checkboxes', value: on }), true);
    root?.focus({ preventScroll: true });
  }
  function onBoardMenuKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      boardMenu = false;
      root?.focus({ preventScroll: true });
    }
  }
  $effect(() => {
    if (!boardMenu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.kb-board-menu, .kb-board-more')) boardMenu = false;
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  });

  // ---- keyboard -----------------------------------------------------------------
  const keys = new KanbanKeys();
  let pending = $state<string | null>(null);
  let filterInput = $state<HTMLInputElement | null>(null);

  function onkeydown(e: KeyboardEvent): void {
    if (e.target !== root || editing) return;
    if (confirmKey) {
      e.preventDefault();
      if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') remove(confirmKey);
      confirmKey = null;
      return;
    }
    if (onmode) {
      const idle = !keys.pending && !filter && !filterOpen;
      const m = modeKey(e, mode, idle);
      if (m) {
        keys.reset();
        pending = null;
        e.preventDefault();
        if (m !== mode) onmode(m);
        return;
      }
    }
    if (reading && e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      // Reading: Enter follows the focused card's first link.
      const a = root?.querySelector<HTMLAnchorElement>('[aria-current="true"] .kb-card-body a[href]');
      if (a) {
        e.preventDefault();
        a.click();
      }
      return;
    }
    const had = keys.pending;
    const a = keys.feed(e, cur, shape);
    pending = keys.pending;
    if (!a) {
      if (keys.pending || had) e.preventDefault();
      return;
    }
    // Reading: navigation, card moves (H/L/J, Shift+arrows) and x / gt
    // toggles; K stays the hover card there, the rest reaches the shell.
    if (reading && e.key === 'K') return;
    if (reading && a.kind !== 'cursor' && a.kind !== 'filter' && a.kind !== 'escape' && a.kind !== 'moveCard' && a.kind !== 'toggle') return;
    const vm = lanesVM[cur.lane]?.cards[cur.card];
    switch (a.kind) {
      case 'cursor':
        setCursor(a.cursor);
        break;
      case 'moveCard':
        moveCurrent(a.toLane, a.toIndex);
        break;
      case 'newCard':
        startNew(a.lane, a.index);
        break;
      case 'newLane':
        startNewLane();
        break;
      case 'edit':
        // Enter opens the card's details (title focused); `i` edits inline.
        if (vm && e.key === 'Enter') openDetail(vm);
        else if (vm) startEdit(vm);
        break;
      case 'meta':
        if (vm) openDetail(vm, 'due');
        break;
      case 'toggle':
        if (vm && movable) toggle(vm);
        else if (!movable) flash(lockedMsg);
        break;
      case 'delete':
        if (vm && editable) confirmKey = vm.key;
        else if (!editable) flash(lockedMsg);
        break;
      case 'filter':
        filterOpen = true;
        void tick().then(() => filterInput?.focus());
        break;
      case 'rename':
        startRename(cur.lane);
        break;
      case 'moveLane':
        moveLane(cur.lane, a.toIndex);
        break;
      case 'undo':
        if (editable) doc.undo?.();
        else flash(lockedMsg);
        break;
      case 'redo':
        if (editable) doc.redo?.();
        else flash(lockedMsg);
        break;
      case 'escape':
        if (filter || filterOpen) {
          filter = '';
          filterOpen = false;
        } else return; // let the shell have Esc
        break;
    }
    e.preventDefault();
  }

  function onFilterKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      filter = '';
      filterOpen = false;
      root?.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!filter) filterOpen = false;
      setCursor({ lane: cur.lane, card: 0 });
      root?.focus();
    }
  }

  // ---- drag and drop (pointer events; animated with FLIP) ------------------
  //
  // #21 (owner, 2026-12-02: "ele trava"): a drag must always end. The
  // old code listened on window without pointer capture and let the
  // browser start its own text-selection / native drag from the press,
  // so a release the page never saw (native drag, release outside the
  // window, a lost capture, a missed pointerup on a trackpad) left the
  // ghost glued to the screen with the board frozen under it. Now:
  //   - the press is default-prevented (no selection, no native drag;
  //     `dragstart` is cancelled too) and the root captures the pointer
  //     once the drag starts;
  //   - pointerup, pointercancel, lostpointercapture, window blur, a
  //     hidden tab and Esc all end it; a move with no button down ends
  //     it as a drop (the release we missed);
  //   - every listener hangs off one AbortController, so nothing leaks;
  //   - the drop slot is measured from layout offsets (not transformed
  //     rects), so FLIP animations in flight cannot make the slot flicker
  //     between two places, and it is computed once per frame.
  interface Drag {
    kind: 'card' | 'lane';
    key: string;
    html: string;
    w: number;
    h: number;
    ox: number;
    oy: number;
  }
  interface Press {
    kind: 'card' | 'lane';
    key: string;
    lane: number;
    index: number;
    x0: number;
    y0: number;
    el: HTMLElement;
    html: string;
    pointerId: number;
    /** Dragging allowed (Edit, editable, no filter); else a click. */
    canDrag: boolean;
    vm: CardVM | null;
  }
  let drag = $state<Drag | null>(null);
  /** Where the ghost is (viewport px) and its lean (deg). */
  let ghost = $state({ x: 0, y: 0, tilt: 0 });
  /** The drop slot (lane, index in the lane without the dragged item). */
  let dropAt = $state({ lane: 0, index: 0 });
  let press: Press | null = null;
  let dragAbort: AbortController | null = null;
  let lastPt: { x: number; y: number } | null = null;
  let frameRaf = 0;
  let tiltTimer: ReturnType<typeof setTimeout> | null = null;
  const PH = '\u0000placeholder';

  function isInteractive(t: EventTarget | null): boolean {
    return !!(t as HTMLElement | null)?.closest?.('input, textarea, button, a, select, label, [contenteditable="true"], .md-embed-head');
  }

  function listen(p: Press): void {
    stopListening();
    press = p;
    const ac = new AbortController();
    dragAbort = ac;
    const o = { signal: ac.signal };
    window.addEventListener('pointermove', onPointerMove, o);
    window.addEventListener('pointerup', onPointerUp, o);
    window.addEventListener('pointercancel', onPointerCancel, o);
    window.addEventListener('blur', cancelDrag, o);
    window.addEventListener('keydown', onDragKey, { signal: ac.signal, capture: true });
    document.addEventListener('visibilitychange', cancelDrag, o);
    root?.addEventListener('lostpointercapture', onLostCapture, o);
  }
  function stopListening(): void {
    dragAbort?.abort();
    dragAbort = null;
    if (frameRaf) cancelAnimationFrame(frameRaf);
    frameRaf = 0;
    if (tiltTimer) clearTimeout(tiltTimer);
    tiltTimer = null;
  }
  $effect(() => () => {
    stopListening();
    press = null;
  });

  function onCardPointerDown(e: PointerEvent, vm: CardVM, lane: number, index: number): void {
    if (e.button !== 0 || editing || isInteractive(e.target)) return;
    // No text selection, no native drag of what is under the press.
    e.preventDefault();
    root?.focus({ preventScroll: true });
    setCursor({ lane, card: index });
    listen({ kind: 'card', key: vm.key, lane, index, x0: e.clientX, y0: e.clientY, el: e.currentTarget as HTMLElement, html: vm.html, pointerId: e.pointerId, canDrag: movable && !filtering, vm });
  }
  function onLanePointerDown(e: PointerEvent, l: LaneVM, lane: number): void {
    if (e.button !== 0 || editing || isInteractive(e.target)) return;
    e.preventDefault();
    root?.focus({ preventScroll: true });
    setCursor({ lane, card: cur.lane === lane ? cur.card : 0 });
    if (!editable || filtering) return;
    const el = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-lane-index]')!;
    listen({ kind: 'lane', key: l.key, lane, index: lane, x0: e.clientX, y0: e.clientY, el, html: '', pointerId: e.pointerId, canDrag: true, vm: null });
  }

  /** Lane index under x (by layout box, the dragged lane excluded). */
  function dropTarget(x: number, y: number, d: Drag): { lane: number; index: number } {
    if (!root) return dropAt;
    const lanes = [...root.querySelectorAll<HTMLElement>('[data-lane-index]')];
    if (d.kind === 'lane') {
      let index = 0;
      for (const el of lanes) {
        if (el.dataset.laneKey === d.key) continue;
        const r = el.getBoundingClientRect();
        if (r.left + r.width / 2 < x) index++;
      }
      return { lane: index, index };
    }
    let best = -1;
    let bestDist = Infinity;
    for (const el of lanes) {
      const r = el.getBoundingClientRect();
      const dist = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (dist < bestDist) [best, bestDist] = [Number(el.dataset.laneIndex), dist];
    }
    if (best < 0) return dropAt;
    const list = root.querySelector<HTMLElement>(`[data-lane-index="${best}"] .kb-cards`);
    if (!list) return { lane: best, index: 0 };
    // Layout offsets (relative to the positioned list), not transformed
    // rects: a card mid-FLIP still counts where it will rest.
    const top = list.getBoundingClientRect().top - list.scrollTop;
    let index = 0;
    for (const c of list.querySelectorAll<HTMLElement>(':scope > [data-card-key]')) {
      if (c.dataset.cardKey === d.key || c.dataset.cardKey === PH || c.dataset.cardKey === NEW) continue;
      if (top + c.offsetTop + c.offsetHeight / 2 < y) index++;
    }
    return { lane: best, index };
  }

  function onPointerMove(e: PointerEvent): void {
    const p = press;
    if (!p || e.pointerId !== p.pointerId) return;
    // A move with no button down: the release never reached us.
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      lastPt = { x: e.clientX, y: e.clientY };
      finishDrag(true);
      return;
    }
    if (!drag) {
      if (!p.canDrag || Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 5) return;
      const r = p.el.getBoundingClientRect();
      drag = { kind: p.kind, key: p.key, html: p.html, w: r.width, h: r.height, ox: p.x0 - r.left, oy: p.y0 - r.top };
      ghost = { x: e.clientX, y: e.clientY, tilt: 0 };
      dropAt = { lane: p.lane, index: p.index };
      if (p.kind === 'lane') ghostTitle = lanesVM[p.lane]?.lane.title ?? '';
      try {
        root?.setPointerCapture(p.pointerId);
      } catch {
        /* the pointer is gone: the next event ends the drag */
      }
    }
    e.preventDefault();
    const vx = e.clientX - ghost.x;
    const tilt = Math.max(-9, Math.min(9, ghost.tilt * 0.6 + vx * 0.4));
    ghost = { x: e.clientX, y: e.clientY, tilt };
    lastPt = { x: e.clientX, y: e.clientY };
    if (tiltTimer) clearTimeout(tiltTimer);
    tiltTimer = setTimeout(() => {
      if (drag) ghost = { ...ghost, tilt: 0 };
    }, 90);
    if (!frameRaf) frameRaf = requestAnimationFrame(frame);
  }

  /** Once per frame: the drop slot, plus edge auto-scroll (keeps
   *  scrolling while the pointer rests near an edge). */
  function frame(): void {
    frameRaf = 0;
    const d = drag;
    const pt = lastPt;
    if (!d || !pt) return;
    const scrolled = autoScroll(pt.x, pt.y, d);
    const t = dropTarget(pt.x, pt.y, d);
    if (t.lane !== dropAt.lane || t.index !== dropAt.index) dropAt = t;
    if (scrolled) frameRaf = requestAnimationFrame(frame);
  }
  let ghostTitle = $state('');
  let scroller = $state<HTMLElement | null>(null);
  function edgeSpeed(p: number, lo: number, hi: number): number {
    const zone = 48;
    if (p < lo + zone) return -Math.ceil(((lo + zone - p) / zone) * 16);
    if (p > hi - zone) return Math.ceil(((p - (hi - zone)) / zone) * 16);
    return 0;
  }
  function autoScroll(x: number, y: number, d: Drag): boolean {
    let moved = false;
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      const dx = edgeSpeed(x, r.left, r.right);
      if (dx) {
        const before = scroller.scrollLeft;
        scroller.scrollLeft += dx;
        moved ||= scroller.scrollLeft !== before;
      }
    }
    if (d.kind === 'card' && root) {
      const list = root.querySelector<HTMLElement>(`[data-lane-index="${dropAt.lane}"] .kb-cards`);
      if (list && list.scrollHeight > list.clientHeight) {
        const r = list.getBoundingClientRect();
        if (x >= r.left && x <= r.right) {
          const dy = edgeSpeed(y, r.top, r.bottom);
          if (dy) {
            const before = list.scrollTop;
            list.scrollTop += dy;
            moved ||= list.scrollTop !== before;
          }
        }
      }
    }
    return moved;
  }

  function onPointerUp(e: PointerEvent): void {
    if (!press || e.pointerId !== press.pointerId) return;
    if (drag) {
      lastPt = { x: e.clientX, y: e.clientY };
      return finishDrag(true);
    }
    // A press that never became a drag is a click: open the details.
    const p = press;
    press = null;
    stopListening();
    if (p.kind === 'card' && p.vm && !reading && !isInteractive(e.target)) openDetail(p.vm);
  }
  function onPointerCancel(e: PointerEvent): void {
    if (!press || e.pointerId !== press.pointerId) return;
    cancelDrag();
  }
  function onLostCapture(e: PointerEvent): void {
    if (drag && press && e.pointerId === press.pointerId) finishDrag(true);
  }
  function onDragKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && drag) {
      e.preventDefault();
      e.stopPropagation();
      cancelDrag();
    }
  }
  function cancelDrag(): void {
    finishDrag(false);
  }

  function finishDrag(drop: boolean): void {
    const p = press;
    const d = drag;
    // The slot under the last pointer position (not the last frame's).
    const at = drop && d && lastPt ? dropTarget(lastPt.x, lastPt.y, d) : dropAt;
    const g = ghost;
    press = null;
    drag = null;
    lastPt = null;
    stopListening();
    if (p) {
      try {
        if (root?.hasPointerCapture(p.pointerId)) root.releasePointerCapture(p.pointerId);
      } catch {
        /* already released */
      }
    }
    if (!drop || !p || !d) return;
    const from = { x: g.x - d.ox, y: g.y - d.oy };
    if (d.kind === 'card') {
      if (!(at.lane === p.lane && at.index === p.index)) {
        exec((b) => {
          const c = findByKey(b, d.key);
          return c ? { type: 'moveCard', lane: c.lane, card: c.index, toLane: at.lane, toIndex: at.index } : null;
        }, true);
      }
      focusKey = d.key;
      cursor = { lane: at.lane, card: at.index };
    } else {
      if (at.index !== p.lane) exec(() => ({ type: 'moveLane', lane: p.lane, toIndex: at.index }));
      cursor = { lane: at.index, card: 0 };
      focusKey = null;
    }
    // Settle animation: from where the ghost was to the final slot.
    void tick().then(() => {
      const el =
        d.kind === 'card'
          ? (root?.querySelector<HTMLElement>(`[data-lane-index="${at.lane}"] [data-card-index="${at.index}"]`) ?? null)
          : (root?.querySelector<HTMLElement>(`[data-lane-index="${at.index}"]`) ?? null);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const lean = motionAllowed() ? g.tilt : 0;
      // Drop BOUNCE: the card has weight — it lands on the bouncy
      // spring (overshoots into the slot, settles).
      animate(el, [{ transform: `translate(${from.x - r.left}px, ${from.y - r.top}px) rotate(${lean}deg) scale(1.06)` }, { transform: 'none' }], SPRING.bouncy.ms, SPRING.bouncy.easing);
    });
  }

  // Display lists with the dragged item lifted out and a placeholder at the target.
  type Item = CardVM | { key: string; placeholder: true } | { key: string; draft: true };
  const NEW = '\u0000new';
  const displayLanes = $derived.by(() => {
    const d = drag;
    const at = dropAt;
    const ed = editing;
    let lanes: (LaneVM & { items: Item[]; placeholder?: boolean })[] = lanesVM.map((l, li) => {
      let items: Item[] = l.cards;
      if (d?.kind === 'card') {
        items = l.cards.filter((c) => c.key !== d.key);
        if (at.lane === li) items = [...items.slice(0, at.index), { key: PH, placeholder: true }, ...items.slice(at.index)];
      }
      if (ed?.kind === 'new' && ed.lane === li) items = [...items.slice(0, ed.index), { key: NEW, draft: true }, ...items.slice(ed.index)];
      return { ...l, items };
    });
    if (d?.kind === 'lane') {
      const rest = lanes.filter((l) => l.key !== d.key);
      const ph = { key: PH, lane: lanes[0].lane, cards: [], total: 0, items: [], placeholder: true };
      lanes = [...rest.slice(0, at.index), ph, ...rest.slice(at.index)];
    }
    return lanes;
  });
  // Neighbours make room with a spring (glide: they overshoot a hair).
  const flipMs = () => (motionAllowed() ? SPRING.glide.ms : 0);
  const glideEase = (t: number) => springEase(SPRING.glide.points, t);

  function onBodyClick(e: MouseEvent): void {
    const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a || !onlink) return;
    e.preventDefault();
    e.stopPropagation();
    // `[[…]]` links and transclusion headers route as wikilinks (SPEC-PARTE2 §14).
    const wl = a.getAttribute('data-wiki-link');
    onlink(wl != null ? `[[${wl}]]` : (a.getAttribute('href') ?? ''), e);
  }

  // A card whose text is `![[nota#x]]` shows that fragment (SPEC-PARTE2 §14).
  const txHost = getTranscludeHost();
  const txSelf = $derived(txHost && title ? txHost.resolve(title, null) : null);

  const totalCards = $derived(board.lanes.reduce((n, l) => n + l.cards.length, 0));
  const doneCards = $derived(board.lanes.reduce((n, l) => n + l.cards.filter((c) => c.checked).length, 0));
  const chipClass = (c: Chip) => `kb-chip kb-chip-${c.kind}${c.tone ? ` tone-${c.tone}` : ''}${c.kind === 'priority' ? ` prio-${c.value}` : ''}`;
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="kb"
  class:dragging={!!drag}
  bind:this={root}
  tabindex="0"
  role="application"
  aria-label={title ? `Quadro: ${title}` : 'Quadro Kanban'}
  aria-roledescription="quadro kanban"
  data-testid="kanban-board"
  {onkeydown}
  ondragstart={(e) => e.preventDefault()}
>
  <header class="kb-bar">
    <div class="kb-lead">
      {#if title}<span class="kb-title">{title}</span>{/if}
      <span class="kb-meta">{board.lanes.length} {board.lanes.length === 1 ? 'coluna' : 'colunas'} · {doneCards}/{totalCards} {doneCards === 1 ? 'concluído' : 'concluídos'}</span>
      {#if status}<span class="kb-status" data-testid="kanban-status">{status}</span>{/if}
      {#if pending}<span class="kb-pending" aria-live="polite">{pending}</span>{/if}
      {#if notice}<span class="kb-notice" role="status">{notice}</span>{/if}
    </div>
    <div class="kb-actions">
      {#if filterOpen || filter}
        <input
          class="kb-filter"
          bind:this={filterInput}
          bind:value={filter}
          placeholder="Filtrar cartões…"
          aria-label="Filtrar cartões"
          onkeydown={onFilterKey}
        />
      {:else}
        <button class="ui-btn ghost sm" type="button" onclick={() => { filterOpen = true; void tick().then(() => filterInput?.focus()); }} title="Filtrar (/)">Filtrar</button>
      {/if}
      <div class="ui-seg kb-due" role="group" aria-label="Prazo" data-testid="kanban-due-filter">
        <button type="button" aria-pressed={dueFilter === 'soon'} onclick={() => (dueFilter = dueFilter === 'soon' ? 'all' : 'soon')} title="Prazo hoje ou nos próximos 7 dias">Vencendo</button>
        <button type="button" aria-pressed={dueFilter === 'overdue'} onclick={() => (dueFilter = dueFilter === 'overdue' ? 'all' : 'overdue')} title="Prazo vencido e não concluído">Atrasados</button>
      </div>
      <button class="ui-btn ghost sm" type="button" aria-pressed={calendarOn} onclick={toggleCalendar} title="Os cartões deste quadro num calendário" data-testid="kanban-calendar-toggle">Calendário</button>
      <span class="kb-board-wrap">
        <button class="ui-btn ghost sm icon kb-board-more" type="button" aria-haspopup="menu" aria-expanded={boardMenu} aria-label="Opções do quadro" title="Opções do quadro" onclick={() => (boardMenu = !boardMenu)} data-testid="kanban-board-more">⋯</button>
        {#if boardMenu}
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <div class="kb-menu kb-board-menu" role="menu" tabindex="-1" onkeydown={onBoardMenuKey} data-testid="kanban-board-menu">
            <button role="menuitemcheckbox" type="button" aria-checked={showChecks} disabled={!movable} onclick={() => setShowChecks(!showChecks)} title="Guardado no próprio quadro (configuração do Obsidian Kanban)" data-testid="kanban-show-checks">
              <span class="kb-menu-tick" aria-hidden="true">{showChecks ? '✓' : ''}</span>Mostrar caixa de concluir
            </button>
          </div>
        {/if}
      </span>
      {#if onmode}
        <div class="ui-seg" role="group" aria-label="Mode" data-testid="board-mode">
          <button type="button" class:active={reading} aria-pressed={reading} onclick={() => onmode?.('read')} title="Leitura: navegar e seguir links, sem alterar (Esc)">Reading</button>
          <button type="button" class:active={!reading} aria-pressed={!reading} onclick={() => onmode?.('edit')} title="Editar o quadro (i, e, ⌘E)">Edit</button>
          {#if onsource}<button type="button" aria-pressed="false" onclick={() => onsource?.()} title="Markdown">Source</button>{/if}
        </div>
      {:else if onsource}
        <div class="ui-seg" role="group" aria-label="View">
          <button type="button" class="active" aria-pressed="true">Board</button>
          <button type="button" aria-pressed="false" onclick={() => onsource?.()} title="Markdown (e)">Source</button>
        </div>
      {/if}
      {#if paneControls}<span class="pane-controls">{@render paneControls()}</span>{/if}
    </div>
  </header>

  {#if calendarOn}
    <div class="kb-cal" data-testid="kanban-calendar">
      {#if Cal}
        <Cal items={calItems} {today} anchor={calAnchor} mode={calMode} daily={false} readOnly={!movable} onanchor={(d: string) => (calAnchor = d)} onmode={(m: 'month' | 'week') => (calMode = m)} onmove={calMove} onopen={calOpen} />
      {:else}
        <p class="kb-empty">Carregando o calendário…</p>
      {/if}
    </div>
  {/if}
  <div class="kb-scroll" bind:this={scroller} hidden={calendarOn}>
    <div class="kb-lanes">
      {#each displayLanes as l (l.key)}
        {@const laneIdx = l.lane.index}
        {@const limit = l.placeholder ? null : wipOf(l.lane)}
        {@const tone = l.placeholder ? null : wipTone(l)}
        <section
          class="kb-lane"
          class:kb-lane-ph={l.placeholder}
          class:active={!l.placeholder && cur.lane === laneIdx}
          class:drop-target={!l.placeholder && drag?.kind === 'card' && dropAt.lane === laneIdx}
          class:wip-over={tone === 'over'}
          data-lane-index={l.placeholder ? undefined : laneIdx}
          data-placeholder={l.placeholder ? '1' : undefined}
          data-lane-key={l.key}
          aria-hidden={l.placeholder ? 'true' : undefined}
          aria-label={l.placeholder ? undefined : l.lane.title || 'Coluna sem título'}
          animate:flip={{ duration: flipMs(), easing: glideEase }}
        >
          {#if !l.placeholder}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <header class="kb-lane-head" onpointerdown={(e) => onLanePointerDown(e, l, laneIdx)} ondblclick={() => startRename(laneIdx)}>
              {#if editing?.kind === 'lane' && editing.lane === laneIdx}
                <input class="kb-lane-input" bind:value={editing.draft} use:focusInput onkeydown={onEditKey} onblur={onEditBlur} aria-label="Título da coluna" />
              {:else}
                <h3 class="kb-lane-title">{l.lane.title || 'Sem título'}</h3>
                {#if l.lane.complete}<span class="kb-flag" title="Coluna de concluídos: cartões que entram aqui são marcados como feitos">✓</span>{/if}
                <span
                  class="kb-count"
                  class:wip-at={tone === 'at'}
                  class:wip-over={tone === 'over'}
                  title={limit != null ? `${l.total} de ${limit} (limite WIP)` : `${l.total} ${l.total === 1 ? 'cartão' : 'cartões'}`}
                  data-testid="kanban-count"
                >{filtering ? `${l.cards.length}/${l.total}` : limit != null ? `${l.total}/${limit}` : l.total}</span>
                <button class="kb-head-btn kb-add-top" type="button" onclick={() => startNew(laneIdx, 0)} disabled={!editable} aria-label="Adicionar cartão no topo" title="Adicionar cartão no topo (O)">+</button>
                {#if editable}
                  <button class="kb-head-btn kb-lane-more" type="button" aria-haspopup="menu" aria-expanded={laneMenu === laneIdx} aria-label="Ações da coluna" title="Ações da coluna" onclick={() => openLaneMenu(laneIdx)}>⋯</button>
                {/if}
              {/if}
              {#if laneMenu === laneIdx}
                <!-- svelte-ignore a11y_interactive_supports_focus -->
                <div class="kb-menu" role="menu" tabindex="-1" onkeydown={onMenuKey} data-testid="kanban-lane-menu">
                  {#if laneConfirm === laneIdx}
                    <p class="kb-menu-note">Excluir “{l.lane.title || 'Sem título'}”{l.total ? ` e ${l.total} ${l.total === 1 ? 'cartão' : 'cartões'}` : ''}?</p>
                    <div class="kb-menu-row">
                      <button class="ui-btn sm kb-danger" type="button" onclick={() => deleteLane(laneIdx)}>Excluir</button>
                      <button class="ui-btn ghost sm" type="button" onclick={() => (laneConfirm = null)}>Cancelar</button>
                    </div>
                  {:else if wipDraft?.lane === laneIdx}
                    <label class="kb-menu-note" for="kb-wip-{laneIdx}">Limite de cartões (vazio remove)</label>
                    <div class="kb-menu-row">
                      <input id="kb-wip-{laneIdx}" class="kb-wip-input" type="number" min="1" bind:value={wipDraft.value} use:focusInput onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveWip(laneIdx); } }} />
                      <button class="ui-btn sm" type="button" onclick={() => saveWip(laneIdx)}>Salvar</button>
                    </div>
                  {:else}
                    <button role="menuitem" type="button" onclick={() => startRename(laneIdx)}>Renomear<kbd>r</kbd></button>
                    {#if onwip}<button role="menuitem" type="button" onclick={() => (wipDraft = { lane: laneIdx, value: limit != null ? String(limit) : '' })}>Limite WIP…{#if limit != null}<small>{limit}</small>{/if}</button>{/if}
                    <button role="menuitem" type="button" disabled={laneIdx === 0} onclick={() => moveLane(laneIdx, laneIdx - 1)}>Mover para a esquerda<kbd>&lt;</kbd></button>
                    <button role="menuitem" type="button" disabled={laneIdx >= board.lanes.length - 1} onclick={() => moveLane(laneIdx, laneIdx + 1)}>Mover para a direita<kbd>&gt;</kbd></button>
                    <button role="menuitem" type="button" onclick={startNewLane}>Nova coluna<kbd>A</kbd></button>
                    <hr />
                    <button role="menuitem" type="button" class="kb-danger-item" onclick={() => (laneConfirm = laneIdx)}>Excluir coluna…</button>
                  {/if}
                </div>
              {/if}
            </header>
            <ol class="kb-cards">
              {#each l.items as it, ci (it.key)}
                {@const isCard = !('placeholder' in it) && !('draft' in it)}
                {@const vm = isCard ? (it as CardVM) : null}
                {@const focused = !!vm && cur.lane === laneIdx && cur.card === ci}
                <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
                <li
                  class="kb-card"
                  class:kb-card-ph={'placeholder' in it}
                  class:kb-card-new={'draft' in it}
                  class:focused
                  class:done={vm?.card.checked}
                  class:confirm={!!vm && confirmKey === vm.key}
                  class:open={!!vm && !!detailCard && detailCard.card.start === vm.card.start}
                  style={'placeholder' in it ? `height: ${drag?.h ?? 40}px` : undefined}
                  data-card-key={it.key}
                  data-card-index={vm ? ci : undefined}
                  aria-current={focused ? 'true' : undefined}
                  aria-hidden={'placeholder' in it ? 'true' : undefined}
                  animate:flip={{ duration: flipMs(), easing: glideEase }}
                  onpointerdown={(e) => vm && onCardPointerDown(e, vm, laneIdx, ci)}
                >
                  {#if 'draft' in it}
                    {#if editing?.kind === 'new'}
                      <textarea class="kb-edit" bind:value={editing.draft} use:autosize onkeydown={onEditKey} onblur={onEditBlur} placeholder="Título do cartão… @{'{'}data{'}'} #tag @pessoa" aria-label="Novo cartão" data-testid="kanban-quick-add"></textarea>
                      {#if draftChips.length}<div class="kb-chips">{#each draftChips as c, i (i)}<span class={chipClass(c)}>{c.kind === 'tag' ? '#' : ''}{c.label}</span>{/each}</div>{/if}
                      <div class="kb-edit-hint">Enter adiciona · Shift-Enter quebra linha · Esc fecha</div>
                    {/if}
                  {:else if vm}
                    {#if editing?.kind === 'card' && editing.key === vm.key}
                      <textarea class="kb-edit" bind:value={editing.draft} use:autosize onkeydown={onEditKey} onblur={onEditBlur} aria-label="Texto do cartão"></textarea>
                    {:else}
                      {#if showChecks}<button
                        class="kb-check"
                        class:on={vm.card.checked}
                        type="button"
                        role="checkbox"
                        aria-checked={vm.card.checked}
                        disabled={!movable}
                        aria-label={vm.card.checked ? 'Reabrir cartão' : 'Concluir cartão'}
                        title={vm.card.checked ? 'Reabrir (x)' : 'Concluir (x)'}
                        onclick={() => toggle(vm)}
                      ><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>{/if}
                      <div class="kb-card-main">
                        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                        <div class="kb-card-body lumi-prose compact md-body" onclick={onBodyClick} use:transcludeIn={{ host: txHost, self: txSelf, key: `${txHost?.version ?? 0}\u0000${vm.html}` }}>{@html vm.html}</div>
                        {#if vm.view.chips.length}
                          <div class="kb-chips" data-testid="kanban-chips">
                            {#each vm.view.chips as c, i (i)}
                              <span class={chipClass(c)} title={c.title}>
                                {#if c.kind === 'due'}<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" stroke-width="1.4" fill="none" stroke-linecap="round"/></svg>{c.label}
                                {:else if c.kind === 'priority'}<span class="flag" aria-hidden="true"></span>{c.label}
                                {:else if c.kind === 'tag'}#{c.label}
                                {:else}{c.label}{/if}
                              </span>
                            {/each}
                          </div>
                        {/if}
                      </div>
                      {#if confirmKey === vm.key}
                        <div class="kb-confirm" role="alertdialog" aria-label="Excluir cartão?">
                          Excluir cartão? <kbd>y</kbd> / <kbd>n</kbd>
                        </div>
                      {/if}
                    {/if}
                  {/if}
                </li>
              {/each}
            </ol>
            {#if !(editing?.kind === 'new' && editing.lane === laneIdx) && !reading}
              <button class="kb-add ui-btn ghost sm" type="button" onclick={() => startNew(laneIdx, l.total)} disabled={!editable} title="Adicionar cartão (a)">+ Adicionar cartão</button>
            {/if}
          {/if}
        </section>
      {/each}
      {#if editing?.kind === 'newLane'}
        <section class="kb-lane kb-lane-new">
          <header class="kb-lane-head">
            <input class="kb-lane-input" bind:value={editing.draft} use:focusInput onkeydown={onEditKey} onblur={onEditBlur} placeholder="Título da coluna" aria-label="Título da nova coluna" />
          </header>
        </section>
      {:else if board.lanes.length && editable}
        <button class="kb-add-lane" type="button" onclick={startNewLane} title="Nova coluna (A)" data-testid="kanban-add-lane">+ Nova coluna</button>
      {/if}
      {#if board.lanes.length === 0 && editing?.kind !== 'newLane'}
        <div class="kb-empty">
          Nenhuma coluna ainda. <button class="ui-btn sm" type="button" onclick={startNewLane} disabled={!editable}>Adicionar coluna</button>
        </div>
      {/if}
    </div>
  </div>

  {#if drag}
    <div
      class="kb-ghost"
      class:lane={drag.kind === 'lane'}
      class:moving={motionAllowed()}
      style="width: {drag.w}px; {drag.kind === 'lane' ? `height: ${Math.min(drag.h, 160)}px;` : ''} transform: translate({ghost.x - drag.ox}px, {ghost.y - drag.oy}px); --tilt: {ghost.tilt}deg; transform-origin: {drag.ox}px {drag.oy}px"
      aria-hidden="true"
      data-testid="kanban-ghost"
    >
      {#if drag.kind === 'card'}
        <div class="kb-card-body lumi-prose compact md-body">{@html drag.html}</div>
      {:else}
        <h3 class="kb-lane-title">{ghostTitle}</h3>
      {/if}
    </div>
  {/if}

  {#if Detail && detail && detailCard}
    {#key detail.seq}
      <Detail
        view={detailCard?.view}
        text={detailCard?.card.text ?? ''}
        checked={detailCard?.card.checked ?? false}
        showCheck={showChecks}
        lane={detailCard?.lane.title ?? ''}
        {editable}
        {today}
        focus={detail.focus}
        {...detailHandlers}
        onpromote={onpromote ? promote : undefined}
        onclose={closeDetail}
        {onlink}
      />
    {/key}
  {/if}
</div>

<style>
  .kb {
    /* Lanes share the width: each grows from 280 px up to 440 px, and
       the board scrolls sideways only when they no longer fit. */
    --kb-lane-w: 280px;
    --kb-lane-max: 440px;
    --kb-surface: var(--surface-1);
    --kb-card: var(--surface-0);
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    outline: none;
    color: var(--color-text);
    background: var(--color-background);
    position: relative;
  }
  .kb-cal { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: auto; }
  .kb-due button { font-size: var(--text-xs); }
  .kb.dragging, .kb.dragging * { cursor: grabbing !important; -webkit-user-select: none; user-select: none; }
  .kb:focus-visible .kb-card.focused { box-shadow: 0 0 0 2px var(--ring); }
  .kb-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3, 12px);
    min-height: 36px;
    padding: 3px 8px 3px 14px;
    box-sizing: border-box;
    border-bottom: 1px solid var(--hairline);
    flex-wrap: wrap;
  }
  .kb-lead { display: flex; align-items: baseline; gap: 10px; min-width: 0; flex-wrap: wrap; }
  .kb-title { font-weight: 600; font-size: var(--text-md); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .kb-meta, .kb-status { color: var(--ink-3); font-size: var(--text-xs); }
  .kb-status { padding: 1px 6px; border-radius: 999px; background: var(--tint-hover); }
  .kb-pending { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--color-primary); }
  .kb-notice { font-size: var(--text-xs); color: var(--color-warning); }
  /* Pane controls (zoom, close, badges) when this bar is a split pane's header. */
  .pane-controls { display: inline-flex; align-items: center; gap: 2px; margin-left: 4px; padding-left: 6px; border-left: 1px solid var(--hairline); }
  .kb-actions { display: flex; align-items: center; gap: 6px; }
  .kb-filter {
    height: 24px;
    width: 180px;
    max-width: 40vw;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-background);
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-xs);
  }
  .kb-filter:focus { outline: none; border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--ring); }

  .kb-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; }
  .kb-lanes { position: relative; display: flex; align-items: flex-start; gap: 10px; padding: 10px 12px 20px; min-height: 100%; box-sizing: border-box; width: max-content; min-width: 100%; }

  .kb-lane {
    flex: 1 1 var(--kb-lane-w);
    width: var(--kb-lane-w);
    min-width: var(--kb-lane-w);
    max-width: var(--kb-lane-max);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--kb-surface);
    border: 1px solid var(--hairline-soft);
    border-radius: var(--radius-lg);
    padding: 6px;
    box-sizing: border-box;
    box-shadow: var(--edge-light);
    transition: border-color var(--dur-fade) var(--ease), box-shadow var(--spring-gentle-ms) var(--spring-gentle), background var(--dur-fade) var(--ease);
  }
  .kb-lane.active { border-color: var(--hairline-strong); }
  /* The column under a dragged card glows: it is where the card lands. */
  .kb-lane.drop-target {
    border-color: var(--accent-line);
    background: linear-gradient(to bottom, var(--accent-wash), transparent 70%), var(--kb-surface);
    box-shadow: 0 0 0 1px var(--accent-soft), 0 0 32px -8px var(--accent-glow), var(--edge-light);
  }
  .kb-lane-ph {
    min-height: 120px;
    align-self: stretch;
    background: var(--tint-primary);
    border: 1.5px dashed color-mix(in srgb, var(--color-primary) 55%, transparent);
  }
  .kb-lane-head {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 6px 8px;
    cursor: grab;
    -webkit-user-select: none;
    user-select: none;
    touch-action: none;
  }
  .kb-lane-title { margin: 0; font-size: var(--text-sm); font-weight: 600; letter-spacing: 0.01em; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kb-count {
    font-size: 11px;
    min-width: 18px;
    text-align: center;
    padding: 0 6px;
    border-radius: 999px;
    color: var(--ink-3);
    background: var(--tint-hover);
    font-variant-numeric: tabular-nums;
  }
  .kb-count.wip-at { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 16%, transparent); }
  .kb-count.wip-over { color: var(--color-error); background: color-mix(in srgb, var(--color-error) 18%, transparent); font-weight: 600; }
  .kb-lane.wip-over { border-color: color-mix(in srgb, var(--color-error) 45%, var(--hairline-soft)); }
  .kb-flag { color: var(--color-primary); font-size: 12px; }
  .kb-head-btn {
    width: 22px;
    height: 22px;
    display: grid;
    place-items: center;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--ink-3);
    font: inherit;
    font-size: 15px;
    line-height: 1;
    cursor: pointer;
    opacity: 0;
    transition: opacity var(--dur-fade) var(--ease), background var(--dur-fade) var(--ease);
  }
  .kb-head-btn:hover { background: var(--tint-hover); color: var(--color-text); }
  .kb-head-btn:disabled { display: none; }
  .kb-lane-head:hover .kb-head-btn, .kb-lane.active .kb-head-btn, .kb-head-btn:focus-visible, .kb-head-btn[aria-expanded='true'] { opacity: 1; }
  .kb-menu {
    position: absolute;
    top: calc(100% - 2px);
    right: 4px;
    z-index: 20;
    min-width: 220px;
    display: flex;
    flex-direction: column;
    padding: 4px;
    border-radius: var(--radius);
    background: var(--color-overlay-bg);
    border: 1px solid var(--color-border);
    box-shadow: var(--shadow-pop);
    cursor: default;
    outline: none;
  }
  .kb-menu > button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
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
  .kb-menu > button:hover:not(:disabled), .kb-menu > button:focus-visible { background: var(--tint-active); outline: none; }
  .kb-menu > button:disabled { color: var(--ink-3); cursor: default; }
  .kb-menu kbd, .kb-menu small { font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); }
  .kb-menu hr { border: none; border-top: 1px solid var(--hairline); margin: 4px 2px; }
  .kb-menu .kb-danger-item { color: var(--color-error); }
  .kb-menu-note { margin: 4px 6px 6px; font-size: var(--text-xs); color: var(--ink-2, var(--color-text)); }
  .kb-menu-row { display: flex; gap: 6px; padding: 0 4px 4px; }
  .kb-board-wrap { position: relative; display: inline-flex; }
  .kb-board-menu { top: calc(100% + 4px); right: 0; left: auto; min-width: 230px; }
  .kb-board-menu > button { justify-content: flex-start; gap: 4px; }
  .kb-menu-tick { display: inline-block; width: 1.2em; color: var(--color-primary); }
  .kb-wip-input { width: 80px; height: 26px; padding: 0 6px; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: var(--color-background); color: var(--color-text); font: inherit; }
  .kb-danger { background: var(--color-error); color: var(--color-background); border-color: transparent; }
  .kb-add-lane {
    flex: none;
    align-self: flex-start;
    width: 200px;
    height: 40px;
    border-radius: var(--radius-lg);
    border: 1.5px dashed var(--hairline-strong);
    background: transparent;
    color: var(--ink-3);
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
    transition: color var(--dur-fade) var(--ease), border-color var(--dur-fade) var(--ease), background var(--dur-fade) var(--ease);
  }
  .kb-add-lane:hover { color: var(--color-text); border-color: var(--accent-line); background: var(--accent-wash); }
  .kb-lane-input {
    flex: 1;
    min-width: 0;
    height: 26px;
    padding: 0 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-primary);
    background: var(--color-background);
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 600;
  }

  .kb-cards {
    position: relative;
    list-style: none;
    margin: 0;
    padding: 2px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    overflow-y: auto;
    min-height: 8px;
  }
  .kb-card {
    position: relative;
    display: flex;
    gap: 8px;
    align-items: flex-start;
    padding: 8px 10px;
    background: var(--kb-card);
    border: 1px solid var(--hairline-soft);
    border-radius: var(--radius);
    box-shadow: var(--elev-1), var(--edge-light);
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    touch-action: none;
    transition: border-color var(--dur-fade) var(--ease), box-shadow var(--dur-fade) var(--ease), transform var(--spring-snappy-ms) var(--spring-snappy);
  }
  .kb-card:hover { border-color: var(--hairline-strong); box-shadow: var(--elev-2), var(--edge-light); transform: translateY(-1px); }
  .kb-card:active { cursor: grabbing; transform: scale(0.985); }
  .kb-card.focused { border-color: var(--accent-line); box-shadow: 0 0 0 1px var(--accent-soft), 0 6px 18px -10px var(--accent-glow), var(--edge-light); }
  .kb-card.done .kb-card-body { color: var(--ink-3); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ink-3) 70%, transparent); }
  .kb-card.done .kb-chips { opacity: 0.6; }
  .kb-card.open { border-color: var(--accent-line); box-shadow: 0 0 0 2px var(--accent-soft), var(--edge-light); }
  .kb-card.confirm { border-color: var(--color-error); }
  /* Where the card will land: a soft, breathing slot. */
  .kb-card-ph {
    background: var(--accent-wash);
    border: 1.5px dashed var(--accent-line);
    box-shadow: inset 0 0 18px -6px var(--accent-glow);
    animation: slot-in var(--spring-glide-ms) var(--spring-glide) both;
  }
  @keyframes slot-in { from { opacity: 0; transform: scaleY(0.6); } }
  .kb-card-new { cursor: text; padding: 4px; flex-direction: column; gap: 4px; align-items: stretch; }
  /* The done state (Obsidian `- [ ]`): quiet — hidden until the card is
     hovered or focused, always shown once checked (owner #20). */
  .kb-check {
    flex: none;
    width: 0;
    height: 16px;
    margin: 2px -8px 0 0;
    padding: 0;
    display: grid;
    place-items: center;
    border-radius: 50%;
    border: 1.5px solid var(--hairline-strong);
    background: transparent;
    color: transparent;
    opacity: 0;
    overflow: hidden;
    cursor: pointer;
    transition: width var(--dur-fade) var(--ease), margin var(--dur-fade) var(--ease), opacity var(--dur-fade) var(--ease), background var(--dur-fade) var(--ease);
  }
  .kb-card:hover .kb-check:not(:disabled), .kb-card.focused .kb-check:not(:disabled), .kb-check:focus-visible, .kb-check.on { width: 16px; margin-right: 0; opacity: 1; }
  .kb-check:hover:not(:disabled) { border-color: var(--color-primary); color: var(--ink-3); }
  .kb-check.on { background: var(--color-primary); border-color: transparent; color: var(--color-background); }
  .kb-check:disabled { cursor: default; }
  .kb-card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .kb-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .kb-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 18px;
    padding: 0 6px;
    border-radius: 999px;
    font-size: 11px;
    line-height: 1;
    white-space: nowrap;
    color: var(--ink-3);
    background: var(--tint-hover);
    font-variant-numeric: tabular-nums;
  }
  .kb-chip-due.tone-soon { color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 15%, transparent); }
  .kb-chip-due.tone-overdue { color: var(--color-error); background: color-mix(in srgb, var(--color-error) 15%, transparent); font-weight: 600; }
  .kb-chip-priority { background: transparent; padding: 0 2px; font-weight: 600; }
  .kb-chip .flag { width: 7px; height: 9px; clip-path: polygon(0 0, 100% 25%, 0 55%); background: currentColor; }
  .kb-chip.prio-p1 { color: var(--color-error); }
  .kb-chip.prio-p2 { color: var(--color-warning); }
  .kb-chip.prio-p3 { color: var(--color-info); }
  .kb-chip-tag { color: var(--md-tag, var(--color-primary)); background: color-mix(in srgb, var(--md-tag, var(--color-primary)) 12%, transparent); }
  .kb-chip-assignee {
    margin-left: auto;
    width: 20px;
    height: 20px;
    padding: 0;
    justify-content: center;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: var(--color-background);
    background: color-mix(in oklch, var(--color-secondary) 75%, var(--color-primary));
  }
  .kb-chip-assignee + .kb-chip-assignee { margin-left: -6px; box-shadow: 0 0 0 2px var(--kb-card); }
  .kb-edit-hint { font-size: 10.5px; color: var(--ink-3); padding: 4px 2px 0; }
  .kb-card-body {
    flex: 1;
    min-width: 0;
    /* Card-size prose: `.lumi-prose.compact` (app.css), a touch denser. */
    --md-rhythm: 0.4em;
    overflow-wrap: anywhere;
    max-width: none;
  }
  .kb-card-body :global(.md-b > :first-child) { margin-top: 0; }
  .kb-card-body :global(.md-b > :last-child) { margin-bottom: 0; }
  .kb-card-body :global(p) { margin: 0 0 0.35em; }
  .kb-card-body :global(ul), .kb-card-body :global(ol) { margin: 0.2em 0; padding-left: 1.2em; }
  .kb-card-body :global(h1), .kb-card-body :global(h2), .kb-card-body :global(h3) { font-size: 1.05em; margin: 0 0 0.3em; }
  .kb-card-body :global(img) { max-width: 100%; border-radius: var(--radius-sm); }
  .kb-edit {
    width: 100%;
    min-height: 38px;
    resize: none;
    border: 1px solid var(--color-primary);
    border-radius: var(--radius-sm);
    background: var(--color-background);
    color: var(--color-text);
    font: inherit;
    font-size: 13.5px;
    line-height: 1.45;
    padding: 6px 8px;
    box-sizing: border-box;
    outline: none;
    box-shadow: 0 0 0 2px var(--ring);
  }
  .kb-confirm {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border-radius: inherit;
    font-size: var(--text-xs);
    background: color-mix(in srgb, var(--color-error) 16%, var(--color-background));
    color: var(--color-text);
  }
  .kb-add { margin-top: 6px; justify-content: flex-start; width: 100%; color: var(--ink-3); }
  .kb-empty { color: var(--ink-3); padding: 24px; display: flex; gap: 10px; align-items: center; }

  .kb-ghost {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 50;
    pointer-events: none;
    padding: 8px 10px;
    border-radius: var(--radius);
    /* One step lighter than its siblings: it is closer to you. */
    background: var(--surface-2);
    border: 1px solid var(--accent-line);
    /* Lifted: bigger, deeper shadow, an accent rim. */
    box-shadow: 0 2px 4px rgb(var(--shadow-rgb) / 0.25), 0 26px 50px -14px rgb(var(--shadow-rgb) / calc(var(--shadow-a) * 1.3)), 0 0 0 4px var(--accent-wash), 0 14px 40px -12px var(--accent-glow), var(--edge-light);
    box-sizing: border-box;
    will-change: transform;
    scale: 1.06;
    animation: ghost-lift var(--spring-bouncy-ms) var(--spring-bouncy) both;
  }
  @keyframes ghost-lift { from { scale: 1; box-shadow: var(--elev-1); } }
  .kb-ghost.lane { border-radius: var(--radius-lg); background: var(--kb-surface); padding: 12px; overflow: hidden; }
  /* Swings with the pointer's velocity, settles upright when still. */
  .kb-ghost.moving { rotate: var(--tilt, 0deg); transition: rotate var(--spring-glide-ms) var(--spring-glide); }

  @media (max-width: 640px) {
    .kb { --kb-lane-w: min(86vw, 300px); --kb-lane-max: var(--kb-lane-w); }
    .kb-lanes { padding: 8px 10px 16px; scroll-snap-type: x mandatory; }
    .kb-lane { scroll-snap-align: start; }
  }
</style>
