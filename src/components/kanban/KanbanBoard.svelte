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
  import { onDestroy, tick, untrack, type Component, type Snippet } from 'svelte';
  import { panel, type PanelItem } from '../../lib/panel.svelte.ts';
  import { linkOnlyTarget } from '../../lib/panel-body.ts';
  import type { AnimationConfig } from 'svelte/animate';
  import type { LiveText } from '../../lib/live-text.ts';
  import { parseKanban, showCheckboxes, type KanbanBoard, type KanbanCard, type KanbanLane } from '../../lib/kanban/board-parse.ts';
  import { planKanban, type KanbanOp } from '../../lib/kanban/kanban-edits.ts';
  import { KanbanKeys, clampCursor, type KanbanCursor } from '../../lib/kanban/kanban-keys.ts';
  import { cardView, chipIcon, dayDiff, todayISO, withRest, type CardView, type Chip, type MetaArgs } from '../../lib/kanban/card-view.ts';
  import DateIcon from '../DateIcon.svelte';
  import tk from '../../lib/i18n/catalog/kanban.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import { statusName, modifierName } from '../../lib/task-status-names.ts';
  import { renderTaskStatuses, withRenderTaskStatuses } from '../../lib/task-status-current.ts';
  import { statusSetOf, type TaskStatus } from '@lumi/lfm/status';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { ensureStatusStyles, iconSVG } from '../../lib/task-status-icons.ts';
  import { renderMarkdown } from '../../lib/markdown.ts';
  import { motionAllowed, motionLevel, refuseShake, SPRING, springEase } from '../../lib/motion.ts';
  import { pickSlot, pickLane, pickStacked, pickLaneSlot, edgeVelocity, tiltFor, flowDrop, flowVerdict, DRAG_THRESHOLD, LONG_PRESS_MS, LONG_PRESS_SLOP, type DropAsk, type FlowVerdict } from '../../lib/kanban/drag.ts';
  import { modeKey, type StructuredMode } from '../../lib/structured-mode.svelte.ts';
  import { withIssueTokens, issueKey, nonIssueCards } from '../../lib/projects/board-issues.ts';
  import type { Issue } from '../../lib/projects/api.ts';
  import type { ProjectBoardModel } from '../../lib/projects/board-project.svelte.ts';
  import type * as FlowView from '../../lib/kanban/flow-view.ts';
  import type { BoardLive } from '../../lib/kanban/board-live.svelte.ts';
  import { followCard, mergeText } from '../../lib/kanban/follow.ts';
  import tpr from '../../lib/i18n/catalog/presence.ts';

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
    /** A project board (projects v2 §2): cards are issue notes. Chips come
     *  from the issue, adds are issue.create, lane moves issue.move. */
    project?: ProjectBoardModel | null;
    /** Open an issue note (Enter / `o` on an issue card). */
    onissue?: (path: string, split: boolean, from?: HTMLElement | null) => void;
    /** `g p`: the project of this board. */
    onproject?: () => void;
    /** The board's book: its task status registry drives the card glyphs,
     *  done-ness and status gestures (a cross-book pane's book, SPEC-PARTE2
     *  §3.1). Absent: the open book's registry. */
    vaultID?: string | null;
    /** The board's flow (frontmatter `lumi-flow`, SPEC-QUADRO-VIVO §2.2):
     *  stacked steps and branch/return arrows. Invalid: plain columns + chip. */
    flow?: unknown;
    /** The board note's path, its book's notes and the link it would write
     *  to a note: a card's supporting notes (issue-model §3.5). */
    boardPath?: string;
    bookNotes?: readonly import('../../lib/types.ts').NoteSummary[] | null;
    linkFor?: (id: string) => string | null;
    /** Who is in this note, for the others' cards and drags (lib/live-presence.ts). */
    provider?: import('../../lib/live-presence.ts').LiveProvider | null;
  }
  let { provider = null, flow = null, doc, title = '', onsource, onlink, status = null, autofocus = true, mode = 'edit', onmode, paneControls, wip = {}, onwip, onpromote, today = todayISO(), project = null, onissue, onproject, vaultID = null, boardPath = '', bookNotes = null, linkFor }: Props = $props();

  // ---- the book's task statuses ---------------------------------------------
  /** The registry of the board's book (undefined: the open book's, read
   *  from task-status-current). Reactive: a registry that loads later
   *  re-parses the board. */
  const statusList = $derived<readonly TaskStatus[] | null | undefined>(vaultID ? taskStatuses.forRender(vaultID) : (void taskStatuses.rev, undefined));
  const statusSet = $derived(statusList !== undefined ? statusSetOf(statusList) : (void taskStatuses.rev, renderTaskStatuses()));
  /** Runs `fn` with the board's registry on screen (parse, plan, render). */
  function withBook<T>(fn: () => T): T {
    const l = statusList;
    return l !== undefined ? withRenderTaskStatuses(l, fn) : fn();
  }
  const parse = (t: string): KanbanBoard => withBook(() => parseKanban(t));

  // ---- text → board ---------------------------------------------------------
  let text = $state('');
  $effect(() => {
    const d = doc;
    text = d.read();
    return d.subscribe(() => {
      text = d.read();
    });
  });
  const board = $derived(parse(text));
  /** The card checkbox is hidden unless the board's own settings turn it
   *  on (`"show-checkboxes": true`, owner 2026-12-03): done is the
   *  `**Complete**` lane. `x`/`gt` and the detail panel still toggle. */
  const showChecks = $derived(showCheckboxes(board));

  interface CardVM {
    key: string;
    card: KanbanCard;
    view: CardView;
    html: string;
    /** The issue note this card stands for (project boards). */
    issue: Issue | null;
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
  /** The card in the hand or being typed in: it keeps its key while somebody
   *  else changes its text, so the drag or the field is not torn down. */
  let held: { key: string; at: () => number | null; renamed: boolean } | null = null;
  let rekey = $state(0);
  function release(): void {
    const h = held;
    held = null;
    if (h?.renamed) rekey++;
  }
  function holdKey(b: KanbanBoard, keys: string[][]): void {
    const at = held?.at();
    if (!held || at == null) return;
    for (const l of b.lanes)
      for (const c of l.cards)
        if (c.start === at && keys[l.index][c.index] !== held.key && !keys.some((ks) => ks.includes(held!.key))) {
          keys[l.index][c.index] = held.key;
          held.renamed = true;
        }
  }
  const lanesVM = $derived.by((): LaneVM[] => {
    void rekey;
    const keys = keysOf(board);
    holdKey(board, keys.cards);
    // A registry change re-renders every card (the memo is per registry).
    const sk = statusList === undefined ? '' : JSON.stringify(statusList);
    const prev = cardHTML;
    const next = new Map<string, string>();
    const html = (md: string): string => {
      const k = sk + '\u0000' + md;
      let h = next.get(k) ?? prev.get(k);
      if (h === undefined) h = withBook(() => renderMarkdown(md));
      next.set(k, h);
      return h;
    };
    const vm = board.lanes.map((lane, li) => ({
      key: keys.lanes[li],
      lane,
      total: lane.cards.length,
      cards: lane.cards.flatMap((card, ci) => {
        if (needle && !card.text.toLowerCase().includes(needle)) return [];
        const issue = project ? project.issueOf(card.text) : null;
        const view = cardView(issue ? withIssueTokens(card.text, issue) : card.text, card.checked, today);
        if (!dueMatch(view, card.checked)) return [];
        return [{ key: keys.cards[li][ci], card, view, html: html(shown(view)), issue }];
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
  const lockedMsg = $derived(reading ? tk.flash.readingLocked : tk.flash.readOnly);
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
    const b = parse(doc.read());
    const op = build(b);
    if (!op) return null;
    const l = statusList;
    const edits = withBook(() => planKanban(b, op, l ? { task_statuses: [...l] } : {}));
    if (edits.length) {
      doc.apply(edits);
      docSteps++;
    }
    return b;
  }

  // `u` / `⌃r` on a project board (keymap history.undo): issue moves
  // across lanes are executor changesets, not steps of the note's undo
  // history, so the board keeps them in order with its own gestures. A
  // changeset is undone when no board gesture came after it; else the
  // CRDT undo runs (and a changeset behind it comes next).
  let docSteps = 0;
  let moves: Array<{ cs: string; at: number }> = [];
  function undo(): void {
    live?.forget();
    const top = moves[moves.length - 1];
    if (top && top.at >= docSteps && project) {
      moves = moves.slice(0, -1);
      void project.revert(top.cs);
      return;
    }
    doc.undo?.();
    docSteps = Math.max(0, docSteps - 1);
  }
  function redo(): void {
    doc.redo?.();
    docSteps++;
  }

  function findByKey(b: KanbanBoard, key: string): KanbanCard | null {
    const keys = keysOf(b);
    for (let li = 0; li < b.lanes.length; li++) {
      const ci = keys.cards[li].indexOf(key);
      if (ci >= 0) return b.lanes[li].cards[ci];
    }
    return null;
  }
  /** The card itself while its text lives, else (it was moved) by its key. */
  function findCard(b: KanbanBoard, at: number | null, key: string): KanbanCard | null {
    return (at == null ? null : b.lanes.flatMap((l) => l.cards).find((c) => c.start === at)) ?? findByKey(b, key);
  }
  function keyAt(lane: number, index: number): string | null {
    const b = parse(doc.read());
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
    if (filtering) flash(tk.flash.clearFilter);
    return !filtering;
  }

  function moveCurrent(toLane: number, toIndex: number): void {
    const vm = lanesVM[cur.lane]?.cards[cur.card];
    if (!vm || !needsNoFilter()) return;
    const key = vm.key;
    if (project && vm.issue && toLane !== vm.card.lane) {
      void projectMove(vm, toLane, toIndex);
      focusKey = key;
      cursor = { lane: toLane, card: toIndex };
      return;
    }
    exec((b) => {
      const c = findByKey(b, key);
      return c ? { type: 'moveCard', lane: c.lane, card: c.index, toLane, toIndex } : null;
    }, true);
    noteMove(key);
    focusKey = key;
    cursor = { lane: toLane, card: toIndex };
  }

  function noteMove(key: string): void {
    const b = parse(doc.read());
    const c = live && findByKey(b, key);
    if (c) live?.moved(b, c);
  }

  // ---- the others on this board (lib/kanban/board-live.svelte.ts, lazy) --------
  let live = $state.raw<BoardLive | null>(null);
  $effect(() => {
    const pv = provider;
    const el = root;
    if (!pv || !el) return;
    let mine: BoardLive | null = null;
    let gone = false;
    void import('../../lib/kanban/board-live.svelte.ts').then(
      (m) => {
        if (gone) return;
        live = mine = new m.BoardLive(pv, { root: () => el, board: () => board, lanes: () => lanesVM, on: onCard, drag: () => (drag?.kind === 'card' ? { key: drag.key, ...dropAt } : null), say: flash });
      },
      () => {}, // an old tab: the board works without it
    );
    return () => {
      gone = true;
      live = null;
      mine?.destroy();
    };
  });
  function onCard(): { key: string; edit: boolean } | null {
    if (editing?.kind === 'card') return { key: editing.key, edit: true };
    if (issueDetail) return { key: issueDetail.key, edit: true };
    const d = detailCard?.card;
    const key = d ? lanesVM[d.lane]?.cards.find((c) => c.card.start === d.start)?.key : lanesVM[cur.lane]?.cards[cur.card]?.key;
    return key ? { key, edit: !!d } : null;
  }

  // ---- project boards: issue.move / issue.create through the executor ----------
  /** The key a dropped issue card waits for (the executor's move reaches
   *  this board through the CRDT; the ghost lands on it then). */
  let awaitLand: { key: string; t: ReturnType<typeof setTimeout> } | null = null;
  async function projectMove(vm: CardVM, toLane: number, toIndex: number): Promise<boolean> {
    if (!movable) {
      flash(lockedMsg);
      return false;
    }
    const lane = board.lanes[toLane];
    if (!project || !lane) return false;
    const { liveCardAddr } = await import('../../lib/ops/board.ts');
    const addr = liveCardAddr(doc.read(), vm.card.lane, vm.card.index);
    if (!addr) return false;
    const { at: _at, ...wire } = addr;
    const err = await project.move(wire, lane.title, toLane, toIndex);
    if (err) flash(err);
    else if (project.lastChangeset) moves = [...moves, { cs: project.lastChangeset, at: docSteps }];
    return !err;
  }
  $effect(() => {
    void text;
    const a = awaitLand;
    if (!a) return;
    void tick().then(() => {
      const el = root?.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(a.key)}"]`);
      if (!el || awaitLand !== a) return;
      clearTimeout(a.t);
      awaitLand = null;
      land(el);
    });
  });

  function toggle(vm: CardVM): void {
    exec((b) => {
      const c = findByKey(b, vm.key);
      return c ? { type: 'toggleCard', lane: c.lane, card: c.index } : null;
    }, true);
    // The raw (and so the key) changed: refocus by position.
    focusAfter(vm.card.lane, vm.card.index);
  }

  /** E16 (§12): `x` / `gt` advance the card's next task; no tasks: toggle.
   *  `X` (§9.2) cancels it. The task logic is a lazy chunk. */
  async function cardTask(vm: CardVM, how: 'advance' | 'cancel'): Promise<void> {
    const m = await import('../../lib/kanban/card-tasks.ts');
    const rest = m.cardTaskRest(vm.view.rest, how, statusSet, statusList ?? []);
    if (rest == null) return how === 'advance' ? toggle(vm) : flash(tk.board.noTask);
    editRest(vm, rest);
  }
  function editRest(vm: CardVM, rest: string): void {
    exec((b) => {
      const c = findByKey(b, vm.key);
      return c ? { type: 'editCard', lane: c.lane, card: c.index, text: withRest(c.text, rest) } : null;
    }, true);
    focusAfter(vm.card.lane, vm.card.index);
  }
  // `m` (Reading) / `m m` (Edit): the flow-aware "mover para" picker (§4.3).
  // `m` (Reading) / `m m` (Edit): the flow-aware "mover para" picker (§4.3), lazy.
  let Picker = $state<typeof import('./BoardPicker.svelte').default | null>(null);
  let pickFor = $state<{ key: string; lane: number } | null>(null);
  async function openPick(vm: CardVM): Promise<void> {
    Picker ??= (await import('./BoardPicker.svelte')).default;
    pickFor = { key: vm.key, lane: vm.card.lane };
  }
  function picked(to: number): void {
    const p = pickFor;
    pickFor = null;
    root?.focus({ preventScroll: true });
    const ci = p ? (lanesVM[p.lane]?.cards.findIndex((c) => c.key === p.key) ?? -1) : -1;
    if (!p || to < 0 || ci < 0) return;
    cursor = { lane: p.lane, card: ci };
    moveCurrent(to, 0);
  }

  // ---- task statuses on cards (SPEC-PROJECTS §2.3) --------------------------
  /** A card whose marker is not a plain `[ ]` / `[x]` shows its status
   *  (even with the plain checkbox hidden). */
  function fancyStatus(c: KanbanCard): boolean {
    const on = c.hasCheckbox && (!!c.checkMod || !(c.checkChar === ' ' || c.checkChar === 'x' || c.checkChar === 'X'));
    if (on) ensureStatusStyles();
    return on;
  }
  function statusOf(c: KanbanCard) {
    return statusSet.of(c.checkChar);
  }
  function setCardStatus(vm: CardVM, change: { cycle?: boolean; symbol?: string; modifier?: string }): void {
    exec((b) => {
      const c = findByKey(b, vm.key);
      return c ? { type: 'setCardStatus', lane: c.lane, card: c.index, change } : null;
    }, true);
    focusAfter(vm.card.lane, vm.card.index);
  }
  async function pickCardStatus(vm: CardVM, x: number, y: number, el: HTMLElement | null): Promise<void> {
    if (!movable) return flash(lockedMsg);
    const { openStatusPicker } = await import('../../lib/status-picker.ts');
    const change = await openStatusPicker({ x, y, set: statusSet, current: { symbol: vm.card.hasCheckbox ? vm.card.checkChar : ' ', modifier: vm.card.checkMod }, returnFocus: el });
    if (change) setCardStatus(vm, change);
  }
  let stPress: ReturnType<typeof setTimeout> | null = null;
  function stPointerDown(e: PointerEvent, vm: CardVM): void {
    e.stopPropagation(); // not a card drag
    if (e.pointerType === 'mouse') return;
    const el = e.currentTarget as HTMLElement;
    stPress = setTimeout(() => {
      stPress = null;
      el.dataset.long = '1';
      void pickCardStatus(vm, e.clientX, e.clientY, el);
    }, 500);
  }
  function stPointerUp(): void {
    if (stPress) clearTimeout(stPress);
    stPress = null;
  }
  function stClick(e: MouseEvent, vm: CardVM): void {
    const el = e.currentTarget as HTMLElement;
    e.stopPropagation();
    if (el.dataset.long) {
      delete el.dataset.long;
      return;
    }
    if (!movable) return flash(lockedMsg);
    if (statusOf(vm.card).type === 'NON_TASK') void pickCardStatus(vm, e.clientX, e.clientY, el);
    else setCardStatus(vm, { cycle: true });
  }
  function stContext(e: MouseEvent, vm: CardVM): void {
    e.preventDefault();
    e.stopPropagation();
    void pickCardStatus(vm, e.clientX, e.clientY, e.currentTarget as HTMLElement);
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
  let calMode = $state<'month' | 'week' | 'day'>('month');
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
    if (edits.length) {
      doc.apply(edits);
      docSteps++;
    }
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

  // ---- project boards: the issue detail panel (lazy) ------------------------------
  let IssueDetail = $state<Component<any> | null>(null);
  let issueDetail = $state<{ issue: Issue; lane: string; key: string } | null>(null);
  function openIssueDetail(vm: CardVM): void {
    if (!vm.issue) return;
    focusKey = vm.key;
    issueDetail = { issue: vm.issue, lane: board.lanes[vm.card.lane]?.title ?? '', key: vm.key };
    if (!IssueDetail) void import('../projects/IssueCardDetail.svelte').then((m) => (IssueDetail = m.default as Component<any>));
  }
  function closeIssueDetail(): void {
    issueDetail = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  // ---- card detail panel (lazy) -----------------------------------------------
  let Detail = $state<Component<any> | null>(null);
  let detail = $state<{ anchor: () => number | null; key: string; focus: 'title' | 'due'; seq: number } | null>(null);
  let detailSeq = 0;
  function openDetail(vm: CardVM, focus: 'title' | 'due' = 'title'): void {
    focusKey = vm.key;
    // LUMI-235: a card that is only a link / embed of a note opens that
    // note in the floating panel (SPEC-QUADRO-VIVO §11), not the card sheet.
    if (focus === 'title' && !vm.issue && linkOnlyTarget(vm.card.text)) {
      const it = panelCardItem(vm);
      if (it) {
        panel.source = panelSource;
        panel.show(it);
        return;
      }
    }
    detail = { anchor: followCard(doc, vm.card.start), key: vm.key, focus, seq: ++detailSeq };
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
  /** The card a panel shows: followed by its sticky start anchor, else its key. */
  function locateCard(anchor: () => number | null, key: string): { card: KanbanCard; lane: KanbanLane; view: CardView } | null {
    const b = board;
    const at = anchor();
    for (const l of b.lanes) {
      for (const c of l.cards) if (c.start === at) return { card: c, lane: l, view: cardView(c.text, c.checked, today) };
    }
    const c = findByKey(b, key);
    return c ? { card: c, lane: b.lanes[c.lane], view: cardView(c.text, c.checked, today) } : null;
  }
  const detailCard = $derived(detail ? locateCard(detail.anchor, detail.key) : null);
  $effect(() => {
    // Deleted (here or remotely): the panel closes.
    if (detail && !detailCard) detail = null;
  });
  type CardOp = (build: (c: KanbanCard) => KanbanOp) => void;
  function cardOp(anchor: () => number | null, key: string, build: (c: KanbanCard) => KanbanOp, gesture = false): void {
    const at = anchor();
    exec((b) => {
      const c = findCard(b, at, key);
      return c ? build(c) : null;
    }, gesture);
  }
  const detailOp: CardOp = (build) => {
    const d = detail;
    if (d) cardOp(d.anchor, d.key, build);
  };
  /** The detail's handlers, bound to one card (the pane's panel or the floating one). */
  function handlersFor(detailOp: CardOp, closeDetail: () => void) {
    return {
    onedit: (t: string) => detailOp((c) => ({ type: 'editCard', lane: c.lane, card: c.index, text: t })),
    onmeta: (m: MetaArgs) => {
      const { dates, ...rest } = m;
      if (rest.set || rest.tags || rest.assignees) detailOp((c) => ({ type: 'setMeta', lane: c.lane, card: c.index, ...rest }));
      for (const [field, value] of Object.entries(dates ?? {})) detailOp((c) => ({ type: 'setDate', lane: c.lane, card: c.index, field, value: value ?? null }));
    },
    ontoggle: () => detailOp((c) => ({ type: 'toggleCard', lane: c.lane, card: c.index })),
    onarchive: () => {
      detailOp((c) => ({ type: 'archiveCard', lane: c.lane, card: c.index }));
      flash(tk.flash.archived);
      closeDetail();
    },
    ondelete: () => {
      detailOp((c) => ({ type: 'deleteCard', lane: c.lane, card: c.index }));
      flash(tk.flash.deleted);
      closeDetail();
    },
    };
  }
  const detailHandlers = handlersFor(detailOp, closeDetail);

  // ---- the floating side panel (SPEC-NAVEGACAO §4) ------------------------------------
  // `Ctrl-w P` shows the card under the cursor in the window's one panel;
  // it follows the cursor and edits through the same card ops as the
  // board's own detail (one op, one undo step).
  function panelCardItem(vm: CardVM | undefined | null): PanelItem | null {
    if (!vm || vm.issue) return null;
    const key = vm.key;
    const anchor = followCard(doc, vm.card.start);
    // The panel is its own editing surface (like the issue panel): its
    // explicit edits are gestures, allowed while the board reads.
    const op: CardOp = (build) => cardOp(anchor, key, build, true);
    const handlers = handlersFor(op, () => panel.close());
    return {
      vault: vaultID ?? '',
      noteID: '',
      path: '',
      title: vm.view.title,
      card: {
        key,
        props: () => {
          const c = locateCard(anchor, key);
          if (!c) return null;
          return {
            view: c.view,
            text: c.card.text,
            checked: c.card.checked,
            showCheck: showChecks,
            lane: c.lane.title,
            editable: movable,
            today,
            focus: null,
            embedded: true,
            statuses: statusList,
            ...handlers,
            onpromote: onpromote ? () => void promoteCard(c.card) : undefined,
            onclose: () => panel.close(),
            onlink,
            vaultID,
            boardPath,
            bookNotes,
            linkFor,
          };
        },
      },
    };
  }
  async function promoteCard(c: KanbanCard): Promise<void> {
    const err = await onpromote?.({ lane: c.lane, index: c.index, text: c.text });
    flash(err || tk.flash.promoted);
  }
  const panelSource = {
    current: () => panelCardItem(lanesVM[cur.lane]?.cards[cur.card]),
    focusBack: () => void tick().then(() => root?.focus({ preventScroll: true })),
  };
  // The panel previews the selection: it follows the cursor.
  $effect(() => {
    const k = lanesVM[cur.lane]?.cards[cur.card]?.key;
    untrack(() => {
      if (!k || !panel.item?.card || panel.source !== panelSource) return;
      panel.follow(panelCardItem(lanesVM[cur.lane]?.cards[cur.card]));
    });
  });
  onDestroy(() => {
    if (panel.source !== panelSource) return;
    panel.source = null;
    panel.close();
  });
  // The board makes room for the panel (LUMI-250, SPEC-QUADRO-VIVO §11): its
  // viewport insets by the panel's width instead of being covered, and the
  // focused card scrolls into view (`nearest`).
  let inset = $state(0);
  $effect(() => {
    const open = panel.open && !!panel.item?.card && panel.source === panelSource;
    void panel.shownWidth;
    void panel.dock;
    untrack(() => {
      if (!open) return void (inset = 0);
      void tick().then(() => {
        const pr = document.querySelector('[data-testid="side-panel"]')?.getBoundingClientRect();
        const me = scroller?.getBoundingClientRect();
        if (!pr || !me || pr.width > me.width * 0.9) return void (inset = 0);
        inset = panel.dock === 'left' ? Math.max(0, pr.right - me.left + 24) : Math.max(0, me.right - pr.left + 24);
        setTimeout(() => root?.querySelector<HTMLElement>('.kb-card.focused')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }), 60);
      });
    });
  });

  // A card deleted or moved away from under the panel closes it.
  $effect(() => {
    const pi = panel.item;
    if (!pi?.card || panel.source !== panelSource) return;
    if (!pi.card.props()) untrack(() => panel.close());
  });
  async function promote(): Promise<void> {
    const c = detailCard?.card;
    if (!c || !onpromote) return;
    const err = await onpromote({ lane: c.lane, index: c.index, text: c.text });
    if (err) flash(err);
    else flash(tk.flash.promoted);
  }

  // ---- inline editing ---------------------------------------------------------
  type Editing =
    | { kind: 'card'; key: string; anchor: () => number | null; base: string; lane: number; draft: string }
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
    const anchor = followCard(doc, vm.card.start);
    held = { key: vm.key, at: anchor, renamed: false };
    editing = { kind: 'card', key: vm.key, anchor, base: vm.card.text, lane: vm.card.lane, draft: vm.card.text };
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
      release();
      if (!draft.trim()) return;
      const at = e.anchor();
      let over = false;
      let lane = -1;
      let index = -1;
      exec((b) => {
        const c = findCard(b, at, e.key);
        if (!c) return null;
        lane = c.lane;
        index = c.index;
        const text = mergeText(e.base, draft, c.text);
        over = text === null;
        return { type: 'editCard', lane: c.lane, card: c.index, text: text ?? draft };
      });
      if (lane >= 0) focusAfter(lane, index);
      if (over) flash(tpr.edited.over);
      if (lane < 0 && draft !== e.base && editable) {
        // The card is gone; what was typed is not.
        exec((b) => (b.lanes.length ? { type: 'addCard', lane: Math.min(e.lane, b.lanes.length - 1), index: 0, text: draft } : null));
        flash(tpr.edited.gone);
      }
    } else if (e.kind === 'new' && project) {
      // A project board: the card IS a new issue note (issue.create puts
      // the card exactly where it was typed).
      if (!draft.trim()) return;
      const l = laneByAnchor(parse(doc.read()), e.laneAnchor, e.lane);
      if (!l) return;
      const at = Math.min(e.index, l.cards.length);
      flash(tk.flash.creatingIssue);
      void project.add(l.title, at, draft.trim()).then((err) => {
        if (err) flash(err);
        else flash(tk.flash.issueCreated);
      });
      if (keepOpen) {
        refocusing = true;
        editing = { kind: 'new', lane: l.index, laneAnchor: doc.anchor(l.start), index: at + 1, draft: '' };
        void tick().then(() => {
          root?.querySelector<HTMLTextAreaElement>('.kb-card-new .kb-edit')?.focus();
          refocusing = false;
        });
        return;
      }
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
        focusAfter(li, Math.min(e.index, (parse(doc.read()).lanes[li]?.cards.length ?? 1) - 1));
        if (keepOpen) {
          const l = parse(doc.read()).lanes[li];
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
  // The card went away under the field: what was typed is kept, now.
  $effect(() => {
    const b = board;
    untrack(() => {
      if (editing?.kind === 'card' && !findCard(b, editing.anchor(), editing.key)) commitEdit(false);
    });
  });
  function cancelEdit(): void {
    release();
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
    flash(tk.flash.laneDeleted);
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
    if (n !== null && (!Number.isFinite(n) || n < 1)) return flash(tk.flash.badLimit);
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
  const epicName = (e: string) => e.replace(/^\[([^\]]+)\]\(.*\)$/, '$1').replace(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/, (_m, a, b) => b ?? a).split('/').pop()!.replace(/\.md$/, '');
  /** Project board cards that are not issues yet. */
  const legacyCards = $derived(project ? nonIssueCards(board.lanes.flatMap((l) => l.cards), project.boardPath, project.issues) : []);
  async function convertCards(): Promise<void> {
    boardMenu = false;
    if (!project || !legacyCards.length) return;
    const { liveCardAddr } = await import('../../lib/ops/board.ts');
    const t = doc.read();
    const addrs = legacyCards.flatMap((c) => {
      const a = liveCardAddr(t, c.lane, c.index);
      if (!a) return [];
      const { at: _at, ...wire } = a;
      return [wire as Record<string, unknown>];
    });
    flash(plural(tk.flash.converting, addrs.length));
    const err = await project.promote(addrs);
    flash(err ?? plural(tk.flash.converted, addrs.length));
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
  const WRITES = new Set(['moveCard', 'toggle', 'advance', 'cancel', 'delete', 'moveLane', 'undo', 'redo']);

  function onkeydown(e: KeyboardEvent): void {
    if (e.target !== root || editing) return;
    if (confirmKey) {
      if (e.repeat) return e.preventDefault(); // held from before: no answer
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
    // Project boards: `g p` opens the project; `o` (Reading) opens the
    // focused issue (else its first link) beside; Enter opens the issue.
    if (project) {
      const fv = lanesVM[cur.lane]?.cards[cur.card];
      if (keys.pending === 'g' && e.key === 'p' && !e.ctrlKey && !e.metaKey) {
        keys.reset();
        pending = null;
        e.preventDefault();
        onproject?.();
        return;
      }
      if (!keys.pending && reading && e.key === 'o' && !e.metaKey && !e.ctrlKey && fv?.issue && onissue) {
        e.preventDefault();
        onissue(fv.issue.path, true);
        return;
      }
      if (!keys.pending && e.key === 'Enter' && !e.metaKey && !e.ctrlKey && fv?.issue) {
        e.preventDefault();
        // ⏎ opens the issue note (keymap: board `<CR>` with state project =
        // link.follow); the card morphs into the note's header. Its
        // details panel opens with a click or `md`.
        if (onissue) onissue(fv.issue.path, false, root?.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(fv.key)}"] .kb-card-body`) ?? null);
        else openIssueDetail(fv);
        return;
      }
    } else if (reading && e.key === 'o' && !keys.pending && !e.metaKey && !e.ctrlKey) {
      const a = root?.querySelector<HTMLAnchorElement>('[aria-current="true"] .kb-card-body a[href]');
      if (a && onlink) {
        e.preventDefault();
        onlink(a.getAttribute('href') ?? '', new MouseEvent('click', { metaKey: true, ctrlKey: true }));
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
    // Flow boards: j/k walk a step's stacked lanes, J/K cross past the edge (§12).
    if (flowOn && fv && flowState && 'place' in flowState && !keys.pending && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const x = fv.crossStack(flowState, board.lanes, cur, e, (i) => lanesVM[i]?.cards.length ?? 0);
      if (x && (!x.move || (cur.card >= 0 && movable))) {
        e.preventDefault();
        if (x.move && e.repeat) return;
        if (x.move) moveCurrent(x.lane, x.index);
        else setCursor({ lane: x.lane, card: x.index });
        return;
      }
    }
    // Board Reading: `m` picks a lane (BR), `u` / `X` / `x` write (E8 amended).
    if (reading && e.key === 'm' && !keys.pending && !e.metaKey && !e.ctrlKey && cur.card >= 0) {
      const vm0 = lanesVM[cur.lane]?.cards[cur.card];
      if (vm0 && movable) {
        e.preventDefault();
        void openPick(vm0);
        return;
      }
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
    // E17: K moves the focused card up when it can, else it is the hover card.
    if (reading && e.key === 'K' && (cur.card < 0 || !movable)) return;
    if (reading && !['cursor', 'filter', 'escape', 'moveCard', 'toggle', 'advance', 'cancel', 'pick', 'undo', 'redo'].includes(a.kind)) return;
    // Held, a key moves the cursor on; it writes once per press.
    if (e.repeat && WRITES.has(a.kind)) return e.preventDefault();
    const vm = lanesVM[cur.lane]?.cards[cur.card];
    switch (a.kind) {
      case 'cursor':
        setCursor(a.cursor);
        break;
      case 'moveCard': {
        const fk = e.key === 'H' || (e.shiftKey && e.key === 'ArrowLeft') ? 'H' : e.key === 'L' || (e.shiftKey && e.key === 'ArrowRight') ? 'L' : null;
        if (flowOn && fk && a.toLane !== cur.lane && movable && flowMove(fk)) break;
        moveCurrent(a.toLane, a.toIndex);
        break;
      }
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
        if (vm?.issue && project) openIssueDetail(vm);
        else if (vm) openDetail(vm, 'due');
        break;
      case 'status': {
        const el = vm ? root?.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(vm.key)}"]`) : null;
        const r = el?.getBoundingClientRect();
        if (vm) void pickCardStatus(vm, r ? r.left + 12 : 40, r ? r.top + 28 : 40, el ?? null);
        break;
      }
      case 'toggle':
        if (vm && movable) toggle(vm);
        else if (!movable) flash(lockedMsg);
        break;
      case 'advance':
        if (vm && movable) void cardTask(vm, 'advance');
        else if (!movable) flash(lockedMsg);
        break;
      case 'cancel':
        if (vm && movable) void cardTask(vm, 'cancel');
        else if (!movable) flash(lockedMsg);
        break;
      case 'pick':
        if (vm && movable) void openPick(vm);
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
        if (editable || movable) undo();
        else flash(lockedMsg);
        break;
      case 'redo':
        if (editable || movable) redo();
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

  // ---- drag and drop (pointer events; ghost off the render path) -----------
  //
  // #21 (owner, 2026-12-02: "ele trava"): a drag must always end. The
  // press is default-prevented (no selection, no native drag; `dragstart`
  // is cancelled too) and the root captures the pointer once the drag
  // starts; pointerup, pointercancel, lostpointercapture, window blur, a
  // hidden tab and Esc all end it; a move with no button down ends it as
  // a drop (the release we missed); every listener hangs off one
  // AbortController.
  //
  // Batch 12-03 (owner: "o drag e drop do web não está muito bom, o
  // efeito, a responsividade"):
  //   - the ghost is a plain element (a clone of the card, chips and
  //     all), never Svelte state: pointermove only stores the point and
  //     one rAF writes `translate3d` on it, reads before writes, so a
  //     move re-renders nothing and forces no layout. Its lift (scale
  //     1.03, lean ≤ 2° by velocity, --elev-3) lives on an inner layer
  //     whose origin is the grab point, so it tracks the pointer 1:1
  //     (the old ghost scaled/rotated its own translation and drifted
  //     tens of px away from the pointer);
  //   - Svelte re-renders only when the slot changes, and only the lanes
  //     whose list changed; the slot moves once the ghost's centre passes
  //     a sibling's resting midpoint by HYSTERESIS px (lib/kanban/drag.ts),
  //     and siblings make room in ≤ 180 ms;
  //   - the drop commits at once (one card.move, unchanged), then the
  //     ghost lands on the real card's box in ≤ 200 ms and hands over
  //     to it in one frame (the card is hidden until then: no flash);
  //     a cancel flies back the same way;
  //   - 4 px start threshold (mouse, pen), a 200 ms long press on touch
  //     (cards keep touch scrolling); edge auto-scroll in px/s, deeper is
  //     faster, both axes.
  interface Drag {
    kind: 'card' | 'lane';
    key: string;
    w: number;
    h: number;
  }
  interface Press {
    kind: 'card' | 'lane';
    key: string;
    lane: number;
    index: number;
    x0: number;
    y0: number;
    el: HTMLElement;
    pointerId: number;
    touch: boolean;
    /** Dragging allowed (movable, no filter); else a click. */
    canDrag: boolean;
    vm: CardVM | null;
    timer: ReturnType<typeof setTimeout> | null;
  }
  /** Set once at lift (the card leaves its list, the placeholder shows). */
  let drag = $state<Drag | null>(null);
  /** The drop slot (lane, index in the lane without the dragged item). */
  let dropAt = $state({ lane: 0, index: 0 });
  let press: Press | null = null;
  let dragAbort: AbortController | null = null;
  let frameRaf = 0;
  let lastFrame = 0;
  /** Latest pointer (viewport px); the ghost follows it once per frame. */
  const pt = { x: 0, y: 0 };
  let leanX = 0;
  let lean = 0;
  /** Lean only in "completo" motion (soft and reduced keep it upright). */
  let leanOn = false;
  const scrollAcc = { x: 0, y: 0 };
  /** The ghost: an outer layer that only translates, an inner one that lifts. */
  let gWrap: HTMLElement | null = null;
  let gCard: HTMLElement | null = null;
  /** Grab offset inside the card, and the ghost's containing-block origin. */
  let gox = 0;
  let goy = 0;
  let gOrigin = { x: 0, y: 0 };
  let landing: (() => void) | null = null;
  const PH = '\u0000placeholder';
  /** Siblings make room on snappy, compressed to 180 ms while dragging. */
  const DRAG_FLIP_MS = 180;
  const LAND_MS = 200;

  function isInteractive(t: EventTarget | null): boolean {
    return !!(t as HTMLElement | null)?.closest?.('input, textarea, button, a, select, label, [contenteditable="true"], .md-embed-head');
  }

  function listen(p: Press): void {
    stopListening();
    settleLanding();
    press = p;
    pt.x = p.x0;
    pt.y = p.y0;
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
    root?.addEventListener('scroll', invalidateGeo, { signal: ac.signal, capture: true, passive: true });
    window.addEventListener('resize', invalidateGeo, o);
    if (p.touch && p.canDrag) p.timer = setTimeout(() => press === p && !drag && lift(p), LONG_PRESS_MS);
  }
  function stopListening(): void {
    dragAbort?.abort();
    dragAbort = null;
    if (press?.timer) clearTimeout(press.timer);
    if (frameRaf) cancelAnimationFrame(frameRaf);
    frameRaf = 0;
  }
  $effect(() => () => {
    stopListening();
    press = null;
    settleLanding();
    removeGhost();
  });
  // A touch drag owns the finger: no page scroll under it (the card's
  // touch-action keeps panning possible until the long press fires).
  $effect(() => {
    const el = root;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (drag && e.cancelable) e.preventDefault();
    };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  });

  function onCardPointerDown(e: PointerEvent, vm: CardVM, lane: number, index: number): void {
    if (e.button !== 0 || editing || isInteractive(e.target)) return;
    // No text selection, no native drag of what is under the press.
    e.preventDefault();
    root?.focus({ preventScroll: true });
    setCursor({ lane, card: index });
    listen({ kind: 'card', key: vm.key, lane, index, x0: e.clientX, y0: e.clientY, el: e.currentTarget as HTMLElement, pointerId: e.pointerId, touch: e.pointerType === 'touch', canDrag: movable && !filtering, vm, timer: null });
  }
  function onLanePointerDown(e: PointerEvent, l: LaneVM, lane: number): void {
    if (e.button !== 0 || editing || isInteractive(e.target)) return;
    e.preventDefault();
    root?.focus({ preventScroll: true });
    setCursor({ lane, card: cur.lane === lane ? cur.card : 0 });
    if (!editable || filtering) return;
    const el = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-lane-index]')!;
    listen({ kind: 'lane', key: l.key, lane, index: lane, x0: e.clientX, y0: e.clientY, el, pointerId: e.pointerId, touch: e.pointerType === 'touch', canDrag: true, vm: null, timer: null });
  }

  /** The press becomes a drag: build the ghost, lift the item out. */
  function lift(p: Press): void {
    if (!root) return;
    if (p.timer) clearTimeout(p.timer);
    p.timer = null;
    // Layout size (a pressed card is scaled by :active); position from
    // the box centre, so the scale does not shift the grab point.
    const r = p.el.getBoundingClientRect();
    const w = p.el.offsetWidth || r.width;
    const h = p.el.offsetHeight || r.height;
    const left = r.left + (r.width - w) / 2;
    const top = r.top + (r.height - h) / 2;
    gox = p.x0 - left;
    goy = p.y0 - top;
    makeGhost(p.el, p.kind, w, h);
    if (p.vm) held = { key: p.key, at: followCard(doc, p.vm.card.start), renamed: false };
    drag = { kind: p.kind, key: p.key, w, h };
    dropAt = { lane: p.lane, index: p.index };
    geo = null;
    leanX = pt.x;
    lean = 0;
    leanOn = motionLevel() === 'full';
    scrollAcc.x = scrollAcc.y = 0;
    lastFrame = 0;
    try {
      root.setPointerCapture(p.pointerId);
    } catch {
      /* the pointer is gone: the next event ends the drag */
    }
    if (p.touch) navigator.vibrate?.(8);
    schedule();
  }

  function makeGhost(src: HTMLElement, kind: 'card' | 'lane', w: number, h: number): void {
    removeGhost();
    const wrap = document.createElement('div');
    wrap.className = 'kb-ghost';
    wrap.dataset.testid = 'kanban-ghost';
    wrap.setAttribute('aria-hidden', 'true');
    const card = src.cloneNode(true) as HTMLElement;
    for (const a of ['data-card-key', 'data-card-index', 'data-lane-index', 'data-lane-key', 'aria-current', 'aria-label', 'id']) card.removeAttribute(a);
    for (const n of card.querySelectorAll('[data-testid], [id]')) {
      n.removeAttribute('data-testid');
      n.removeAttribute('id');
    }
    card.classList.remove('open', 'confirm', 'drop-target');
    card.classList.add('kb-ghost-card');
    if (kind === 'lane') card.classList.add('kb-ghost-lane');
    card.style.width = `${w}px`;
    if (kind === 'lane') card.style.maxHeight = `${Math.min(h, 360)}px`;
    card.style.transformOrigin = `${gox}px ${goy}px`;
    wrap.append(card);
    root!.append(wrap);
    // A transformed ancestor (a split pane, a zoom) would make it the
    // fixed box's containing block: measure where (0, 0) really is.
    const o = wrap.getBoundingClientRect();
    gOrigin = { x: o.left, y: o.top };
    gWrap = wrap;
    gCard = card;
    placeGhost();
  }
  function placeGhost(): void {
    if (gWrap) gWrap.style.transform = `translate3d(${pt.x - gox - gOrigin.x}px, ${pt.y - goy - gOrigin.y}px, 0)`;
  }
  function removeGhost(): void {
    gWrap?.remove();
    gWrap = null;
    gCard = null;
  }

  function schedule(): void {
    if (!frameRaf) frameRaf = requestAnimationFrame(frame);
  }

  /** Once per frame: reads (slot, scroll edges) first, then writes
   *  (ghost transform, lean, scroll), so nothing forces a layout. */
  function frame(now: number): void {
    frameRaf = 0;
    const d = drag;
    if (!d || !gWrap || !gCard) return;
    const dt = lastFrame ? Math.min(50, Math.max(1, now - lastFrame)) : 16;
    lastFrame = now;
    const t = dropTarget(pt.x, pt.y, d);
    const v = scrollVelocity(pt.x, pt.y, d, t.lane);
    // Can it still scroll that way? (read before any write)
    const el = v.el;
    const room =
      !!el &&
      ((v.x < 0 && el.scrollLeft > 0) || (v.x > 0 && el.scrollLeft < el.scrollWidth - el.clientWidth - 1) || (v.y < 0 && el.scrollTop > 0) || (v.y > 0 && el.scrollTop < el.scrollHeight - el.clientHeight - 1));
    placeGhost();
    let again = false;
    if (leanOn) {
      const target = tiltFor((pt.x - leanX) / dt);
      lean += (target - lean) * Math.min(1, dt / 70);
      if (Math.abs(lean) < 0.02 && target === 0) lean = 0;
      gCard.style.rotate = `${lean.toFixed(2)}deg`;
      again = lean !== 0;
    }
    leanX = pt.x;
    if (el && room) {
      // Whole pixels per frame, the remainder carried: slow speeds still
      // creep (scroll offsets may round), fast ones stay frame-rate free.
      scrollAcc.x += (v.x * dt) / 1000;
      scrollAcc.y += (v.y * dt) / 1000;
      const sx = Math.trunc(scrollAcc.x);
      const sy = Math.trunc(scrollAcc.y);
      scrollAcc.x -= sx;
      scrollAcc.y -= sy;
      if (sx) el.scrollLeft += sx;
      if (sy) el.scrollTop += sy;
      again = true;
    } else {
      scrollAcc.x = scrollAcc.y = 0;
    }
    if (t.lane !== dropAt.lane || t.index !== dropAt.index) {
      dropAt = t;
      geo = null;
    }
    if (again) schedule();
  }

  /** Drop geometry, measured once and reused every frame until a slot
   *  change, a scroll, a resize or a board change invalidates it: a
   *  frame with no slot change reads no layout at all. Positions are
   *  RESTING ones (layout offsets, the placeholder taken out), so a slot
   *  change cannot feed back into the next one and FLIPs in flight do
   *  not count. */
  interface GeoLane {
    lane: number;
    left: number;
    right: number;
    top: number;
    bottom: number;
    /** Siblings' resting midpoints (viewport y). */
    mids: number[];
    /** The list's box when it scrolls on its own (edge auto-scroll). */
    list: { el: HTMLElement; top: number; bottom: number } | null;
  }
  interface Geo {
    lanes: GeoLane[];
    /** Lane drag: the other lanes' resting centres (viewport x). */
    centres: number[];
    scroller: { left: number; right: number; top: number; bottom: number } | null;
  }
  let geo: Geo | null = null;
  const invalidateGeo = () => (geo = null);

  function measure(d: Drag): Geo {
    const g: Geo = { lanes: [], centres: [], scroller: null };
    if (!root) return g;
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      g.scroller = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }
    const lanes = root.querySelectorAll<HTMLElement>('[data-lane-index]');
    if (d.kind === 'lane') {
      const row = root.querySelector<HTMLElement>('.kb-lanes');
      const ph = root.querySelector<HTMLElement>('.kb-lane-ph');
      if (!row) return g;
      const base = row.getBoundingClientRect().left + row.clientLeft;
      const shift = ph ? ph.offsetWidth + (parseFloat(getComputedStyle(row).columnGap) || 0) : 0;
      for (const el of lanes) {
        if (el.dataset.laneKey === d.key) continue;
        const after = ph && el.offsetLeft > ph.offsetLeft ? shift : 0;
        g.centres.push(base + el.offsetLeft - after + el.offsetWidth / 2);
      }
      return g;
    }
    const rowTop = lanesEl ? lanesEl.getBoundingClientRect().top + lanesEl.clientTop : 0;
    for (const el of lanes) {
      const r = el.getBoundingClientRect();
      const y = rowTop + el.offsetTop;
      const lane: GeoLane = { lane: Number(el.dataset.laneIndex), left: r.left, right: r.right, top: y, bottom: y + el.offsetHeight, mids: [], list: null };
      g.lanes.push(lane);
      const list = el.querySelector<HTMLElement>('.kb-cards');
      if (!list) continue;
      const lr = list.getBoundingClientRect();
      const top = lr.top + list.clientTop - list.scrollTop;
      if (list.scrollHeight > list.clientHeight + 1) lane.list = { el: list, top: lr.top, bottom: lr.bottom };
      const items = list.querySelectorAll<HTMLElement>(':scope > [data-card-key]');
      let phTop = Infinity;
      let phShift = 0;
      for (const c of items)
        if (c.dataset.cardKey === PH) {
          phTop = c.offsetTop;
          phShift = c.offsetHeight + (parseFloat(getComputedStyle(list).rowGap) || 0);
        }
      for (const c of items) {
        const k = c.dataset.cardKey;
        if (k === d.key || k === PH || k === NEW) continue;
        lane.mids.push(top + c.offsetTop - (c.offsetTop > phTop ? phShift : 0) + c.offsetHeight / 2);
      }
    }
    return g;
  }

  /** The drop slot for a pointer at (x, y): the lane under it, then the
   *  slot by the ghost's centre against the siblings' midpoints, with
   *  hysteresis (lib/kanban/drag.ts). */
  function dropTarget(x: number, y: number, d: Drag): { lane: number; index: number } {
    const g = (geo ??= measure(d));
    if (d.kind === 'lane') {
      const index = pickLaneSlot(g.centres, x - gox + d.w / 2, dropAt.index);
      return { lane: index, index };
    }
    const curEl = g.lanes.findIndex((l) => l.lane === dropAt.lane);
    const li = pickStacked(g.lanes, pickLane(g.lanes, x, curEl >= 0 ? curEl : null), y);
    if (li < 0) return dropAt;
    const l = g.lanes[li];
    return { lane: l.lane, index: pickSlot(l.mids, y - goy + d.h / 2, l.lane === dropAt.lane ? dropAt.index : null) };
  }

  let scroller = $state<HTMLElement | null>(null);
  /** Edge auto-scroll (px/s): the target lane's list vertically when it
   *  scrolls, else the board, on both axes. */
  function scrollVelocity(x: number, y: number, d: Drag, lane: number): { el: HTMLElement | null; x: number; y: number } {
    const g = (geo ??= measure(d));
    const list = d.kind === 'card' ? g.lanes.find((l) => l.lane === lane)?.list : null;
    if (list) {
      const vy = edgeVelocity(y, list.top, list.bottom);
      if (vy) return { el: list.el, x: 0, y: vy };
    }
    const s = g.scroller;
    if (!s || !scroller) return { el: null, x: 0, y: 0 };
    return { el: scroller, x: edgeVelocity(x, s.left, s.right), y: d.kind === 'card' ? edgeVelocity(y, s.top, s.bottom) : 0 };
  }

  function onPointerMove(e: PointerEvent): void {
    const p = press;
    if (!p || e.pointerId !== p.pointerId) return;
    // A move with no button down: the release never reached us.
    if (e.pointerType === 'mouse' && e.buttons === 0) {
      pt.x = e.clientX;
      pt.y = e.clientY;
      finishDrag(true);
      return;
    }
    pt.x = e.clientX;
    pt.y = e.clientY;
    if (!drag) {
      const moved = Math.hypot(e.clientX - p.x0, e.clientY - p.y0);
      if (p.touch) {
        // Moving before the long press is a scroll: let the browser have it.
        if (moved > LONG_PRESS_SLOP) {
          stopListening();
          press = null;
        }
        return;
      }
      if (!p.canDrag || moved < DRAG_THRESHOLD) return;
      lift(p);
    }
    e.preventDefault();
    schedule();
  }

  function onPointerUp(e: PointerEvent): void {
    if (!press || e.pointerId !== press.pointerId) return;
    if (drag) {
      pt.x = e.clientX;
      pt.y = e.clientY;
      return finishDrag(true);
    }
    // A press that never became a drag is a click: open the details.
    const p = press;
    stopListening();
    press = null;
    if (p.kind === 'card' && p.vm && project && p.vm.issue && !isInteractive(e.target)) openIssueDetail(p.vm);
    else if (p.kind === 'card' && p.vm && !reading && !isInteractive(e.target)) openDetail(p.vm);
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

  /** An out-of-flow drop waiting for its second drop (policy `confirm`). */
  let dropAsk: DropAsk | null = null;
  function finishDrag(drop: boolean): void {
    const p = press;
    const d = drag;
    // The slot under the last pointer position (not the last frame's).
    const at = drop && d ? dropTarget(pt.x, pt.y, d) : dropAt;
    stopListening();
    press = null;
    drag = null;
    if (p) {
      try {
        if (root?.hasPointerCapture(p.pointerId)) root.releasePointerCapture(p.pointerId);
      } catch {
        /* already released */
      }
    }
    if (!p || !d) return removeGhost();
    const cardAt = held?.at() ?? null;
    const dvm = d.kind === 'card' ? lanesVM.flatMap((l) => l.cards).find((c) => c.key === d.key) : null;
    // Where the card is by now: somebody else may have moved it, or what is above it.
    let home = d.kind === 'card' ? { lane: dvm?.card.lane ?? p.lane, index: dvm?.card.index ?? p.index } : { lane: p.lane, index: p.lane };
    const elsewhere = home.lane !== p.lane ? (board.lanes[home.lane]?.title ?? '') : null;
    const slot = drop && dvm ? (live?.slot({ key: d.key, ...at }) ?? null) : null;
    release();
    if (d.kind === 'card' && !dvm) {
      flash(tpr.moved.gone);
      return removeGhost();
    }
    if (drop && d.kind === 'card' && project && dvm?.issue && at.lane !== home.lane) {
      // A project issue changes lanes: issue.move (card + status, one
      // changeset). The ghost waits over the slot, then lands on the card
      // when the move arrives through the CRDT.
      focusKey = d.key;
      cursor = { lane: at.lane, card: at.index };
      if (awaitLand) clearTimeout(awaitLand.t);
      const wait = { key: d.key, t: setTimeout(() => { if (awaitLand === wait) { awaitLand = null; removeGhost(); } }, 2500) };
      awaitLand = wait;
      live?.dropped(slot);
      void projectMove(dvm, at.lane, at.index).then((ok) => {
        if (!ok) live?.dropped(null);
        if (!ok && awaitLand === wait) {
          clearTimeout(wait.t);
          awaitLand = null;
          const el = root?.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(d.key)}"]`);
          land(el ?? null);
        }
      });
      return;
    }
    if (drop && d.kind === 'card' && at.lane !== home.lane && flowOn && fv && flowState && 'place' in flowState) {
      // A flow board (SPEC-QUADRO-VIVO §4.1): a drag obeys the keys' policy.
      const from = board.lanes[home.lane]?.title ?? '';
      const to = board.lanes[at.lane]?.title ?? '';
      const r = flowDrop(fv.flowOutcome(flowState, from, to), dropAsk, d.key, at.lane, Date.now());
      dropAsk = r.ask;
      if (r.act !== 'move') {
        flash(fv.dropNotice(r.act, from, to));
        refuseShake(root?.querySelector(`[data-lane-index="${at.lane}"]`));
        drop = false;
      } else if (r.offFlow) flash(fv.dropNotice('off', from, to));
    }
    if (drop && d.kind === 'card') {
      let key = d.key;
      if (!(at.lane === home.lane && at.index === home.index)) {
        const moved = exec((b) => {
          const c = findCard(b, cardAt, d.key);
          if (c) key = keysOf(b).cards[c.lane][c.index];
          return c ? { type: 'moveCard', lane: c.lane, card: c.index, toLane: at.lane, toIndex: at.index } : null;
        }, true);
        if (moved) {
          home = at;
          live?.dropped(slot);
          noteMove(key);
          if (elsewhere !== null) flash(fmt(tpr.moved.before, { key: dvm!.view.title, to: elsewhere }));
        }
      }
      focusKey = key;
      cursor = { lane: home.lane, card: home.index };
    } else if (drop) {
      if (at.index !== p.lane && exec(() => ({ type: 'moveLane', lane: p.lane, toIndex: at.index }))) home = at;
      cursor = { lane: home.index, card: 0 };
      focusKey = null;
    }
    // The ghost lands where the item now rests (or flies home on a cancel).
    void tick().then(() => {
      if (!root || !gWrap) return;
      const el =
        d.kind === 'card'
          ? (root.querySelector<HTMLElement>(`[data-lane-index="${home.lane}"] [data-card-index="${home.index}"]`) ?? root.querySelector<HTMLElement>(`[data-card-key="${CSS.escape(d.key)}"]`))
          : root.querySelector<HTMLElement>(`[data-lane-index="${home.index}"]`);
      land(el);
    });
  }

  /** Fly the ghost onto `el` (≤ 200 ms), then hand over in one frame. */
  function land(el: HTMLElement | null): void {
    const wrap = gWrap;
    const card = gCard;
    if (!wrap || !card || !el || !motionAllowed() || typeof wrap.animate !== 'function') return removeGhost();
    el.style.opacity = '0';
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(guard);
      el.style.opacity = '';
      if (gWrap === wrap) removeGhost();
      else wrap.remove();
      if (landing === finish) landing = null;
    };
    landing = finish;
    const guard = setTimeout(finish, LAND_MS + 250);
    // Measure in the next frame: the cursor's scroll-into-view has run.
    requestAnimationFrame(() => {
      if (done) return;
      const r = el.getBoundingClientRect();
      const opts = { duration: LAND_MS, easing: SPRING.snappy.easing, fill: 'forwards' as const };
      const a = wrap.animate([{ transform: wrap.style.transform }, { transform: `translate3d(${r.left - gOrigin.x}px, ${r.top - gOrigin.y}px, 0)` }], opts);
      card.classList.add('landing');
      card.animate(
        [
          { scale: getComputedStyle(card).scale, rotate: card.style.rotate || '0deg', width: card.style.width },
          { scale: '1', rotate: '0deg', width: `${el.offsetWidth}px` },
        ],
        opts,
      );
      a.finished.then(finish, finish);
    });
  }
  function settleLanding(): void {
    landing?.();
  }

  // Display lists with the dragged item lifted out and a placeholder at
  // the target. A lane whose list did not change keeps its object, so a
  // slot change re-renders (and FLIP-measures) only the lanes it touches.
  type Item = CardVM | { key: string; placeholder: true } | { key: string; draft: true };
  type LaneDisplay = LaneVM & { items: Item[]; placeholder?: boolean };
  const NEW = '\u0000new';
  let laneMemo = new Map<string, LaneDisplay>();
  const sameItems = (a: Item[], b: Item[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const PH_ITEM: Item = { key: PH, placeholder: true };
  const NEW_ITEM: Item = { key: NEW, draft: true };
  // ---- the board's flow (SPEC-QUADRO-VIVO §2.2), a lazy chunk -----------------
  let fv = $state<typeof FlowView | null>(null);
  $effect(() => {
    if (flow != null && !fv) void import('../../lib/kanban/flow-view.ts').then((m) => (fv = m));
  });
  const flowState = $derived(flow != null && fv ? fv.flowLayout(flow, board.lanes) : null);
  const flowOn = $derived(!!flowState && 'place' in flowState && !calendarOn);
  /** The flow grid (LUMI-290): stacked rows take their content, the last
   *  row the rest of the visible height; the bottom padding is the return
   *  tracks (NoteFlowArrows: 26 px, 24 px apart, a 24 px label). */
  const flowGrid = (l: { rows: number; arrows: readonly { kind: string }[] }): string => {
    const back = l.arrows.filter((a) => a.kind === 'return').length;
    const tpl = l.rows > 1 ? `repeat(${l.rows - 1}, auto) minmax(0, 1fr)` : 'minmax(0, 1fr)';
    return `--kb-flow-rows: ${l.rows}; --kb-flow-tpl: ${tpl}; --kb-flow-pad: ${back ? 26 + back * 24 + 24 : 20}px`;
  };
  /** While a card is dragged on a flow board: how each lane receives it
   *  (in flow, off flow, refused) — the lanes it cannot reach dim. */
  const laneVerdict = $derived.by((): Map<number, FlowVerdict> | null => {
    const d = drag;
    if (d?.kind !== 'card' || !flowOn || !fv || !flowState || !('place' in flowState)) return null;
    const home = lanesVM.findIndex((l) => l.cards.some((c) => c.key === d.key));
    const from = board.lanes[home]?.title;
    if (from == null) return null;
    const m = new Map<number, FlowVerdict>();
    board.lanes.forEach((l, i) => i !== home && m.set(i, flowVerdict(fv!.flowOutcome(flowState as FlowView.FlowLayout, from, l.title))));
    return m;
  });
  /** Only a dragged column needs them in one row: a card is dropped on the
   *  columns where they stand. */
  const flowPlace = (title: string): string | undefined => (flowState && 'place' in flowState && drag?.kind !== 'lane' ? flowState.place.get(title) : undefined);
  const flowColor = (title: string): string => (fv && flowState && 'place' in flowState ? fv.laneColor(flowState, title, !!board.lanes.find((l) => l.title === title)?.complete) : 'var(--ink-3)');
  let lanesEl = $state<HTMLElement | null>(null);
  /** H / L on a flow board follow the transitions (§4.1); the policy warns,
   *  asks (press again within 2.5 s) or refuses. */
  function flowMove(key: 'H' | 'L'): boolean {
    if (!fv || !flowState || !('place' in flowState)) return false;
    const r = fv.flowKey(flowState, board.lanes, cur.lane, key);
    if (r.to >= 0) moveCurrent(r.to, 0);
    if (r.msg) flash(r.msg);
    return r.handled;
  }

  const displayLanes = $derived.by(() => {
    const d = drag;
    const at = dropAt;
    const ed = editing;
    const memo = new Map<string, LaneDisplay>();
    let lanes: LaneDisplay[] = lanesVM.map((l, li) => {
      let items: Item[] = l.cards;
      if (d?.kind === 'card') {
        items = l.cards.filter((c) => c.key !== d.key);
        if (at.lane === li) items = [...items.slice(0, at.index), PH_ITEM, ...items.slice(at.index)];
      }
      if (ed?.kind === 'new' && ed.lane === li) items = [...items.slice(0, ed.index), NEW_ITEM, ...items.slice(ed.index)];
      const prev = laneMemo.get(l.key);
      const out = prev && prev.lane === l.lane && prev.cards === l.cards && prev.total === l.total && sameItems(prev.items, items) ? prev : { ...l, items };
      memo.set(l.key, out);
      return out;
    });
    laneMemo = memo;
    if (d?.kind === 'lane') {
      const rest = lanes.filter((l) => l.key !== d.key);
      const ph = { key: PH, lane: lanes[0].lane, cards: [], total: 0, items: [], placeholder: true };
      lanes = [...rest.slice(0, at.index), ph, ...rest.slice(at.index)];
    }
    return lanes;
  });
  // Any re-render (a slot change, a remote edit) moves the drop geometry.
  $effect(() => {
    void displayLanes;
    geo = null;
  });
  // Neighbours make room with a spring: glide normally; snappy squeezed
  // into 180 ms while a drag is live (DESIGN-LANGUAGE §7: never lag the hand).
  const glideEase = (t: number) => springEase(SPRING.glide.points, t);
  const snappyEase = (t: number) => springEase(SPRING.snappy.points, t);
  /** FLIP by translation only: svelte/animate's flip also scales by the
   *  size change, which squashed whole lanes whenever a slot entered or
   *  left them. */
  function slide(node: Element, { from, to }: { from: DOMRect; to: DOMRect }, p: { duration: number; easing?: (t: number) => number }): AnimationConfig {
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (!p.duration || (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5)) return { duration: 0 };
    const base = getComputedStyle(node).transform;
    const t0 = base === 'none' ? '' : base;
    return { duration: p.duration, easing: p.easing, css: (_t, u) => `transform: ${t0} translate(${u * dx}px, ${u * dy}px)` };
  }
  const flipOpts = () => (!motionAllowed() ? { duration: 0 } : drag ? { duration: DRAG_FLIP_MS, easing: snappyEase } : { duration: SPRING.glide.ms, easing: glideEase });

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
  aria-label={title ? fmt(tk.board.label, { title }) : tk.board.labelUntitled}
  aria-roledescription={tk.board.roleDescription}
  data-testid="kanban-board"
  onfocusin={() => { panel.source = panelSource; panel.focused = false; }}
  {onkeydown}
  ondragstart={(e) => { if (!(e.target as Element | null)?.closest?.('.kb-card-body a[href]')) e.preventDefault(); }}
>
  <header class="kb-bar">
    <div class="kb-lead">
      {#if title}<span class="kb-title">{title}</span>{/if}
      <span class="kb-meta">{plural(tk.board.lanes, board.lanes.length)} · {plural(tk.board.done, doneCards, { done: doneCards, n: totalCards })}</span>
      {#if status}<span class="kb-live-status" data-testid="kanban-status">{status}</span>{/if}
      {#if pending}<span class="kb-pending" aria-live="polite">{pending}</span>{/if}
      {#if notice}<span class="kb-notice" role="status">{notice}</span>{/if}
      {#if fv && flowState && 'warn' in flowState}<span class="kb-flow-warn" title={flowState.warn} data-testid="kanban-flow-invalid">{fv.invalidLabel()}</span>{/if}
    </div>
    <div class="kb-actions">
      {#if filterOpen || filter}
        <input
          class="kb-filter"
          data-no-draft
          bind:this={filterInput}
          bind:value={filter}
          placeholder={tk.board.filterPlaceholder}
          aria-label={tk.board.filterLabel}
          onkeydown={onFilterKey}
        />
      {:else}
        <button class="ui-btn ghost sm" type="button" onclick={() => { filterOpen = true; void tick().then(() => filterInput?.focus()); }} title={tk.board.filterTitle}>{tk.board.filter}</button>
      {/if}
      <div class="ui-seg kb-due" role="group" aria-label={tk.board.due} data-testid="kanban-due-filter">
        <button type="button" aria-pressed={dueFilter === 'soon'} onclick={() => (dueFilter = dueFilter === 'soon' ? 'all' : 'soon')} title={tk.board.dueSoonTitle}>{tk.board.dueSoon}</button>
        <button type="button" aria-pressed={dueFilter === 'overdue'} onclick={() => (dueFilter = dueFilter === 'overdue' ? 'all' : 'overdue')} title={tk.board.overdueTitle}>{tk.board.overdue}</button>
      </div>
      <button class="ui-btn ghost sm" type="button" aria-pressed={calendarOn} onclick={toggleCalendar} title={tk.board.calendarTitle} data-testid="kanban-calendar-toggle">{tk.board.calendar}</button>
      <span class="kb-board-wrap">
        <button class="ui-btn ghost sm icon kb-board-more" type="button" aria-haspopup="menu" aria-expanded={boardMenu} aria-label={tk.board.options} title={tk.board.options} onclick={() => (boardMenu = !boardMenu)} data-testid="kanban-board-more">⋯</button>
        {#if boardMenu}
          <!-- svelte-ignore a11y_interactive_supports_focus -->
          <div class="kb-menu kb-board-menu" role="menu" tabindex="-1" onkeydown={onBoardMenuKey} data-testid="kanban-board-menu">
            <button role="menuitemcheckbox" type="button" aria-checked={showChecks} disabled={!movable} onclick={() => setShowChecks(!showChecks)} title={tk.board.showChecksTitle} data-testid="kanban-show-checks">
              <span class="kb-menu-tick" aria-hidden="true">{showChecks ? '✓' : ''}</span>{tk.board.showChecks}
            </button>
            {#if project}
              <button role="menuitem" type="button" disabled={!movable || !legacyCards.length} onclick={() => void convertCards()} data-testid="kanban-convert-issues">
                <span class="kb-menu-tick" aria-hidden="true"></span>{tk.board.convertIssues}{legacyCards.length ? ` (${legacyCards.length})` : ''}
              </button>
            {/if}
          </div>
        {/if}
      </span>
      {#if onmode}
        <div class="ui-seg" role="group" aria-label={tk.board.mode} data-testid="board-mode">
          <button type="button" class:active={reading} aria-pressed={reading} onclick={() => onmode?.('read')} title={tk.board.readingTitle}>{tk.board.reading}</button>
          <button type="button" class:active={!reading} aria-pressed={!reading} onclick={() => onmode?.('edit')} title={tk.board.editTitle}>{tk.board.edit}</button>
          {#if onsource}<button type="button" aria-pressed="false" onclick={() => onsource?.()} title="Markdown">{tk.board.source}</button>{/if}
        </div>
      {:else if onsource}
        <div class="ui-seg" role="group" aria-label={tk.board.view}>
          <button type="button" class="active" aria-pressed="true">{tk.board.board}</button>
          <button type="button" aria-pressed="false" onclick={() => onsource?.()} title={tk.board.sourceTitle}>{tk.board.source}</button>
        </div>
      {/if}
      {#if live}<live.Discs people={live.people} />{/if}
      {#if paneControls}<span class="pane-controls">{@render paneControls()}</span>{/if}
    </div>
  </header>

  {#if calendarOn}
    <div class="kb-cal" data-testid="kanban-calendar">
      {#if Cal}
        <Cal items={calItems} {today} anchor={calAnchor} mode={calMode} daily={false} readOnly={!movable} onanchor={(d: string) => (calAnchor = d)} onmode={(m: 'month' | 'week' | 'day') => (calMode = m)} onmove={calMove} onopen={calOpen} onundo={() => (movable ? undo() : flash(lockedMsg))} />
      {:else}
        <p class="kb-empty">{tk.board.calendarLoading}</p>
      {/if}
    </div>
  {/if}
  <div class="kb-scroll" class:inset-left={panel.dock === 'left'} bind:this={scroller} hidden={calendarOn} style="--kb-inset: {inset}px">
    <div class="kb-lanes" class:flow={flowOn} bind:this={lanesEl} style={flowOn && flowState && 'rows' in flowState ? flowGrid(flowState) : undefined}>
      {#if fv && flowOn && flowState && 'arrows' in flowState}<fv.NoteFlowArrows host={lanesEl} arrows={flowState.arrows} colorOf={flowColor} hot={board.lanes[cur.lane]?.title ?? null} rev={text} />{/if}
      {#each displayLanes as l (l.key)}
        {@const laneIdx = l.lane.index}
        {@const limit = l.placeholder ? null : wipOf(l.lane)}
        {@const tone = l.placeholder ? null : wipTone(l)}
        <section
          class="kb-lane"
          class:kb-lane-ph={l.placeholder}
          class:active={!l.placeholder && cur.lane === laneIdx}
          class:drop-target={!l.placeholder && drag?.kind === 'card' && dropAt.lane === laneIdx && laneVerdict?.get(laneIdx) !== 'block'}
          class:flow-in={!l.placeholder && laneVerdict?.get(laneIdx) === 'in'}
          class:flow-off={!l.placeholder && laneVerdict?.get(laneIdx) === 'off'}
          class:flow-block={!l.placeholder && laneVerdict?.get(laneIdx) === 'block'}
          class:wip-over={tone === 'over'}
          data-lane-index={l.placeholder ? undefined : laneIdx}
          data-placeholder={l.placeholder ? '1' : undefined}
          data-lane-key={l.key}
          data-flow-lane={flowOn && !l.placeholder ? l.lane.title : undefined}
          class:kb-stack-up={flowOn && !l.placeholder && !!flowState && 'below' in flowState && flowState.below.has(l.lane.title)}
          style={flowOn && !l.placeholder ? flowPlace(l.lane.title) : undefined}
          aria-hidden={l.placeholder ? 'true' : undefined}
          aria-label={l.placeholder ? undefined : l.lane.title || tk.lane.untitledLabel}
          animate:slide={flipOpts()}
        >
          {#if !l.placeholder}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <header class="kb-lane-head" onpointerdown={(e) => onLanePointerDown(e, l, laneIdx)} ondblclick={() => startRename(laneIdx)}>
              {#if editing?.kind === 'lane' && editing.lane === laneIdx}
                <input class="kb-lane-input" bind:value={editing.draft} use:focusInput onkeydown={onEditKey} onblur={onEditBlur} aria-label={tk.lane.titleLabel} />
              {:else}
                <h3 class="kb-lane-title">{l.lane.title || tk.lane.untitled}</h3>
                {#if l.lane.complete}<span class="kb-flag" title={tk.lane.completeFlag}>✓</span>{/if}
                <span
                  class="kb-count"
                  class:wip-at={tone === 'at'}
                  class:wip-over={tone === 'over'}
                  title={limit != null ? fmt(tk.lane.wipCount, { n: l.total, limit }) : plural(tk.lane.cards, l.total)}
                  data-testid="kanban-count"
                >{filtering ? `${l.cards.length}/${l.total}` : limit != null ? `${l.total}/${limit}` : l.total}</span>
                <button class="kb-head-btn kb-add-top" type="button" onclick={() => startNew(laneIdx, 0)} disabled={!editable} aria-label={tk.lane.addTop} title={tk.lane.addTopTitle}>+</button>
                {#if editable}
                  <button class="kb-head-btn kb-lane-more" type="button" aria-haspopup="menu" aria-expanded={laneMenu === laneIdx} aria-label={tk.lane.actions} title={tk.lane.actions} onclick={() => openLaneMenu(laneIdx)}>⋯</button>
                {/if}
              {/if}
              {#if laneMenu === laneIdx}
                <!-- svelte-ignore a11y_interactive_supports_focus -->
                <div class="kb-menu" role="menu" tabindex="-1" onkeydown={onMenuKey} data-testid="kanban-lane-menu">
                  {#if laneConfirm === laneIdx}
                    <p class="kb-menu-note">{l.total ? plural(tk.lane.deleteConfirmCards, l.total, { title: l.lane.title || tk.lane.untitled }) : fmt(tk.lane.deleteConfirm, { title: l.lane.title || tk.lane.untitled })}</p>
                    <div class="kb-menu-row">
                      <button class="ui-btn sm kb-danger" type="button" onclick={() => deleteLane(laneIdx)}>{tk.lane.delete}</button>
                      <button class="ui-btn ghost sm" type="button" onclick={() => (laneConfirm = null)}>{tk.lane.cancel}</button>
                    </div>
                  {:else if wipDraft?.lane === laneIdx}
                    <label class="kb-menu-note" for="kb-wip-{laneIdx}">{tk.lane.wipLabel}</label>
                    <div class="kb-menu-row">
                      <input id="kb-wip-{laneIdx}" class="kb-wip-input" type="number" min="1" bind:value={wipDraft.value} use:focusInput onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void saveWip(laneIdx); } }} />
                      <button class="ui-btn sm" type="button" onclick={() => saveWip(laneIdx)}>{tk.lane.save}</button>
                    </div>
                  {:else}
                    <button role="menuitem" type="button" onclick={() => startRename(laneIdx)}>{tk.lane.rename}<kbd>r</kbd></button>
                    {#if onwip}<button role="menuitem" type="button" onclick={() => (wipDraft = { lane: laneIdx, value: limit != null ? String(limit) : '' })}>{tk.lane.wip}{#if limit != null}<small>{limit}</small>{/if}</button>{/if}
                    <button role="menuitem" type="button" disabled={laneIdx === 0} onclick={() => moveLane(laneIdx, laneIdx - 1)}>{tk.lane.moveLeft}<kbd>&lt;</kbd></button>
                    <button role="menuitem" type="button" disabled={laneIdx >= board.lanes.length - 1} onclick={() => moveLane(laneIdx, laneIdx + 1)}>{tk.lane.moveRight}<kbd>&gt;</kbd></button>
                    <button role="menuitem" type="button" onclick={startNewLane}>{tk.lane.newLane}<kbd>A</kbd></button>
                    <hr />
                    <button role="menuitem" type="button" class="kb-danger-item" onclick={() => (laneConfirm = laneIdx)}>{tk.lane.deleteLane}</button>
                  {/if}
                </div>
              {/if}
            </header>
            <ol class="kb-cards" class:kb-drop-empty={drag?.kind === 'card' && l.items.length === 0}>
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
                  class:kb-cancelled={!!vm && vm.card.hasCheckbox && statusOf(vm.card).type === 'CANCELLED'}
                  class:confirm={!!vm && confirmKey === vm.key}
                  class:open={!!vm && !!detailCard && detailCard.card.start === vm.card.start}
                  style={'placeholder' in it ? `height: ${drag?.h ?? 40}px` : undefined}
                  data-card-key={it.key}
                  data-card-index={vm ? ci : undefined}
                  aria-current={focused ? 'true' : undefined}
                  aria-hidden={'placeholder' in it ? 'true' : undefined}
                  animate:slide={flipOpts()}
                  onpointerdown={(e) => vm && onCardPointerDown(e, vm, laneIdx, ci)}
                >
                  {#if 'draft' in it}
                    {#if editing?.kind === 'new'}
                      <textarea class="kb-edit" bind:value={editing.draft} use:autosize onkeydown={onEditKey} onblur={onEditBlur} placeholder={tk.card.quickAddPlaceholder} aria-label={tk.card.quickAddLabel} data-testid="kanban-quick-add"></textarea>
                      {#if draftChips.length}<div class="kb-chips">{#each draftChips as c, i (i)}{@const ic = chipIcon(c)}<span class={chipClass(c)}>{#if ic}<DateIcon kind={ic} size={11} />{/if}{c.kind === 'tag' ? '#' : ''}{c.label}</span>{/each}</div>{/if}
                      <div class="kb-edit-hint">{tk.card.quickAddHint}</div>
                    {/if}
                  {:else if vm}
                    {#if editing?.kind === 'card' && editing.key === vm.key}
                      <textarea class="kb-edit" bind:value={editing.draft} use:autosize onkeydown={onEditKey} onblur={onEditBlur} aria-label={tk.card.textLabel}></textarea>
                    {:else}
                      {#if fancyStatus(vm.card)}
                        {@const st = statusOf(vm.card)}
                        <button
                          class="kb-status md-st-t-{st.tone && /^[a-z0-9-]+$/.test(st.tone) ? st.tone : 'muted'}"
                          class:cancelled={st.type === 'CANCELLED'}
                          type="button"
                          disabled={!movable}
                          data-mod={vm.card.checkMod || undefined}
                          data-testid="kanban-card-status"
                          aria-label={fmt(tk.card.statusLabel, { name: `${statusName(st)}${vm.card.checkMod ? ' · ' + modifierName(vm.card.checkMod, true) : ''}` })}
                          title={`${statusName(st)} [${vm.card.checkChar}${vm.card.checkMod}]`}
                          onpointerdown={(e) => stPointerDown(e, vm)}
                          onpointerup={stPointerUp}
                          onpointercancel={stPointerUp}
                          onclick={(e) => stClick(e, vm)}
                          oncontextmenu={(e) => stContext(e, vm)}
                        >{@html iconSVG(st.icon ?? 'circle', 13)}</button>
                      {:else if showChecks}<button
                        class="kb-check"
                        class:on={vm.card.checked}
                        type="button"
                        role="checkbox"
                        aria-checked={vm.card.checked}
                        disabled={!movable}
                        aria-label={vm.card.checked ? tk.card.reopen : tk.card.complete}
                        title={vm.card.checked ? tk.card.reopenTitle : tk.card.completeTitle}
                        onclick={() => toggle(vm)}
                      ><svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>{/if}
                      <div class="kb-card-main">
                        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                        <div class="kb-card-body lumi-prose compact md-body" data-morph="1" onclick={onBodyClick} use:transcludeIn={{ host: txHost, self: txSelf, key: `${txHost?.version ?? 0}\u0000${vm.html}` }}>{@html vm.html}</div>
                        {#if fv && flowOn}
                          {@const pg = fv.cardProgress(vm.view.rest, (sym) => statusSet.of(sym).type)}
                          {#if pg}<fv.TaskProgressBar {...pg} />{/if}
                        {/if}
                        {#if vm.view.chips.length || vm.issue}
                          <div class="kb-chips" data-testid="kanban-chips">
                            {#if vm.issue}
                              {@const k = issueKey(vm.issue)}
                              {#if k && !vm.view.title.includes(k)}<span class="kb-issue-key" title={fmt(tk.card.issueKeyTitle, { key: k })}>{k}</span>{/if}
                              {#if vm.issue.epic}<span class="kb-issue-epic" title={tk.card.epic}>{epicName(vm.issue.epic)}</span>{/if}
                            {/if}
                            {#each vm.view.chips as c, i (i)}
                              {@const ic = chipIcon(c)}
                              <span class={chipClass(c)} title={c.title}>
                                {#if ic}<DateIcon kind={ic} size={11} />{c.label}
                                {:else if c.kind === 'priority'}<span class="flag" aria-hidden="true"></span>{c.label}
                                {:else if c.kind === 'tag'}#{c.label}
                                {:else}{c.label}{/if}
                              </span>
                            {/each}
                          </div>
                        {/if}
                      </div>
                      {#if confirmKey === vm.key}
                        <div class="kb-confirm" role="alertdialog" aria-label={tk.card.deleteConfirm}>
                          {tk.card.deleteConfirm} <kbd>y</kbd> / <kbd>n</kbd>
                        </div>
                      {/if}
                    {/if}
                  {/if}
                </li>
              {/each}
            </ol>
            {#if !(editing?.kind === 'new' && editing.lane === laneIdx) && !reading}
              <button class="kb-add ui-btn ghost sm" type="button" onclick={() => startNew(laneIdx, l.total)} disabled={!editable} title={tk.card.addTitle}>{tk.card.add}</button>
            {/if}
          {/if}
        </section>
      {/each}
      {#if editing?.kind === 'newLane'}
        <section class="kb-lane kb-lane-new">
          <header class="kb-lane-head">
            <input class="kb-lane-input" bind:value={editing.draft} use:focusInput onkeydown={onEditKey} onblur={onEditBlur} placeholder={tk.lane.titleLabel} aria-label={tk.lane.newTitleLabel} />
          </header>
        </section>
      {:else if board.lanes.length && editable}
        <button class="kb-add-lane" type="button" onclick={startNewLane} title={tk.lane.newLaneTitle} data-testid="kanban-add-lane">{tk.lane.newLaneButton}</button>
      {/if}
      {#if board.lanes.length === 0 && editing?.kind !== 'newLane'}
        <div class="kb-empty">
          {tk.board.noLanes} <button class="ui-btn sm" type="button" onclick={startNewLane} disabled={!editable}>{tk.board.addLane}</button>
        </div>
      {/if}
    </div>
  </div>

  {#if IssueDetail && issueDetail && project}
    {#key issueDetail.issue.path}
      <IssueDetail
        vaultID={project.vaultID}
        issue={issueDetail.issue}
        lane={issueDetail.lane}
        readOnly={!movable}
        onopen={(split: boolean, from: HTMLElement | null) => { const d = issueDetail; issueDetail = null; if (d) onissue?.(d.issue.path, split, from); }}
        onclose={closeIssueDetail}
        {onlink}
      />
    {/key}
  {/if}
  {#if Detail && detail && detailCard}
    {#key detail.seq}
      <Detail
        statuses={statusList}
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
        {vaultID}
        {boardPath}
        {bookNotes}
        {linkFor}
      />
    {/key}
  {/if}
</div>

{#if pickFor && Picker}
  <Picker {root} lanes={board.lanes} from={pickFor.lane} cardKey={pickFor.key} {fv} layout={flowState && 'place' in flowState ? flowState : null} onpick={picked} />
{/if}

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
  .kb-meta, .kb-live-status { color: var(--ink-3); font-size: var(--text-xs); }
  .kb-live-status { padding: 1px 6px; border-radius: 999px; background: var(--tint-hover); }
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

  /* LUMI-290: the board scrolls sideways only; each lane is as tall as its
     cards up to the visible height and scrolls inside itself (.kb-cards). */
  .kb-scroll { flex: 1; min-height: 0; container-type: size; overflow-x: auto; overflow-y: hidden; overscroll-behavior: contain; scroll-padding-inline: 12px calc(12px + var(--kb-inset, 0px)); }
  .kb-scroll.inset-left { scroll-padding-inline: calc(12px + var(--kb-inset, 0px)) 12px; }
  .kb-lanes { position: relative; display: flex; align-items: flex-start; gap: 10px; padding: 10px calc(12px + var(--kb-inset, 0px)) 20px 12px; height: 100%; box-sizing: border-box; width: max-content; min-width: 100%; transition: padding 420ms var(--spring-glide, ease); }
  .kb-scroll.inset-left .kb-lanes { padding-left: calc(12px + var(--kb-inset, 0px)); padding-right: 12px; }
  :global([data-motion='reduce']) .kb-lanes { transition: none; }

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
    background: linear-gradient(to bottom, var(--accent-wash), transparent 60%), var(--kb-surface);
    box-shadow: 0 0 0 1px var(--accent-soft), var(--edge-light);
  }
  /* Flow boards while dragging (SPEC-QUADRO-VIVO §3): reachable lanes are
     lit, an off-flow target warns, a refused lane dims. */
  .kb-lane.flow-in { border-color: var(--accent-line); }
  .kb-lane.flow-off { border-color: var(--color-warning); border-style: dashed; background: color-mix(in oklch, var(--color-warning) 6%, var(--kb-surface)); }
  .kb-lane.flow-block { opacity: 0.45; border-style: dashed; }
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
    touch-action: pan-x pan-y; /* touch: a long press lifts, a swipe scrolls */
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
    box-shadow: none;
    cursor: inherit;
    animation: slot-in 180ms var(--spring-snappy) both;
  }
  .kb-card-ph:hover { transform: none; box-shadow: none; border-color: var(--accent-line); }
  @keyframes slot-in { from { opacity: 0; } }
  /* An empty lane is an easy target while a card is in the air. */
  .kb-cards.kb-drop-empty { min-height: 44px; border: 1.5px dashed var(--hairline-strong); border-radius: var(--radius); }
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
  /* A card's task status (SPEC-PROJECTS §2): its icon in its tone, a
     small modifier badge; CANCELLED cards dim. */
  .kb-status {
    position: relative; flex: none; width: 18px; height: 18px; margin: 1px 6px 0 0; padding: 0;
    display: inline-grid; place-content: center; border: 0; border-radius: 5px; background: transparent;
    color: var(--st-tone, var(--ink-3)); cursor: pointer;
  }
  .kb-status:hover:not(:disabled) { background: color-mix(in srgb, currentColor 14%, transparent); }
  .kb-status:disabled { cursor: default; }
  .kb-status[data-mod]::after {
    position: absolute; right: -4px; top: -4px; font: 700 8px/1 var(--font-sans, system-ui); padding: 1px 2px;
    border-radius: 999px; color: var(--color-background); background: var(--color-warning);
  }
  .kb-status[data-mod='!']::after { content: '!'; background: var(--color-error); }
  .kb-status[data-mod='?']::after { content: '?'; }
  .kb-status[data-mod='*']::after { content: '★'; }
  .kb-card.kb-cancelled { opacity: 0.6; }
  .kb-card.kb-cancelled .kb-card-body { text-decoration: line-through; }
  .kb-card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .kb-chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .kb-issue-key { font-family: var(--font-mono); font-size: 10.5px; color: var(--accent-ink, var(--accent)); background: var(--accent-wash); border-radius: 4px; padding: 0 5px; line-height: 16px; letter-spacing: 0.01em; }
  .kb-issue-epic { font-size: 10.5px; color: var(--color-secondary); border: 1px solid color-mix(in oklch, var(--color-secondary) 35%, transparent); border-radius: 999px; padding: 0 6px; line-height: 15px; }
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

  /* The ghost (built in script: a clone of the card). The outer layer
     only translates (one compositor write per frame); the inner one
     lifts around the grab point: scale 1.03, a lean ≤ 2° set per frame,
     --elev-3 and an accent rim (DESIGN-LANGUAGE §7, drag lift). */
  .kb :global(.kb-ghost) {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 50;
    pointer-events: none;
    will-change: transform;
    contain: layout style;
  }
  .kb :global(.kb-ghost-card) {
    margin: 0;
    box-sizing: border-box;
    background: var(--surface-2);
    border-color: var(--accent-line);
    box-shadow: var(--elev-3), 0 0 0 3px var(--accent-wash), var(--edge-light);
    scale: 1.03;
    transform: none;
    transition: box-shadow var(--dur-fade) var(--ease), background var(--dur-fade) var(--ease);
    animation: kb-lift var(--spring-snappy-ms) var(--spring-snappy) both;
    will-change: transform;
  }
  .kb :global(.kb-ghost-card.kb-ghost-lane) { overflow: hidden; background: var(--kb-surface); }
  /* Landing: the shadow settles back to a card at rest as it lands. */
  .kb :global(.kb-ghost-card.landing) { box-shadow: var(--elev-1), var(--edge-light); background: var(--kb-card); }
  .kb :global(.kb-ghost-card.kb-ghost-lane.landing) { background: var(--kb-surface); }
  @keyframes -global-kb-lift { from { scale: 1; } }

  @media (max-width: 640px) {
    .kb { --kb-lane-w: min(86vw, 300px); --kb-lane-max: var(--kb-lane-w); }
    .kb-lanes { padding: 8px 10px 16px; scroll-snap-type: x mandatory; }
    .kb-lane { scroll-snap-align: start; }
  }
</style>
