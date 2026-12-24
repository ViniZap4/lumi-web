<script lang="ts">
  // The project view of model 2 (docs/SPEC-PROJECTS-V2.md §6): a `lumi: project`
  // note opens like a file; Reading shows this view (Lista, Quadro, Árvore),
  // the Nota switch shows the markdown. One screen, one filter bar, quick
  // capture, pickers and the overview, all keyboard-first (keymap context
  // `projects2`, lib/projects2/keys.ts). Every write is one executor request
  // (frontmatter is outside the CRDT): `u` reverts it, `Ctrl-r` re-applies it.
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { paced } from '../../lib/pace.ts';
  import type { ProjectLive } from '../../lib/projects2/live.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { motionAllowed, animate, refuseShake, SPRING } from '../../lib/motion.ts';
  import tnApp from '../../lib/i18n/catalog/navapp.ts';
  import { panel, type PanelItem } from '../../lib/panel.svelte.ts';
  import { insetOf } from '../../lib/panel-window.ts';
  import common from '../../lib/i18n/catalog/common.ts';
  import { fmt, formatDate, plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { parseCaptureLabels, categoryClosed } from '../../lib/ops/projects2-parse.ts';
  import { stuck } from '../../lib/send-waiting.ts';
  import { ProjectsStore2 } from '../../lib/projects2/store.svelte.ts';
  import { Others } from '../../lib/projects2/others.ts';
  import { Projects2Keymap, VIEW_COMMANDS, type P2Command } from '../../lib/projects2/keys.ts';
  import { filterRows } from '../../lib/projects2/filter.ts';
  import { boardColumns, columnOpen, groupRows, hopColumn, treeLines, type Column } from '../../lib/projects2/rows.ts';
  import { GROUPS, LENS_QUERY, VIEW_IDS, type GroupBy, type Lens, type Row, type ViewId } from '../../lib/projects2/types.ts';
  import { cursorIn, defaultView, digitOf, fromTab, parseView, stepView } from '../../lib/projects2/nav/views.ts';
  import { WRITES, pickRange, takesPlace } from '../../lib/projects2/nav/pick.ts';
  import { projectPane, reporter } from '../../lib/projects2/nav/pane-state.ts';
  import { projectCommands } from '../../lib/projects2/nav/commands.ts';
  import ViewPicker from './ViewPicker.svelte';
  import { enableOverview } from '../../lib/projects2/p2open.ts';
  import IssueListView, { type ListItem } from './IssueListView.svelte';
  import FlowBoard from './FlowBoard.svelte';
  import FlowPicker, { type FlowPickItem } from './FlowPicker.svelte';
  import { flowVerdict } from '../../lib/kanban/drag.ts';
  import type { LinkDrag } from '../../lib/link-drag.ts';
  import { flowArrows, flowCheck, flowColumns, flowPicker, flowResolve, validateIssueFlow, type FlowOutcome } from '../../lib/ops/flow.ts';
  import { trailRecord, trailReturns } from '../../lib/ops/trail.ts';
  import { apply as applyEdits } from '../../lib/ops/edits.ts';
  import { isTask, lineAddrOf, scanMarkdown } from '../../lib/ops/markdown-ops.ts';
  import { planTaskStatus, type TaskStatusChange } from '../../lib/ops/tasks.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { issueStats, stageColor, stageIcon, statsOf, type IssueStats } from '../../lib/projects2/quadro.svelte.ts';
  import { edge as flowEdge, firstSlot, horizontal as flowHorizontal, stageOfPath, vertical as flowVertical, type FlowStepView, type Slot } from '../../lib/projects2/flow-nav.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import IssueTreeView from './IssueTreeView.svelte';
  import Picker, { type PickItem } from './Picker.svelte';
  import { asNow, changedBy, commonPick } from '../../lib/pick-current.ts';
  import LabelSuggest from './LabelSuggest.svelte';
  import { knownLabels } from '../../lib/projects2/labels.ts';
  import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
  import tp21 from '../../lib/i18n/catalog/p21.ts';
  import { ancestorsOf, roadmapModel, shiftChange, type Zoom } from '../../lib/projects2/roadmap.ts';
  import { CycleData, closeCount } from '../../lib/projects2/cycles.svelte.ts';
  import { cycleColumns, nextOpenCycle, parseNewCycle, planRefusal, planTargets, suggestNext } from '../../lib/projects2/cycle-view.ts';
  import { activeIndex, defaultIndex, nameOf, parseCommand, resolveName, resolveNumber, stateOf, stepCycle } from '../../lib/projects2/nav/ruler.ts';
  import type { SummaryRow } from '../../lib/ops/projects2-cycles.ts';
  import { bundleMarkdown, downloadText, exportFilename } from '../../lib/offline.svelte.ts';
  import tc from '../../lib/i18n/catalog/cycles.ts';

  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();
  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  // The view (SPEC-NAVEGACAO-PROJETOS §2): the pane's tab (v1 tab ids
  // still reach it: `Space P b` is Ciclo), else the one remembered per
  // project and device, else Quadro (Lista for the overview, once known).
  const displayKey = (): string => `lumi:display:${p.vaultID}:${p.notePath}`;
  function remembered(): ViewId | null {
    try {
      return parseView(localStorage.getItem(displayKey()));
    } catch {
      return null;
    }
  }
  const viewOf = (tab: string | null | undefined): ViewId | null => fromTab(tab) ?? remembered();
  /** A history restore: the entry's filter, grouping and cursor issue (§5). */
  const restored = untrack(() => projectPane.take(p.noteID));

  const me = untrack(() => books.usernameFor(p.vaultID));
  const store = new ProjectsStore2(untrack(() => p.vaultID), untrack(() => p.notePath), me);
  const others = new Others(store);
  const km = new Projects2Keymap();

  let root = $state<HTMLElement | null>(null);
  let filterEl = $state<HTMLInputElement | null>(null);
  let capEl = $state<HTMLInputElement | null>(null);
  let listRef = $state<{ reveal(path: string): void; page(): number } | null>(null);
  let boardRef = $state<{ reveal(path: string): void; pulse(from: string, to: string): void } | null>(null);
  let treeRef = $state<{ reveal(path: string): void; page(): number } | null>(null);
  let roadRef = $state<{ reveal(id: string): void; scrollToday(): void; page(): number } | null>(null);
  /** Roadmap zoom (`+` / `-`), per device. */
  let zoom = $state<Zoom>(untrack(() => {
    try {
      return localStorage.getItem('lumi.p2.roadmap.zoom') === 'months' ? 'months' : 'weeks';
    } catch {
      return 'weeks';
    }
  }));
  /** Lista: the folded groups (`h` / `l`, §7); a filter with text opens them. */
  let listFold = $state<ReadonlySet<string>>(new Set());
  /** The `s g` grouping picker (§7). */
  let groupPick = $state(false);
  /** The pane's width: under 640 px the bar's views collapse into one menu chip (§2). */
  let paneW = $state(1024);

  let view = $state<ViewId>(untrack(() => viewOf(p.tab) ?? 'board'));
  let filterText = $state(restored?.filter ?? '');
  let filterTouched = $state(restored?.filter != null);
  let group = $state<GroupBy>(GROUPS.includes(restored?.group as GroupBy) ? (restored?.group as GroupBy) : 'status');
  /** The cursor issue, shared by the views: it only changes when the person
   *  moves (§2); `cur` is where this view shows it (`cursorIn`). */
  let shared = $state<string | null>(restored?.cursor ?? null);
  let cur = $state<string | null>(restored?.cursor ?? null);
  /** Board: the focused stage (an empty stage is a focus too, §12). */
  let curStage = $state<string | null>(null);
  /** Board: the move picker (§4.3) and the inline out-of-flow confirm (§4.1). */
  let flowPick = $state<{ row: Row; title: string; items: FlowPickItem[]; anchor: DOMRect | null } | null>(null);
  let flowAsk = $state<{ row: Row; to: string; o: FlowOutcome; place?: { before?: Row; after?: Row } } | null>(null);
  /** Board viewport inset while the floating panel is open (LUMI-250). */
  let inset = $state(0);
  /** `V`: where the selection began, and the issues it holds. Only the
   *  person's movements change what is in it (`grow`). */
  let anchor = $state<string | null>(null);
  let chosen = $state.raw<ReadonlySet<string>>(new Set());
  /** The cursor's issue left this view and the cursor stands on a neighbour
   *  nobody chose (the row after it, or before): keys write to none until the
   *  person moves or clicks. */
  let adrift = $state<'next' | 'prev' | null>(null);
  let folded = $state<ReadonlySet<string>>(new Set());
  let expanded = $state<ReadonlySet<string>>(new Set());
  let help = $state(false);
  let viewPick = $state(false);
  /** The margin notice of a refused or transitional key (1.2 s). */
  let notice = $state('');
  let noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The unfinished chord the legend shows (`g42`, `s`). */
  let pendingKeys = $state('');
  let confirm = $state<Row[] | null>(null);
  let picker = $state<{ kind: 'status' | 'type' | 'projects' | 'parent' | 'cycle' | 'release'; rows: Row[] } | null>(null);
  let cap = $state<{ mode: 'add' | 'child' | 'edit'; row?: Row; text: string; error?: string } | null>(null);
  let notePick = $state(false);
  let rulesOpen = $state(false);
  let yPending = false;
  let dPending = false;
  let busy = $state(false);

  // ---- Ciclo and Relatórios (N3, SPEC-NAVEGACAO-PROJETOS §6) ---------------------------
  const cyc = new CycleData({
    vaultID: untrack(() => p.vaultID),
    project: untrack(() => p.notePath),
    get rows() {
      return store.rows;
    },
    get cycles() {
      return store.cycles;
    },
    get today() {
      return store.today;
    },
  });
  /** The viewed cycle (its canonical path); null: the default cycle (`DefaultIndex`). */
  let cyclePath = $state<string | null>(restored?.cycle ?? null);
  /** Ciclo's focused column: 0 Backlog, 1 the viewed cycle. */
  let cycCol = $state<0 | 1>(1);
  let cyclePick = $state<{ query: string } | null>(null);
  /** `X`: the carry prompt (a two-row picker). */
  let closeAsk = $state<{ cycle: SummaryRow; next: SummaryRow | null; open: number } | null>(null);
  /** `C`: the new cycle line (name, optional start and end). */
  let newCyc = $state<{ text: string; error?: string; start: string; end: string } | null>(null);
  let newCycEl = $state<HTMLInputElement | null>(null);
  let scrubbing = $state(false);
  let cycleRef = $state<{ reveal(path: string): void; page(): number } | null>(null);
  let reportsRef = $state<{ step(d: number): boolean; table(): void } | null>(null);

  // The tab (saved with the layout, in the URL) drives the view.
  $effect(() => {
    const v = viewOf(p.tab);
    untrack(() => {
      if (v && v !== view) view = v;
    });
  });

  onMount(() => {
    void store.init().then(() => {
      // The project's default filter, unless a lens or the user set one.
      if (!filterTouched && filterText === '' && store.current?.filter) filterText = store.current.filter;
      // Nothing chosen nor remembered: the overview opens in Lista.
      if (store.overview && !p.tab && !remembered()) view = defaultView(true);
    });
    const online = () => void store.flush();
    window.addEventListener('online', online);
    if (p.active) void tick().then(() => root?.focus({ preventScroll: true }));
    return () => window.removeEventListener('online', online);
  });
  // Captures go when the account signs in again, and every minute while the
  // server says "not now".
  const waiting = $derived(store.waiting);
  $effect(() => {
    if (!waiting) return;
    const send = () => void (navigator.onLine !== false && store.model && store.flush());
    untrack(send);
    const id = setInterval(send, 60_000);
    return () => clearInterval(id);
  });

  // Feed changes (any note of the book): re-read the rows, soon and not too often.
  const reread = paced(() => void store.reload());
  let seen = false;
  $effect(() => {
    void paneNotes().map((n) => n.updated_at).join('|');
    if (!untrack(() => seen)) {
      seen = true;
      return;
    }
    reread.ask();
  });
  onDestroy(() => {
    reread.stop();
    store.destroy();
  });

  // ---- derived models ----------------------------------------------------------

  const reg = $derived(store.model?.reg ?? null);
  const mctx = $derived.by(() => {
    void store.rev;
    return reg ? store.matchCtx() : null;
  });
  /** The board shows done issues unless the filter names a status. */
  const effective = $derived((view === 'board' || view === 'cycle') && !/(^|\s)status:/i.test(filterText) ? `${filterText} status:all`.trim() : filterText);
  const hits = $derived(mctx ? filterRows(mctx, store.rows, effective) : []);
  const projectMap = $derived(new Map(store.projects.map((x) => [x.path, x])));
  const groupLabels = $derived({ none: t.group.none, other: t.group.others, noProject: t.group.noProject, noCycle: t.group.noCycle, noParent: t.group.noParent });

  const listItems = $derived.by((): ListItem[] => {
    if (view !== 'list' || !reg) return [];
    const gs = groupRows(hits, group, reg, projectMap, groupLabels);
    const out: ListItem[] = [];
    const seenRow = new Set<string>();
    const open = filterText.trim() !== '';
    for (const g of gs) {
      const shut = group !== 'none' && !open && listFold.has(g.id);
      if (group !== 'none') out.push({ kind: 'head', id: 'h:' + g.id, label: g.label, count: g.rows.length, folded: shut });
      if (shut) continue;
      for (const r of g.rows) {
        seenRow.add(r.path);
        out.push({ kind: 'row', id: g.id + '|' + r.path, gid: g.id, row: r, shared: group === 'project' && r.projects.length > 1 });
      }
    }
    return out;
  });
  const lines = $derived(view === 'tree' ? treeLines(store.rows, new Set(hits.map((r) => r.path)), folded) : []);
  const colMemory = new Map<string, string>();
  const filtering = $derived(filterText.trim() !== '');
  const columns = $derived(view === 'board' && reg ? boardColumns(hits, reg, t.group.others) : []);
  // ---- the flow Quadro (SPEC-QUADRO-VIVO §2–§4) -----------------------------
  /** The registry the flow reads: one that fails flow validation reads
   *  WITHOUT step / to (never as the default registry). */
  const flowList = $derived.by(() => {
    const l = reg?.statuses ?? [];
    return validateIssueFlow(l) ? l.map(({ step: _s, to: _t, ...x }) => x) : l;
  });
  const policy = $derived(store.model?.flowPolicy ?? 'free');
  const flowSteps = $derived.by((): FlowStepView[] => {
    if (view !== 'board' || !reg) return [];
    const cols = flowColumns(flowList);
    const by = new Map<string, Row[]>();
    for (const col of cols) for (const id of col) by.set(id, []);
    const other: Row[] = [];
    for (const r of hits) {
      const s = reg.status(r.status);
      if (s?.category === 'canceled') continue;
      const list = s ? by.get(s.id) : undefined;
      (list ?? other).push(r);
    }
    const steps: FlowStepView[] = cols.map((col) => ({
      key: col.join('|'),
      stages: col.map((id) => {
        const s = reg.status(id);
        return { id, name: s?.name ?? id, color: stageColor(s), icon: stageIcon(s), rows: by.get(id) ?? [] };
      }),
    }));
    if (other.length) steps.push({ key: '~other', stages: [{ id: '~other', name: t.group.others, color: 'var(--ink-3)', icon: 'circle', rows: other, other: true }] });
    return steps;
  });
  const flowArrowList = $derived(view === 'board' ? flowArrows(flowList) : []);
  const flowMemory = new Map<string, Slot>();
  const idByPath = $derived(new Map(paneNotes().map((n) => [n.path, n.id])));
  const noteIdOf = (path: string): string | undefined => idByPath.get(path);
  // ---- the others on this project (lib/projects2/live.svelte.ts, lazy) -------
  let live = $state.raw<ProjectLive | null>(null);
  const stageRows = $derived(new Map(flowSteps.flatMap((s) => s.stages.filter((g) => !g.other).map((g) => [g.id, g.rows.map((r) => r.path)] as const))));
  $effect(() => {
    const el = root;
    if (!el) return;
    let mine: ProjectLive | null = null;
    let gone = false;
    void import('../../lib/projects2/live.svelte.ts').then(
      (m) => {
        if (gone) return;
        live = mine = new m.ProjectLive({
          vaultID: untrack(() => p.vaultID),
          get noteID() { return p.noteID; },
          get notePath() { return p.notePath; },
          root: () => el,
          view: () => view,
          issue: () => (cap?.mode === 'edit' && cap.row ? { path: cap.row.path, edit: true } : curRow ? { path: curRow.path, edit: panel.focused && panel.source === panelSource } : null),
          rows: () => store.rows,
          noteIdOf,
          columns: () => stageRows,
        });
      },
      () => {}, // an old tab: the project works without it
    );
    return () => {
      gone = true;
      live = null;
      mine?.destroy();
    };
  });
  /** The browser gives a dragged card the focus, and the card is drawn anew in
   *  its column: the keys stay with the view, unless the drop opened
   *  something or another pane has them now. */
  function keepKeys(): void {
    void tick().then(() => {
      const a = document.activeElement;
      if (!a || a === document.body || (root?.contains(a) && a.closest('[data-card]'))) root?.focus({ preventScroll: true });
    });
  }
  /** A card of the board is in the hand (null: let go without a drop). */
  function onFlowDrag(d: { path: string; col: string | null; before?: string } | null): void {
    if (!others.hand(!!d, readOnly)) return;
    live?.dragging(d?.col ? { path: d.path, col: d.col, before: d.before } : null);
    if (!d) keepKeys();
  }

  /** The board's cards read their progress, comments and trail lazily. */
  $effect(() => {
    if (view !== 'board' && view !== 'list') return;
    const ns = paneNotes();
    const want = view === 'board' ? flowSteps.flatMap((s) => s.stages.flatMap((g) => g.rows.slice(0, 60))) : nav.slice(0, 200);
    untrack(() => {
      for (const r of want) {
        const n = ns.find((x) => x.path === r.path);
        if (n) issueStats.want(p.vaultID, n.id, n.updated_at ?? '');
      }
    });
  });
  const statsOfRow = (r: Row): IssueStats | null => issueStats.get(noteIdOf(r.path));
  /** Selectable rows in display order (no ghosts, no collapsed columns). */
  const nav = $derived.by((): Row[] => {
    if (view === 'list') return listItems.flatMap((i) => (i.kind === 'row' ? [i.row] : []));
    if (view === 'tree') return lines.filter((l) => !l.ghost).map((l) => l.row);
    if (view === 'board') return flowSteps.flatMap((s) => s.stages.flatMap((g) => g.rows));
    if (view === 'cycle' && cols) return cycCol === 0 ? cols.backlog : [...cols.cycle, ...cols.carried];
    return [];
  });
  const cycList = $derived(cyc.cycles);
  const viewedIdx = $derived.by(() => {
    const i = cyclePath ? cycList.findIndex((c) => c.path === cyclePath) : -1;
    return i >= 0 ? i : defaultIndex(cycList);
  });
  const viewedCycle = $derived(cycList[viewedIdx] ?? null);
  const cols = $derived(view === 'cycle' ? cycleColumns(hits, viewedCycle?.path ?? null) : null);
  /** Roadmap (N4): releases, cycles and the filtered dated issues (`roadmap.read` shapes). */
  const road = $derived(view === 'roadmap' ? roadmapModel(hits, store.rows, store.cycles, store.releases, store.today) : null);
  /** Where the cursor can stop, in order: Lista adds its group headers, Roadmap its bars. */
  const stops = $derived.by((): string[] => {
    if (view === 'list') return listItems.map((i) => (i.kind === 'head' ? i.id : i.row.path));
    if (view === 'roadmap') return road?.bars.map((b) => b.id) ?? [];
    return nav.map((r) => r.path);
  });
  const curRow = $derived(cur ? (store.rows.find((r) => r.path === cur) ?? null) : null);
  const counts = $derived.by(() => {
    let open = 0;
    for (const r of store.rows) if (r.category !== 'done' && r.category !== 'canceled') open++;
    return open;
  });
  const title = $derived(store.current?.title ?? p.title ?? t.pane.project);
  const known = $derived(knownLabels(reg, store.rows));
  const hasOverview = $derived(store.projects.some((x) => x.overview));

  // Keep the cursor on a visible row: the shared issue when the view shows
  // it, else the view's fallback (`cursorIn`); the shared issue stays.
  // `shownLast`: what this view showed last, to tell a row that left by itself
  // from one the person put away (another view, a filter, a fold).
  let shownLast: { by: unknown[]; ids: readonly string[] } = { by: [], ids: [] };
  /** Ciclo: where the cursor's issue was when it went to the other column. */
  let back: { col: 0 | 1; path: string } | null = null;
  /** The issue the cursor was on when it went adrift. */
  let gone: string | null = null;
  $effect(() => {
    const ids = stops;
    const by = [view, filterText, group, cyclePath, cycCol, listFold, folded, expanded];
    untrack(() => {
      const was = shownLast;
      shownLast = { by, ids };
      const same = shownLast.by.every((x, i) => x === was.by[i]);
      if (same) drop(was.ids, ids);
      if (adrift && gone && ids.includes(gone)) {
        // It came back (`u`, a refused write): so does the cursor.
        cur = gone;
        adrift = null;
      }
      if (cur && ids.includes(cur)) {
        if (view === 'board') curStage = stageOfPath(flowSteps, cur);
        return;
      }
      // It left, or a write put the cursor on an issue the filter hides.
      if (same && cur) {
        const to = takesPlace(was.ids, cur, ids);
        // Ciclo shows the other column too: the cursor goes with its issue.
        if (view === 'cycle' && cols && !anchor && (cycCol === 0 ? [...cols.cycle, ...cols.carried] : cols.backlog).some((r) => r.path === cur)) {
          back = to && { col: cycCol, path: to.id };
          cycCol = cycCol === 0 ? 1 : 0;
          adrift = null;
          return reveal(cur);
        }
        if (view !== 'list' || !foldedHead(cur)) {
          if (!adrift || !gone) gone = cur;
          cur = to?.id ?? null;
          adrift = to?.from ?? 'next';
          if (view === 'board') curStage = cur ? stageOfPath(flowSteps, cur) : (firstSlot(flowSteps)?.stage ?? null);
          return;
        }
      }
      if (view === 'board' && !cur && curStage && flowSteps.some((s) => s.stages.some((g) => g.id === curStage))) return;
      // Lista: a row hidden by a fold leaves the cursor on its group header.
      const head = view === 'list' ? foldedHead(cur) : undefined;
      // Nobody chose in an emptied list either: what arrives is not in hand.
      if (!same) adrift = null;
      if (head) cur = head.id;
      else cur = cursorIn(view, shared ?? '', ids.filter((x) => !x.startsWith('h:')), view === 'roadmap' && shared ? ancestorsOf(shared, store.rows) : []) || ids[0] || null;
      if (view === 'board') curStage = cur ? stageOfPath(flowSteps, cur) : (firstSlot(flowSteps)?.stage ?? null);
    });
  });

  /** Lista: the folded group that hides `path`. */
  function foldedHead(path: string | null): ListItem | undefined {
    if (!path || path.startsWith('h:')) return undefined;
    return listItems.find((i) => i.kind === 'head' && i.folded && listFold.has(i.id.slice(2)) && groupHas(i.id.slice(2), path));
  }

  /** Picked issues that left the view are not chosen any more. */
  function drop(was: readonly string[], ids: readonly string[]): void {
    const left = was.filter((x) => chosen.has(x) && !ids.includes(x));
    if (!left.length) return;
    chosen = new Set([...chosen].filter((x) => !left.includes(x)));
    if (ids.some((x) => chosen.has(x))) return;
    clearSel();
    gone = null;
    adrift = 'next';
  }

  function clearSel(): void {
    anchor = null;
    chosen = new Set();
  }

  /** The person moved while selecting: the range is taken again. */
  function grow(): void {
    const r = anchor && cur ? pickRange(stops, anchor, cur, chosen) : null;
    if (r) ({ anchor, picked: chosen } = r);
  }

  /** Lista: is `path` a row of group `gid` (folded rows are not drawn)? */
  function groupHas(gid: string, path: string): boolean {
    if (!reg) return false;
    return groupRows(hits, group, reg, projectMap, groupLabels).some((g) => g.id === gid && g.rows.some((r) => r.path === path));
  }

  // ---- cursor ----------------------------------------------------------------------

  /** The person puts the cursor there; `by: 'write'` when a write does. */
  function setCur(path: string | null, show = true, by: 'person' | 'write' = 'person'): void {
    cur = path;
    adrift = null;
    gone = null;
    // A Lista group header is a stop, not an issue: the shared cursor stays.
    if (path && !path.startsWith('h:')) shared = path;
    if (view === 'board' && path) curStage = stageOfPath(flowSteps, path) ?? curStage;
    if (by === 'person') grow();
    if (path && show) reveal(path);
  }

  function reveal(path: string): void {
    void tick().then(() => {
      listRef?.reveal(path);
      treeRef?.reveal(path);
      boardRef?.reveal(path);
      roadRef?.reveal(path);
      cycleRef?.reveal(path);
    });
  }

  /** A click on a row; with Shift it takes the rows in between. */
  function pickRow(r: Row, e: MouseEvent): void {
    // From the issue in hand; a neighbour nobody chose is no beginning.
    if (e.shiftKey) anchor ??= (adrift ? null : cur) ?? r.path;
    else clearSel();
    setCur(r.path, false);
    if (e.shiftKey) getSelection()?.removeAllRanges(); // the browser marks the text in between
    root?.focus({ preventScroll: true });
  }

  /** A click on a row's status: for the selection it belongs to, else for it alone. */
  function statusOf(r: Row): void {
    if (!chosen.has(r.path)) clearSel();
    setCur(r.path, false, 'write');
    openPicker('status');
  }

  function moveCur(d: number): void {
    // The cursor stands beside the gap its issue left: the first step takes this row.
    if (adrift && cur && (adrift === 'next' ? d > 0 : d < 0)) {
      d += adrift === 'next' ? -1 : 1;
      if (!d) return setCur(cur);
    }
    if (view === 'board') return nav.length ? moveCard(d) : undefined;
    const ids = stops;
    if (!ids.length) return;
    const i = ids.indexOf(cur ?? '');
    const to = Math.max(0, Math.min(ids.length - 1, i < 0 ? 0 : i + d));
    // Roadmap edges refuse with the notice (§3.2); the other lists stop quietly.
    if (view === 'roadmap' && i >= 0 && to === i && d !== 0) return refuse(d < 0 ? t.edge.firstBar : t.edge.lastBar);
    setCur(ids[to]);
  }

  /** Board: j / k walk the step's cards through its stacked stages (§12). */
  function moveCard(d: number): void {
    const at = slotNow();
    if (!at) return;
    goSlot(flowVertical(flowSteps, at, d));
  }

  function slotNow(): Slot | null {
    const st = cur ? stageOfPath(flowSteps, cur) : curStage;
    return st ? { stage: st, path: cur } : firstSlot(flowSteps);
  }

  function goSlot(s: Slot): void {
    curStage = s.stage;
    if (s.path) setCur(s.path);
    else {
      cur = null;
      adrift = null;
      clearSel();
    }
  }

  function columnOf(path: string | null): Column | null {
    return columns.find((c) => c.rows.some((r) => r.path === path)) ?? null;
  }

  /** Board: h / l hop steps; each step remembers its card by id (§12). */
  function moveCol(d: number): void {
    const at = slotNow();
    if (!at) return;
    const to = flowHorizontal(flowSteps, at, d, flowMemory);
    if (to.stage === at.stage && to.path === at.path) return refuse(d < 0 ? t.edge.firstColumn : t.edge.lastColumn);
    goSlot(to);
  }

  /** A key that cannot act here: one damped shake of the body and a margin
   *  notice (§3.1; Reduce Motion: the notice only). */
  function refuse(text: string, ms?: number): void {
    refuseShake(root?.querySelector('.p2-body'));
    say(text, ms);
  }

  function say(text: string, ms = 1200): void {
    notice = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ''), ms);
  }

  function pageBy(n: number): void {
    const k = (view === 'tree' ? treeRef?.page() : view === 'roadmap' ? roadRef?.page() : view === 'cycle' ? cycleRef?.page() : listRef?.page()) ?? 10;
    moveCur(n * k);
  }

  // ---- views, lens, group ----------------------------------------------------------

  /** A view change updates the pane's history entry, never pushes (§5);
   *  filter, lens, grouping, cursor issue and the panel stay. */
  function setView(v: ViewId): void {
    if (v === view) return;
    // The body slides along the bar's axis (≤ 220 ms, never under Reduce Motion).
    const dir = digitOf(v) >= digitOf(view) ? 1 : -1;
    view = v;
    if (motionAllowed()) {
      void tick().then(() => animate(root?.querySelector('.p2-body'), [{ opacity: 0, transform: `translateX(${dir * 16}px)` }, { opacity: 1, transform: 'none' }], Math.min(220, SPRING.glide.ms), SPRING.glide.easing));
    }
    try {
      localStorage.setItem(displayKey(), v);
    } catch {
      /* storage unavailable */
    }
    p.ontab?.(v);
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  /** `v`: the view picker; the first press on a device says what changed. */
  function openViews(): void {
    try {
      if (!localStorage.getItem('lumi.p2.vNotice')) {
        localStorage.setItem('lumi.p2.vNotice', '1');
        say(t.views.vNotice);
      }
    } catch {
      /* storage unavailable */
    }
    viewPick = true;
  }

  function viewPicked(id: ViewId | 'overview'): void {
    viewPick = false;
    if (id === 'overview') return void openOverview();
    setView(id);
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  // The pane's history entry follows the filter, grouping and cursor issue (§5).
  const report = reporter((s) => root && projectPane.report(root, p.noteID, s));
  $effect(() => report.schedule({ filter: filterText, group, cursor: shared, ...(cyclePath ? { cycle: cyclePath } : {}) }));
  onDestroy(() => report.flush());

  function lens(l: Lens): void {
    filterText = LENS_QUERY[l];
    filterTouched = true;
    clearSel();
  }

  /** `s g`: the grouping picker (§7); it applies to Lista only. */
  function openGroups(): void {
    if (view !== 'list') return say(t.group.listOnly);
    groupPick = true;
  }

  function groupPicked(id: string): void {
    groupPick = false;
    void tick().then(() => root?.focus({ preventScroll: true }));
    if (!GROUPS.includes(id as GroupBy) || id === group) return;
    group = id as GroupBy;
    listFold = new Set();
    say(fmt(t.group.now, { by: t.group.names[group] }));
  }

  /** `s s`: the current filter becomes the project's default (`note.meta.set` of `filter`). */
  function saveFilter(): void {
    if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
    const nid = paneNotes().find((n) => n.path === store.project)?.id;
    if (!nid) return refuse(t.pane.noteNotFound);
    const f = filterText.trim();
    if ((store.current?.filter ?? '') === f) return say(t.group.saveNothing);
    void store.mutate({ calls: [{ op: 'note.meta.set', note: nid, args: f ? { set: { filter: f } } : { unset: ['filter'] } }], label: t.group.saved });
  }

  // ---- opening notes ----------------------------------------------------------------

  function openPath(path: string, split = false): void {
    const id = paneNotes().find((n) => n.path === path)?.id;
    if (!id) return void toasts.push(t.pane.noteNotFound, 'warn');
    // The entry takes the cursor before the issue is pushed (Ctrl-o comes back to it).
    report.flush();
    if (p.opennote) p.opennote(id, split);
    else p.openLink('/' + path, split ? 'vsplit' : 'current');
  }

  // ---- the side panel (SPEC-NAVEGACAO §4) -------------------------------------------------
  function panelItem(r: Row | null): PanelItem | null {
    const n = r ? paneNotes().find((x) => x.path === r.path) : null;
    return r && n ? { vault: p.vaultID, noteID: n.id, path: r.path, title: r.title } : null;
  }
  /** Roadmap: the panel shows the selected bar's issue or release (§4). */
  function panelAt(path: string | null): PanelItem | null {
    if (!path || path.startsWith('h:')) return null;
    const r = store.rows.find((x) => x.path === path);
    if (r) return panelItem(r);
    const rel = store.releases.find((x) => x.path === path);
    const n = rel ? paneNotes().find((x) => x.path === path) : null;
    return rel && n ? { vault: p.vaultID, noteID: n.id, path, title: rel.title } : null;
  }
  const panelSource = {
    // Relatórios shows no row: the panel takes the shared cursor issue.
    current: () => (view === 'roadmap' ? panelAt(cur) : panelItem(curRow ?? store.rows.find((r) => r.path === shared) ?? null)),
    focusBack: () => void tick().then(() => root?.focus({ preventScroll: true })),
    // The panel docks inside this pane (SPEC-NAVEGACAO-PROJETOS §3.2).
    host: () => root,
  };
  // The panel previews the selection: it follows the cursor.
  $effect(() => {
    const it = view === 'roadmap' ? panelAt(cur) : panelItem(curRow);
    untrack(() => {
      // It stays on the issue in hand, never goes to one nobody chose.
      if (panel.item?.vault === p.vaultID && !adrift) panel.follow(it);
    });
  });
  onMount(() => {
    panel.source = panelSource;
  });
  onDestroy(() => {
    if (panel.source === panelSource) {
      panel.source = null;
      panel.close();
    }
  });

  function openRow(r: Row, split = false): void {
    openPath(r.path, split);
  }

  /** Visão geral (the `v` picker's seventh row): a push entry; turned on first when needed. */
  async function openOverview(): Promise<void> {
    if (busy || store.overview) return;
    busy = true;
    try {
      const ov = store.projects.find((x) => x.overview);
      if (ov) return openPath(ov.path);
      if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
      const r = await enableOverview(p.vaultID);
      if ('error' in r) return void toasts.push(r.error, 'warn');
      toasts.push(t.overview.enabled);
      await store.reload();
      openPath(r.path);
    } finally {
      busy = false;
    }
  }

  // ---- hands ---------------------------------------------------------------------------

  /** The rows a hand acts on: the selected ones this view shows, else the
   *  cursor row. A selection with none left never falls back to the cursor. */
  function targets(): Row[] {
    if (anchor && view !== 'roadmap') return nav.filter((r) => chosen.has(r.path));
    return curRow ? [curRow] : [];
  }

  /** The cursor's issue left and the person chose no other yet. `cursor`: for
   *  the hands that take the cursor's issue also while others are selected. */
  function none(cursor = false): boolean {
    if (!adrift || (!cursor && anchor && targets().length)) return false;
    refuse(t.edge.left, 2400);
    return true;
  }

  function guard(): Row[] | null {
    if (readOnly) {
      toasts.push(t.pane.readOnly, 'warn');
      return null;
    }
    if (none()) return null;
    const ts = targets();
    if (!ts.length) {
      toasts.push(t.pane.noItem, 'warn');
      return null;
    }
    // The issue in hand is the shared one, also where the view chose it (§2).
    if (!anchor && ts[0]) shared = ts[0].path;
    return ts;
  }

  const sfx = (rs: readonly Row[], what: string): string => (rs.length === 1 ? `${rs[0].key} · ${what}` : plural(t.pane.manyUpdated, rs.length) + ' · ' + what);

  function openPicker(kind: NonNullable<typeof picker>['kind']): void {
    const rows = guard();
    if (!rows) return;
    picker = { kind, rows };
  }

  /** Done toggle: closes with the first `done` status, reopens with the first `todo`. */
  function toggleDone(rows = guard()): void {
    if (!rows || !reg) return;
    const closing = !categoryClosed(rows[0].category);
    const s = closing ? reg.firstOf('done') : reg.firstOf('todo');
    if (!s) return;
    void store.setMany(rows, 'status', s.id, sfx(rows, s.name));
    clearSel();
  }

  function askCancel(): void {
    const rows = guard();
    if (rows) confirm = rows;
  }

  function doCancel(asked: Row[]): void {
    const s = reg?.firstOf('canceled');
    if (!reg || !s) return void toasts.push(t.pane.noCanceled, 'warn');
    const rows = changedBy(still(asked), 'status', s.id, reg, store.rows);
    if (rows.length) void store.setMany(rows, 'status', s.id, sfx(rows, s.name));
    clearSel();
  }

  function yank(): void {
    const r = curRow;
    if (!r) return;
    const stem = (r.path.split('/').pop() ?? r.path).replace(/\.md$/, '');
    void navigator.clipboard?.writeText(`[[${stem}]]`).then(
      () => toasts.push(fmt(t.pane.copied, { key: r.key || stem })),
      () => toasts.push(t.pane.copyFailed, 'warn'),
    );
  }

  /** J / K: one place down / up among the rows of the same list. */
  function reorder(dir: 'up' | 'down'): void {
    const rows = guard();
    if (!rows || rows.length !== 1) return;
    const r = rows[0];
    const sibs = view === 'board' ? (columnOf(r.path)?.rows ?? []) : view === 'list' && group === 'status' ? (listItems.flatMap((i) => (i.kind === 'row' ? [i.row] : [])).filter((x) => x.status === r.status)) : nav;
    const i = sibs.findIndex((x) => x.path === r.path);
    const to = sibs[i + (dir === 'down' ? 1 : -1)];
    if (!to) return;
    void store.move(r, dir === 'down' ? { after: to } : { before: to }, sfx(rows, t.pane.moved));
  }

  /** H / L: the previous / next status (a column on the board). */
  function shiftStatus(dir: 'left' | 'right'): void {
    const rows = guard();
    if (!rows || !reg) return;
    const order = reg.statuses.filter((s) => s.category !== 'canceled');
    const r = rows[0];
    const i = order.findIndex((s) => s.id === reg.status(r.status)?.id);
    const to = order[Math.max(0, Math.min(order.length - 1, (i < 0 ? 0 : i) + (dir === 'right' ? 1 : -1)))];
    if (!to || to.id === reg.status(r.status)?.id) return;
    void store.setMany(rows, 'status', to.id, sfx(rows, to.name));
    if (cur) reveal(cur);
  }

  function onDropCard(path: string, col: Column, before?: Row): void {
    if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
    const r = store.rows.find((x) => x.path === path);
    if (!r) return;
    const st = col.other ? undefined : col.id;
    const same = reg?.status(r.status)?.id === st;
    const last = [...col.rows].reverse().find((x) => x.path !== path);
    const o: { status?: string; before?: Row; after?: Row } = {};
    if (st && !same) o.status = st;
    if (before) o.before = before;
    else if (last) o.after = last;
    if (!o.status && !o.before && !o.after) return;
    setCur(path, false, 'write');
    void store.move(r, o, `${r.key} · ${col.label}`);
  }

  // ---- the flow (SPEC-QUADRO-VIVO §4) ------------------------------------------------------

  /** H / L / J / K on the focused card: follow the transitions. */
  function flowGesture(key: 'H' | 'L' | 'J' | 'K'): void {
    const rows = guard();
    if (!rows || !reg) return;
    const r = rows[0];
    const s = reg.status(r.status);
    if (!s || s.category === 'canceled') return;
    if (view === 'board' && stageOfPath(flowSteps, r.path) === '~other') return; // "Outros" is outside the flow: use m
    if (key === 'J' || key === 'K') {
      // Reorder inside the stage; past its edge, into the stacked stage.
      const peers = flowSteps.flatMap((x) => x.stages).find((g) => g.id === s.id)?.rows ?? (view === 'list' ? nav.filter((x) => x.status === r.status) : []);
      const i = peers.findIndex((x) => x.path === r.path);
      const to = peers[i + (key === 'J' ? 1 : -1)];
      if (to) return void store.move(r, key === 'J' ? { after: to } : { before: to }, sfx(rows, t.pane.moved));
      if (view !== 'board') return;
    }
    const st = statsOfRow(r);
    const o = flowResolve(flowList, policy, s.id, key, st?.trail);
    const targetRows = (id: string) => flowSteps.flatMap((x) => x.stages).find((g) => g.id === id)?.rows ?? [];
    const place = (id: string): { before?: Row; after?: Row } | undefined => {
      const tr = targetRows(id).filter((x) => x.path !== r.path);
      if (!tr.length) return undefined;
      return key === 'J' ? { before: tr[0] } : { after: tr[tr.length - 1] };
    };
    switch (o.action) {
      case 'none':
        if (o.reason === 'start') toasts.push(tq.move.start, 'info');
        else if (o.reason === 'no_forward') toasts.push(tq.move.noNext, 'info');
        return;
      case 'pick':
        return openFlowPicker(o.targets ?? [], key === 'L' ? tq.move.forwardTitle : tq.move.backTitle);
      default:
        applyOutcome(r, o, o.to ? place(o.to) : undefined);
    }
  }

  const nameOfStatus = (id: string): string => reg?.status(id)?.name ?? id;

  /** The policy of an outcome: move (with its toast), ask inline, or refuse. */
  function applyOutcome(r: Row, o: FlowOutcome, place?: { before?: Row; after?: Row }): Promise<boolean> | undefined {
    if (!o.to || !reg) return;
    const from = reg.status(r.status)?.id ?? r.status;
    if (o.action === 'refuse') return void toasts.push(fmt(tq.move.blocked, { from: nameOfStatus(from), to: nameOfStatus(o.to) }), 'warn');
    if (o.action === 'confirm') {
      flowAsk = { row: r, to: o.to, o, place };
      return;
    }
    return doMove(r, o.to, o, place);
  }

  /** Yes to "from X to Y": when it is not on X any more, the move is checked again. */
  function askedMove(fa: NonNullable<typeof flowAsk>): void {
    const [row] = still([fa.row]);
    if (!row || !reg) return;
    const from = reg.status(row.status)?.id ?? row.status;
    if (from === (reg.status(fa.row.status)?.id ?? fa.row.status)) return void doMove(row, fa.to, fa.o, fa.place);
    if (from !== fa.to) void applyOutcome(row, flowCheck(flowList, policy, from, fa.to), fa.place);
  }

  function doMove(r: Row, to: string, o: FlowOutcome, place?: { before?: Row; after?: Row }): Promise<boolean> | undefined {
    if (!reg) return;
    const from = reg.status(r.status)?.id ?? r.status;
    const nid = noteIdOf(r.path);
    const st = nid ? issueStats.get(nid) : null;
    const key = r.key || stem(r.path);
    let label: string;
    if (o.in_flow === false) label = o.return ? fmt(tq.move.reopened, { key, from: nameOfStatus(from), to: nameOfStatus(to) }) : fmt(tq.move.offFlow, { from: nameOfStatus(from), to: nameOfStatus(to) });
    else if (o.return) label = fmt(tq.move.returned, { key, to: nameOfStatus(to), n: trailReturns(st?.trail) + 1 });
    else label = fmt(tq.move.moved, { key, to: nameOfStatus(to) });
    // The trail the executor will write, painted now (§5.2).
    if (nid && st) {
      const tr = trailRecord(flowList, st.trail, from, to, new Date());
      if (tr) issueStats.put(nid, { ...st, trail: tr, returns: trailReturns(tr) });
    }
    setCur(r.path, false, 'write');
    const moved = store.move(r, { status: to, ...(place ?? {}) }, label);
    if (o.return && o.in_flow !== false) void tick().then(() => boardRef?.pulse(from, to));
    reveal(r.path);
    return moved;
  }

  /** Drag: the same checks as the keys (§4.1). */
  function dragCheck(from: string, to: string): 'in' | 'off' | 'block' {
    if (from === '~other' || to === '~other') return 'in';
    return flowVerdict(flowCheck(flowList, policy, from, to));
  }

  /** A card dragged out of the board onto a pane opens its issue note. */
  function linkOfRow(r: Row): LinkDrag | null {
    const note = noteIdOf(r.path);
    return { vault: p.vaultID, path: r.path, ...(note ? { note } : {}) };
  }

  function onFlowDrop(path: string, stage: string, before?: Row): void {
    live?.dropped({ path, col: stage, before: before?.path }, flowDrop(path, stage, before));
    keepKeys();
  }
  function flowDrop(path: string, stage: string, before?: Row): Promise<boolean> | undefined {
    if (readOnly) {
      others.hand(false, readOnly);
      return void toasts.push(t.pane.readOnly, 'warn');
    }
    const r = others.drop(path, stage);
    if (!r || !reg || stage === '~other') return;
    const from = reg.status(r.status)?.id ?? r.status;
    const rowsTo = flowSteps.flatMap((x) => x.stages).find((g) => g.id === stage)?.rows.filter((x) => x.path !== path) ?? [];
    const place = before ? { before } : rowsTo.length ? { after: rowsTo[rowsTo.length - 1] } : undefined;
    if (from === stage) {
      return place && store.move(r, place, `${r.key} · ${t.pane.moved}`);
    }
    return applyOutcome(r, flowCheck(flowList, policy, from, stage), place);
  }

  /** `m`: the flow-aware picker; with `ids`, only those (H / L with several targets). */
  function openFlowPicker(ids?: string[], title = tq.move.pickTitle): void {
    const rows = guard();
    if (!rows || !reg) return;
    const r = rows[0];
    const cur0 = reg.status(r.status);
    const canc = (id: string) => reg?.status(id)?.category === 'canceled';
    const list = ids ? ids.map((id) => ({ id, off: false })) : flowPicker(flowList, cur0?.id ?? r.status);
    const items: FlowPickItem[] = list.map((x) => {
      const s = reg!.status(x.id);
      return { id: x.id, name: s?.name ?? x.id, color: stageColor(s), off: canc(x.id) || cur0?.category === 'canceled' ? null : x.off };
    });
    const anchor = root?.querySelector<HTMLElement>(`[data-card="${CSS.escape(r.path)}"], [data-path="${CSS.escape(r.path)}"]`)?.getBoundingClientRect() ?? null;
    flowPick = { row: r, title, items, anchor };
  }

  function flowPicked(id: string): void {
    const fp = flowPick;
    flowPick = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
    if (!fp || !reg) return;
    const [row] = still([fp.row]);
    if (!row) return;
    const from = reg.status(row.status)?.id ?? row.status;
    if (id === from) return;
    applyOutcome(row, flowCheck(flowList, policy, from, id));
  }

  // ---- tasks on cards (§9.1, E16) ------------------------------------------------------------

  async function statsFor(r: Row): Promise<IssueStats | null> {
    const nid = noteIdOf(r.path);
    if (!nid) return null;
    const have = issueStats.get(nid);
    if (have) return have;
    try {
      const { loadNote } = await import('../../lib/note-content.ts');
      const n = await loadNote(p.vaultID, nid);
      const s = statsOf(n.content.body ?? '', (n.content.frontmatter as Record<string, unknown> | null)?.trail, p.vaultID);
      issueStats.put(nid, s);
      return s;
    } catch {
      return null;
    }
  }

  /** One task write on an issue note (`task.setStatus`), executor-planned:
   *  the follow rule rides in the same changeset (§8.3), one undo. */
  async function taskWrite(r: Row, st: IssueStats, line: number, change: TaskStatusChange, label: string): Promise<void> {
    const nid = noteIdOf(r.path);
    if (!nid) return;
    const ls = scanMarkdown(st.body);
    const idx = line - 1;
    if (!ls[idx] || !isTask(ls[idx])) return void toasts.push(tq.tasks.failed, 'warn');
    const call = { op: 'task.setStatus' as const, args: { task: lineAddrOf(ls, idx, isTask), ...change } };
    // Optimistic paint of the bar (the status follows when the executor answers).
    const plan = planTaskStatus(st.body, call, { task_statuses: taskStatuses.ctx(p.vaultID) });
    if (plan.ok) {
      const body = applyEdits(st.body, plan.edits);
      issueStats.put(nid, { ...statsOf(body, st.trail, p.vaultID), updatedAt: st.updatedAt });
    }
    let follow: { from?: string; to?: string; trigger?: string } | null = null;
    const ok = await store.mutate({
      calls: [{ op: 'task.setStatus', note: nid, args: call.args }],
      label,
      onResult: (res, rows) => {
        follow = ((res as { follow?: typeof follow } | null)?.follow ?? null) as typeof follow;
        return rows;
      },
    });
    if (!ok) issueStats.put(nid, st);
    const f = follow as { from?: string; to?: string; trigger?: string } | null;
    if (ok && f?.to) {
      const rule = f.trigger === 'all_done' ? tq.tasks.ruleAllDone : f.trigger === 'reopened' ? tq.tasks.ruleReopened : tq.tasks.ruleStarted;
      toasts.push(fmt(tq.tasks.rule, { rule, to: nameOfStatus(f.to) }), 'info');
    }
  }

  /** `x` / `gt` on a card: advance its next task; no task: concluir / reabrir. */
  async function advanceTask(): Promise<void> {
    const rows = guard();
    if (!rows) return;
    if (rows.length > 1) return toggleDone(rows);
    const r = rows[0];
    const st = await statsFor(r);
    if (!st || st.tasks.total + st.tasks.canceled === 0) return toggleDone(rows);
    if (!st.next) return void toasts.push(tq.tasks.allDone, 'info');
    const text = st.body.split('\n')[st.next.line - 1]?.replace(/^\s*[-*+]\s+\[.\]\s*/, '').slice(0, 48) ?? '';
    await taskWrite(r, st, st.next.line, { cycle: true }, fmt(tq.tasks.advanced, { key: r.key || stem(r.path), task: text }));
  }

  /** `X` on a card: cancel its next open task (SPEC-QUADRO-VIVO §9.2). */
  async function cancelTask(): Promise<void> {
    const rows = guard();
    if (!rows) return;
    const r = rows[0];
    const st = await statsFor(r);
    if (!st?.next) return void toasts.push(tq.tasks.noneToCancel, 'info');
    const sym = taskStatuses.list(p.vaultID).find((x) => x.type === 'CANCELLED')?.symbol ?? '-';
    await taskWrite(r, st, st.next.line, { symbol: sym }, tq.tasks.canceled);
  }

  /** `Space t r` on a card (§9.3): the recurrence editor on its next task. */
  async function repeatTask(): Promise<void> {
    const rows = guard();
    if (!rows) return;
    const r = rows[0];
    const nid = noteIdOf(r.path);
    const st = await statsFor(r);
    if (!st?.next || !nid) return void toasts.push(tq.recur.noTask, 'info');
    const ls = scanMarkdown(st.body);
    const idx = st.next.line - 1;
    const [{ openRecurrenceEditor }, { lineDates, planRecurrence }] = await Promise.all([import('../../lib/recurrence/open.ts'), import('../../lib/recurrence/task-write.ts')]);
    const cur = lineDates(st.body.split('\n')[idx] ?? '');
    const d = new Date();
    const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const el = document.querySelector<HTMLElement>(`[data-card="${CSS.escape(r.path)}"]`);
    const res = await openRecurrenceEditor({ current: cur.current, due: cur.due, today, anchor: el });
    if (!res) return;
    const plan = planRecurrence(st.body, lineAddrOf(ls, idx, isTask), res, { task_statuses: taskStatuses.ctx(p.vaultID) });
    if (!plan) return void toasts.push(tq.tasks.failed, 'warn');
    issueStats.put(nid, { ...statsOf(plan.text, st.trail, p.vaultID), updatedAt: st.updatedAt });
    await store.mutate({ calls: plan.calls.map((c) => ({ ...c, note: nid })), label: tq.recur.title });
  }

  // Option A (SPEC-PROJECTS-V2 §3.4 decision 4): a migrated book whose
  // references are still wikilinks is offered the conversion once per book
  // and device; nothing converts by itself (the tab previews first).
  $effect(() => {
    if (!store.rows.some((r) => r.legacyRefs)) return;
    const k = 'lumi.refpaths.offered:' + p.vaultID;
    try {
      if (localStorage.getItem(k)) return;
      localStorage.setItem(k, '1');
    } catch {
      return;
    }
    untrack(() => toasts.push(tq.refs.offer, 'info', 12000, { label: tq.refs.open, run: () => (books.pendingSettingsTab = 'projects') }));
  });

  // §4: the body keeps at least 320 px beside the panel, else the panel overlays.

  /** `C`: the panel, focused in its composer. */
  function newComment(): void {
    if (none(true)) return;
    const it = panelItem(curRow);
    if (!it) return void toasts.push(tq.move.noCard, 'warn');
    panel.show(it, true);
    panel.compose++;
  }

  // The board makes room for the panel (LUMI-250): its viewport insets by
  // the panel's width instead of being covered; the focused card stays in view.
  // Lista and Árvore make room too (SPEC-NAVEGACAO-PROJETOS §4): the
  // body keeps at least 320 px beside the panel, else the panel overlays.
  $effect(() => {
    const open = panel.open && (view === 'board' || view === 'list' || view === 'tree' || view === 'roadmap');
    void panel.shownWidth;
    void panel.dock;
    untrack(() => {
      if (!open) {
        inset = 0;
        return;
      }
      void tick().then(() => {
        inset = insetOf(root);
        if (cur) setTimeout(() => (view === 'board' ? boardRef : view === 'tree' ? treeRef : view === 'roadmap' ? roadRef : listRef)?.reveal(cur!), 60);
      });
    });
  });

  // ---- picker -------------------------------------------------------------------------------

  const pickerItems = $derived.by((): { title: string; items: PickItem[]; multi?: boolean; checked?: string[]; current?: string | null; empty?: string } | null => {
    if (!picker || !reg) return null;
    const r0 = picker.rows[0];
    // Several issues with different values have no current one.
    const current = picker.kind === 'projects' ? undefined : commonPick(asNow(picker.rows, store.rows), picker.kind, reg, store.rows);
    switch (picker.kind) {
      case 'status':
        return { title: t.picker.status, items: reg.statuses.map((s) => ({ id: s.id, label: s.name, cat: s.category })), current };
      case 'type':
        return { title: t.picker.type, items: [...reg.types].sort((a, b) => a.level - b.level).map((x) => ({ id: x.id, label: x.name, hint: 'L' + x.level })), current };
      case 'projects':
        return { title: t.picker.projects, multi: true, items: store.projectChoices().map((x) => ({ id: x.path, label: x.title })), checked: r0.projects };
      case 'parent': {
        const lvl = reg.level(r0.type).level;
        const bad = new Set(picker.rows.map((x) => x.path));
        const items = store.rows
          .filter((x) => !bad.has(x.path) && reg.level(x.type).level < lvl && x.category !== 'canceled')
          .map((x) => ({ id: x.key || x.path, label: `${x.key} ${x.title}`, hint: reg.type(x.type)?.name ?? x.type }));
        return { title: t.picker.parent, items, current, empty: t.picker.noParents };
      }
      case 'cycle':
        return { title: t.picker.cycle, items: [{ id: '', label: t.picker.noCycle }, ...store.cycleChoices().map((c) => ({ id: c.path, label: c.title, hint: c.start ? `${c.start} → ${c.end ?? ''}` : '' }))], current };
      case 'release':
        return { title: t.picker.release, items: [{ id: '', label: t.picker.noRelease }, ...store.releaseChoices().map((c) => ({ id: c.path, label: c.title, hint: c.due ?? '' }))], current };
    }
  });

  // ---- "Adicionar nota existente" (SPEC-PROJECTS-V2 §7.1) -----------------------------

  /** Notes that can still become issues: markdown, not an issue of the book, not a project note. */
  const adoptable = $derived.by((): PickItem[] => {
    if (!notePick) return [];
    const issue = new Set(store.rows.map((r) => r.path));
    const proj = new Set(store.projects.map((x) => x.path));
    return paneNotes()
      .filter((n) => n.kind !== 'canvas' && !issue.has(n.path) && !proj.has(n.path) && !/(^|\/)project\.md$/.test(n.path))
      .map((n) => ({ id: n.path, label: n.title || stem(n.path), hint: n.path }));
  });
  const stem = (x: string): string => (x.split('/').pop() ?? x).replace(/\.md$/, '');

  function openAdoptPicker(): void {
    if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
    notePick = true;
  }

  function adoptPicked(path: string): void {
    notePick = false;
    const n = paneNotes().find((x) => x.path === path);
    adoptHost.open({ vaultID: p.vaultID, notePath: path, noteID: n?.id, project: store.overview ? undefined : store.project, mode: 'adopt', ondone: () => void store.reload() });
  }

  function closeNotePick(): void {
    notePick = false;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  function closePicker(): void {
    picker = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  /** The issues a list or a question was opened for, as they are now: one that
   *  somebody took away is not written any more. */
  function still(opened: readonly Row[]): Row[] {
    const rows = asNow(opened, store.rows);
    if (!rows.length && opened.length === 1) refuse(t.edge.left, 2400);
    return rows;
  }

  function picked(id: string): void {
    const pk = picker;
    if (!pk) return;
    closePicker();
    if (pk.kind === 'projects' || !reg) return;
    // The value they have already: nothing to write.
    const rows = changedBy(still(pk.rows), pk.kind, id, reg, store.rows);
    if (!rows.length) return;
    const val = id === '' ? null : id;
    switch (pk.kind) {
      case 'status':
        return void store.setMany(rows, 'status', id, sfx(rows, reg?.status(id)?.name ?? id));
      case 'type':
        return void store.setMany(rows, 'type', id, sfx(rows, reg?.type(id)?.name ?? id));
      case 'parent':
        return void store.setMany(rows, 'parent', id, sfx(rows, t.fields.parent));
      case 'cycle':
        return void store.setMany(rows, 'cycle', val, sfx(rows, t.fields.cycle));
      case 'release':
        return void store.setMany(rows, 'release', val, sfx(rows, t.fields.release));
    }
  }

  function projectsPicked(ids: string[]): void {
    const pk = picker;
    if (!pk) return;
    closePicker();
    if (!ids.length) return void toasts.push(t.picker.needOne, 'warn');
    const had = new Set(pk.rows[0].projects);
    const add = ids.filter((x) => !had.has(x));
    const remove = [...had].filter((x) => !ids.includes(x));
    if (!add.length && !remove.length) return;
    const rows = still(pk.rows);
    if (rows.length) void store.setMany(rows, 'projects', { add, remove }, sfx(rows, t.fields.projects));
  }

  function clearParent(): void {
    const rows = guard();
    if (!rows) return;
    void store.setMany(rows, 'parent', null, sfx(rows, t.fields.parent));
  }

  // ---- capture ------------------------------------------------------------------------------

  function openCapture(mode: 'add' | 'child' | 'edit'): void {
    if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
    if (mode !== 'add' && none(true)) return;
    if (mode !== 'add' && !curRow) return void toasts.push(t.pane.noItem, 'warn');
    cap = { mode, row: mode === 'add' ? undefined : (curRow ?? undefined), text: mode === 'edit' ? (curRow?.title ?? '') : '' };
    void tick().then(() => capEl?.focus());
  }

  function closeCapture(): void {
    cap = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  async function submitCapture(): Promise<void> {
    const c = cap;
    if (!c || busy) return;
    const line = c.text.trim();
    if (!line) return closeCapture();
    busy = true;
    try {
      if (c.mode === 'edit' && c.row) {
        closeCapture();
        if (line !== c.row.title) await store.setMany([c.row], 'title', line, sfx([c.row], t.fields.title));
        return;
      }
      const r = await store.capture(line, c.mode === 'child' ? { parent: c.row } : { after: curRow ?? undefined });
      if (!r.ok) {
        if (cap) cap.error = r.error;
        return;
      }
      if (cap) {
        cap.text = '';
        cap.error = undefined;
      }
      if (r.path) setCur(r.path, true, 'write');
    } finally {
      busy = false;
    }
  }

  const preview = $derived.by(() => {
    if (!cap || cap.mode === 'edit') return null;
    const c = parseCaptureLabels(cap.text, store.model?.types, reg?.labels);
    const bits: string[] = [];
    if (c.type) bits.push(reg?.type(c.type)?.name ?? c.type);
    if (c.priority) bits.push(c.priority);
    if (c.assignee) bits.push('@' + c.assignee);
    if (c.est != null) bits.push('~' + c.est);
    for (const l of c.labels) bits.push('#' + l);
    for (const x of c.projects) bits.push('+' + x);
    if (c.parent) bits.push('>' + c.parent);
    return { title: c.title, bits, warnings: c.warnings };
  });

  // ---- fold --------------------------------------------------------------------------------

  function fold(op: 'open' | 'close' | 'toggle', path = cur): void {
    if (view === 'list') return foldGroup(op, path);
    if (view !== 'tree' || !path) return;
    const l = lines.find((x) => x.row.path === path);
    if (!l?.parent) return;
    const n = new Set(folded);
    const shut = n.has(path);
    if (op === 'toggle' ? shut : op === 'open') n.delete(path);
    else n.add(path);
    folded = n;
  }

  /** Lista `h` / `l` (§7): fold / unfold the group under the cursor; the
   *  cursor rests on its header. `h` on a folded header is the top level. */
  function foldGroup(op: 'open' | 'close' | 'toggle', at: string | null = cur): void {
    if (!at) return;
    if (group === 'none') return op === 'close' ? refuse(t.edge.topLevel) : undefined;
    const item = at.startsWith('h:') ? null : listItems.find((i) => i.kind === 'row' && i.row.path === at);
    const gid = at.startsWith('h:') ? at.slice(2) : item?.kind === 'row' ? item.gid : null;
    if (!gid) return;
    const shut = listFold.has(gid);
    const want = op === 'toggle' ? !shut : op === 'close';
    if (want === shut) {
      if (op === 'close' && at.startsWith('h:')) refuse(t.edge.topLevel);
      else if (op === 'close') setCur('h:' + gid);
      return;
    }
    const n = new Set(listFold);
    if (want) n.add(gid);
    else n.delete(gid);
    listFold = n;
    setCur('h:' + gid);
  }

  function toggleColumn(id: string): void {
    const n = new Set(expanded);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    expanded = n;
  }

  // ---- keys ---------------------------------------------------------------------------------

  function run(c: P2Command): void {
    const a = c.args ?? {};
    switch (c.command) {
      case 'cursor.down':
        if (view === 'reports') return chartStep(Number(a.n ?? 1));
        return moveCur(Number(a.n ?? 1));
      case 'cursor.up':
        if (view === 'reports') return chartStep(-Number(a.n ?? 1));
        return moveCur(-Number(a.n ?? 1));
      case 'cursor.top':
        if (view === 'board') return void (slotNow() && goSlot(flowEdge(flowSteps, slotNow()!, true)));
        return setCur(stops[0] ?? null);
      case 'cursor.bottom':
        if (view === 'board') return void (slotNow() && goSlot(flowEdge(flowSteps, slotNow()!, false)));
        return setCur(stops[stops.length - 1] ?? null);
      case 'scroll.half':
        return pageBy(Number(a.n ?? 1));
      case 'cursor.left':
        if (view === 'cycle') return cycleColumn(0);
        return view === 'board' ? moveCol(-Number(a.n ?? 1)) : view === 'tree' ? treeLeft() : view === 'list' ? foldGroup('close') : undefined;
      case 'cursor.right':
        if (view === 'cycle') return cycleColumn(1);
        return view === 'board' ? moveCol(Number(a.n ?? 1)) : view === 'tree' ? fold('open') : view === 'list' ? foldGroup('open') : undefined;
      case 'project.date.shift':
        return shiftDates(a.edge === 'end' ? 'end' : 'both', Number(a.n ?? 1));
      case 'project.zoom':
        return setZoom(a.dir === 'in' ? 'weeks' : 'months');
      case 'project.today':
        return void roadRef?.scrollToday();
      case 'project.filter.save':
        return saveFilter();
      case 'explorer.filter':
        return void filterEl?.focus();
      case 'explorer.match.next':
        return moveCur(1);
      case 'explorer.match.prev':
        return moveCur(-1);
      case 'project.tab':
        if (c.notice) say(t.views.rNotice);
        return setView(a.view as ViewId);
      case 'project.tab.next':
      case 'project.tab.prev':
        return setView(stepView(view, c.command === 'project.tab.next' ? 1 : -1));
      case 'project.views':
        return openViews();
      case 'cycle.goto':
        return void withCycles(() => (a.name != null ? gotoName(String(a.name)) : gotoNumber(Number(a.n))));
      case 'cycle.pick':
        if (a.n != null) return void withCycles(() => gotoNumber(Number(a.n)));
        return void withCycles(() => (cyclePick = { query: '' }));
      case 'cycle.prev':
      case 'cycle.next':
        return void withCycles(() => stepBy((c.command === 'cycle.prev' ? -1 : 1) * Number(a.n ?? 1)));
      case 'cycle.active':
        return void withCycles(() => {
          const i = activeIndex(cycList);
          viewCycle(i >= 0 ? i : defaultIndex(cycList));
        });
      case 'cycle.new':
        return openNewCycle();
      case 'cycle.start':
        return startCycle();
      case 'cycle.close':
        return void askClose();
      case 'cycle.plan':
        return planCycle(a.dir === 'out' ? 'out' : 'in');
      case 'project.chart.prev':
        return chartStep(-1);
      case 'project.chart.next':
        return chartStep(1);
      case 'project.chart.table':
        return void reportsRef?.table();
      case 'mode.escape':
        return clearSel();
      case 'panel.close':
        panel.close();
        return void tick().then(() => root?.focus({ preventScroll: true }));
      case 'refuse':
        return refuse(t.edge.noIssue);
      case 'noop':
        return;
      case 'panel.toggle':
        return panel.toggle();
      case 'panel.focus':
        return panel.focusIn();
      case 'panel.dock':
        return panel.setDock(a.side === 'left' ? 'left' : 'right');
      case 'project.lens':
        return lens(a.lens as Lens);
      case 'project.group':
        return openGroups();
      case 'board.card.move':
        if (view === 'board' && targets().length <= 1) return flowGesture(a.dir === 'left' ? 'H' : a.dir === 'right' ? 'L' : a.dir === 'down' ? 'J' : 'K');
        if (a.dir === 'left' || a.dir === 'right') return view === 'list' && targets().length <= 1 ? flowGesture(a.dir === 'left' ? 'H' : 'L') : shiftStatus(a.dir);
        return reorder(a.dir === 'down' ? 'down' : 'up');
      case 'card.advance':
        return void advanceTask();
      case 'task.cancel':
        return void cancelTask();
      case 'comment.new':
        return newComment();
      case 'task.recurrence.edit':
        return void repeatTask();
      case 'project.item.open':
        if (view === 'roadmap' && cur && !curRow) return openPath(cur, a.split !== 'none');
        return curRow ? openRow(curRow, a.split !== 'none') : undefined;
      case 'project.item.toggle':
        return toggleDone();
      case 'task.status.pick':
        return targets().length === 1 ? openFlowPicker() : openPicker('status');
      case 'issue.type':
        return openPicker('type');
      case 'issue.projects':
        return openPicker('projects');
      case 'issue.parent':
        return a.action === 'clear' ? clearParent() : openPicker('parent');
      case 'issue.cycle':
        return openPicker('cycle');
      case 'issue.release':
        return openPicker('release');
      case 'project.select':
        if (anchor || !cur) return clearSel();
        anchor = cur;
        adrift = null;
        return grow();
      case 'project.item.delete':
        return askCancel();
      case 'project.item.yank':
        return yank();
      case 'project.item.edit':
        return openCapture('edit');
      case 'project.item.add':
        return openCapture(a.child ? 'child' : 'add');
      case 'project.fold':
        return fold(a.op as 'open' | 'close' | 'toggle');
      case 'history.undo':
        return void store.undo();
      case 'history.redo':
        return void store.redo();
    }
  }

  /** Tree `h`: fold an open parent, else hop to the parent row. */
  function treeLeft(): void {
    const l = lines.find((x) => x.row.path === cur);
    if (!l) return;
    if (l.parent && !l.folded) return fold('close');
    const at = lines.indexOf(l);
    for (let i = at - 1; i >= 0; i--) {
      if (lines[i].depth < l.depth && !lines[i].ghost) return setCur(lines[i].row.path);
    }
  }

  // ---- Ciclo (N3) -------------------------------------------------------------------------

  // Ciclo, Relatórios and the cycle jumps read the summary; it follows the
  // index (each reload bumps `rev`), throttled to one read per 2 s.
  let cycLoaded = false;
  $effect(() => {
    const need = view === 'cycle' || view === 'reports';
    void store.rev;
    if (!need || !store.model || store.model.model !== 2) return;
    untrack(() => {
      if (!cycLoaded) {
        cycLoaded = true;
        void cyc.load(cyclePath ?? '', view === 'reports');
      } else cyc.refresh();
    });
  });
  $effect(() => {
    const path = viewedCycle?.path;
    if (!path || (view !== 'cycle' && view !== 'reports')) return;
    untrack(() => void cyc.view(path));
  });
  $effect(() => {
    if (view === 'reports' && store.model?.model === 2) untrack(() => void cyc.wantCounts());
  });
  onDestroy(() => cyc.destroy());

  /** Runs `fn` once the cycles are known (a jump from another view loads them first). */
  async function withCycles(fn: () => void): Promise<void> {
    if (!cyc.summary) {
      cycLoaded = true;
      await cyc.load(cyclePath ?? '', view === 'reports');
    }
    fn();
  }

  /** Views cycle `i`; from another view it opens Ciclo there (§6.2). The
   *  cursor stays in its column on the same row index, clamped. */
  function viewCycle(i: number): void {
    const c = cycList[i];
    if (!c || c.path === viewedCycle?.path) return;
    const at = view === 'cycle' && cycCol === 1 ? nav.findIndex((r) => r.path === cur) : -1;
    cyclePath = c.path;
    back = null;
    clearSel();
    if (view !== 'cycle' && view !== 'reports') return setView('cycle');
    if (at >= 0)
      void tick().then(() => {
        if (cycCol === 1 && nav.length) setCur(nav[Math.min(at, nav.length - 1)].path);
      });
  }

  // Landing in Ciclo (§3.1): the column that holds the cursor issue, else the
  // cycle's, else the Backlog when the cycle has nothing yet.
  let landed = false;
  $effect(() => {
    const ready = view === 'cycle' && !!cols && !cyc.calculating;
    untrack(() => {
      if (!ready) {
        if (view !== 'cycle') landed = false;
        return;
      }
      if (landed) return;
      landed = true;
      const inCycle = [...cols!.cycle, ...cols!.carried];
      if (shared && cols!.backlog.some((r) => r.path === shared)) cycCol = 0;
      else if (shared && inCycle.some((r) => r.path === shared)) cycCol = 1;
      else cycCol = inCycle.length || !cols!.backlog.length ? 1 : 0;
    });
  });

  function stepBy(by: number): void {
    const s = stepCycle(cycList.length, viewedIdx, by);
    if (s.edge === 'none') return refuse(tc.edge.noCycles);
    if (s.edge) return refuse(s.edge === 'first' ? tc.edge.firstCycle : tc.edge.lastCycle);
    viewCycle(s.to);
  }

  function gotoNumber(n: number): void {
    const r = resolveNumber(cycList, n);
    if ('index' in r) return viewCycle(r.index);
    // From another view a refused jump stays put with the notice (§6.3).
    if (!r.error.first) return refuse(tc.edge.noCycles);
    refuse(fmt(tc.edge.jumpRefused, { n, range: r.error.first === r.error.last ? r.error.first : fmt(tc.ruler.range, { first: r.error.first, last: r.error.last }) }));
  }

  function gotoName(name: string): void {
    const i = resolveName(cycList, name);
    if (i >= 0) return viewCycle(i);
    if (view !== 'cycle') setView('cycle');
    cyclePick = { query: name };
  }

  function cyclePicked(path: string): void {
    cyclePick = null;
    const i = cycList.findIndex((c) => c.path === path);
    if (i >= 0) viewCycle(i);
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  /** `h` / `l`: Backlog │ the cycle; the cursor keeps its row index, clamped.
   *  After `L` / `H` took it along, it goes on where its issue was. */
  function cycleColumn(to: 0 | 1): void {
    const target = !cols ? [] : to === 0 ? cols.backlog : [...cols.cycle, ...cols.carried];
    if (to === cycCol || !target.length) return refuse(to === 0 ? t.edge.firstColumn : t.edge.lastColumn);
    const from = nav.findIndex((r) => r.path === cur);
    const at = back?.col === to ? target.findIndex((r) => r.path === back!.path) : -1;
    back = null;
    clearSel();
    cycCol = to;
    setCur(target[at >= 0 ? at : Math.min(target.length - 1, Math.max(0, from))].path);
  }

  function chartStep(d: number): void {
    if (view !== 'reports') return;
    if (reportsRef && !reportsRef.step(d)) refuse(d < 0 ? tc.edge.firstChart : tc.edge.lastChart);
  }

  /** `L` / `>` and `H` / `<`: `cycle.plan` for the cursor or the selection,
   *  one request, one changeset, one `u` (§6.2.1). */
  function planCycle(dir: 'in' | 'out'): void {
    if (view !== 'cycle') return;
    const c = viewedCycle;
    if (!c) return refuse(tc.edge.noCycles);
    const rows = guard();
    if (!rows) return;
    const why = planRefusal(rows, c, dir);
    if (why) return refuse(tc.edge[why]);
    const send = planTargets(rows, c.path, dir);
    const paths = new Set(send.map((r) => r.path));
    const label = dir === 'in' ? plural(tc.act.planned, send.length, { name: nameOf(c) }) : plural(tc.act.returned, send.length);
    clearSel();
    void store.mutate({
      calls: [{ op: 'cycle.plan', args: { cycle: c.path, issues: send.map((r) => r.key || r.path), mode: dir === 'in' ? 'add' : 'remove' } }],
      label,
      optimistic: (all) => all.map((r) => (paths.has(r.path) ? store.patch(r, 'cycle', dir === 'in' ? c.path : null) : r)),
    });
  }

  /** `S`: start the viewed cycle (`cycle.set status active`); it closes no other one. */
  function startCycle(): void {
    if (view !== 'cycle') return;
    if (readOnly) return void toasts.push(tc.act.readOnly, 'warn');
    const c = viewedCycle;
    if (!c) return refuse(tc.edge.noCycles);
    const st = stateOf(c);
    if (st === 'active') return say(tc.act.alreadyActive);
    if (st === 'closed') return refuse(tc.edge.closed);
    const other = cycList.find((x) => x.path !== c.path && stateOf(x) === 'active') ?? null;
    cyc.setState(c.path, 'active');
    void store.mutate({ calls: [{ op: 'cycle.set', args: { cycle: c.path, field: 'status', value: 'active' } }], label: fmt(tc.act.started, { name: nameOf(c) }) }).then((ok) => {
      if (!ok) return void cyc.load();
      if (other) toasts.push(fmt(tc.act.stillActive, { name: nameOf(other) }), 'info', 3000, { label: fmt(tc.act.closeOther, { name: nameOf(other) }), run: () => void askClose(other) });
    });
  }

  /** `X`: the carry prompt, then `cycle.close` (§6.2.1). */
  async function askClose(target: SummaryRow | null = null): Promise<void> {
    if (readOnly) return void toasts.push(tc.act.readOnly, 'warn');
    const c = target ?? (view === 'cycle' ? viewedCycle : null);
    if (!c) return refuse(tc.edge.noCycles);
    if (stateOf(c) === 'closed') return refuse(tc.edge.closed);
    // cycle.close carries every open issue of the book that links the cycle, not only this project's.
    const open = await closeCount(p.vaultID, c.path);
    closeAsk = { cycle: c, next: nextOpenCycle(cycList, c.path), open };
  }

  async function closePicked(carry: string): Promise<void> {
    const ask = closeAsk;
    closeAsk = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
    if (!ask || (carry !== 'next' && carry !== 'backlog')) return;
    const label = fmt(tc.act.closed, { name: nameOf(ask.cycle) });
    cyc.setState(ask.cycle.path, 'closed');
    let after: string | undefined;
    // Above 500 issues the planner pages with `next`: one request per page, one
    // journal entry for them all (`u` reverts every page, newest first).
    const group = `cycle.close:${ask.cycle.path}:${Date.now()}`;
    for (let i = 0; i < 40; i++) {
      let next: string | undefined;
      const ok = await store.mutate({
        calls: [{ op: 'cycle.close', args: { cycle: ask.cycle.path, carry, ...(after ? { after } : {}) } }],
        label,
        group,
        onResult: (res, rows) => {
          next = (res as { next?: string } | null)?.next;
          return rows;
        },
      });
      if (!ok) return void cyc.load();
      if (!next) break;
      after = next;
    }
  }

  /** `C`: a line with the name (the next number offered) and optional dates. */
  function openNewCycle(): void {
    if (view !== 'cycle') return;
    if (readOnly) return void toasts.push(tc.act.readOnly, 'warn');
    const sug = suggestNext(cycList, store.today);
    newCyc = { text: sug.title ? `${sug.title} ${sug.start} ${sug.end}` : '', start: sug.start, end: sug.end };
    void tick().then(() => newCycEl?.focus());
  }

  function closeNewCycle(): void {
    newCyc = null;
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  async function submitNewCycle(): Promise<void> {
    const n = newCyc;
    if (!n) return;
    const v = parseNewCycle(n.text, n);
    if (!v) {
      newCyc = { ...n, error: tc.act.newDates };
      return;
    }
    closeNewCycle();
    let made = '';
    const ok = await store.mutate({
      calls: [{ op: 'cycle.create', args: { title: v.title, start: v.start, end: v.end } }],
      label: fmt(tc.act.created, { name: v.title }),
      onResult: (res, rows) => {
        made = (res as { path?: string } | null)?.path ?? '';
        return rows;
      },
    });
    if (!ok) return;
    await cyc.load(made || (cyclePath ?? ''));
    if (made) cyclePath = made;
  }

  // ---- Roadmap (N4) ------------------------------------------------------------------

  function setZoom(z: Zoom): void {
    if (view !== 'roadmap') return;
    if (z === zoom) return say(fmt(t.roadmap.zoomed, { zoom: z === 'weeks' ? t.roadmap.weeks : t.roadmap.months }));
    zoom = z;
    try {
      localStorage.setItem('lumi.p2.roadmap.zoom', z);
    } catch {
      /* storage unavailable */
    }
    say(fmt(t.roadmap.zoomed, { zoom: z === 'weeks' ? t.roadmap.weeks : t.roadmap.months }));
    if (cur) void tick().then(() => roadRef?.reveal(cur!));
  }

  /** `h l` move the bar's dates, `H L` its end: a day in the months zoom, a
   *  week in the weeks zoom. One request, one changeset, `u` undoes. */
  function shiftDates(edge: 'both' | 'end', n: number): void {
    if (view !== 'roadmap') return;
    if (readOnly) return void toasts.push(t.roadmap.readOnly, 'warn');
    if (none()) return;
    const bar = road?.bars.find((b) => b.id === cur);
    if (!bar) return void toasts.push(t.pane.noItem, 'warn');
    const ch = shiftChange(bar, edge, n * (zoom === 'weeks' ? 7 : 1));
    const keys = Object.keys(ch);
    if (!keys.length) return refuse(t.roadmap.noDates);
    const what = bar.key || bar.title;
    if (bar.kind === 'release') {
      void store.mutate({ calls: [{ op: 'release.set', args: { release: bar.id, field: 'due', value: ch.due } }], label: fmt(t.roadmap.shifted, { what }) }).then(() => store.reload());
      return;
    }
    const r = bar.row!;
    void store.mutate({
      calls: keys.map((k) => ({ op: 'issue.set', args: { issue: r.key || r.path, field: k, value: ch[k] } })),
      label: fmt(t.roadmap.shifted, { what }),
      optimistic: (all) => all.map((x) => (x.path === r.path ? keys.reduce((y, k) => store.patch(y, k, ch[k]), x) : x)),
    });
  }

  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.altKey || !e.isTrusted && !e.key) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"], [role="dialog"]')) return;
    // A key still held from before answers no question.
    if (e.repeat && (confirm || flowAsk)) return e.preventDefault();
    if (confirm) {
      e.preventDefault();
      const rows = confirm;
      confirm = null;
      if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') doCancel(rows);
      return;
    }
    if (flowAsk) {
      e.preventDefault();
      const fa = flowAsk;
      flowAsk = null;
      if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') askedMove(fa);
      return;
    }
    // The Esc ladder (§3.3): the overlays first (help), then the keymap's.
    if (e.key === 'Escape' && help) {
      e.preventDefault();
      help = false;
      return;
    }
    // Space belongs to the shell (leader); ⌘ chords too, but ⌘K is the palette.
    if (e.key === ' ' || e.metaKey) return;
    const res = km.feed(e, { tab: view, panel: panel.open, selection: !!anchor, dock: panel.side });
    pendingKeys = km.pending || km.typedCount;
    if (!res) return;
    if (res.command === 'pending') {
      // `g` also starts the shell's `g b` / `g s`: leave the key to it.
      // `Ctrl-w` too: the shell's pane keys arm with it, and run the
      // second key unless it reaches the docked panel (§3.2, `panel.focus`).
      if (km.pending !== 'g' && km.pending !== '<C-w>') e.preventDefault();
      return;
    }
    if (!VIEW_COMMANDS.has(res.command)) {
      if (res.command === 'help.open') {
        e.preventDefault();
        help = !help;
      }
      return;
    }
    e.preventDefault();
    // Held, a key moves the cursor on; it writes once per press.
    if (e.repeat && WRITES.has(res.command)) return;
    run(res);
  }

  /** `:` commands while this view had the keyboard. */
  function ex(line: string): boolean {
    const s = line.trim().replace(/^:/, '').trim();
    let m: RegExpExecArray | null;
    if ((m = /^(?:issue|nova)\s+(?:new|nova)\s*(.*)$/i.exec(s)) || (m = /^(?:issue\s+)?(?:new|nova)\s+(.+)$/i.exec(s))) {
      if (readOnly) return toasts.push(t.pane.readOnly, 'warn'), true;
      const text = (m[1] ?? '').trim();
      if (text) void store.capture(text, { after: curRow ?? undefined }).then((r) => !r.ok && toasts.push(r.error ?? t.err.failed, 'warn'));
      else openCapture('add');
      return true;
    }
    if (/^(?:issue\s+)?(?:adopt|adotar|existing|existente)$/i.test(s)) {
      openAdoptPicker();
      return true;
    }
    // `:ciclo`, `:ciclo 42`, `:ciclo ativo`, `:ciclo <nome>` (§6.3).
    const pc = parseCommand(s);
    if (pc && (pc.command.startsWith('cycle.') || pc.command === 'project.tab')) {
      run(pc);
      return true;
    }
    // The bar's hidden verbs (§8): :regras, :nota.
    if (/^(?:regras|rules)$/i.test(s)) return openRules(), true;
    if (/^(?:nota|note)$/i.test(s) && p.onsource) return p.onsource(), true;
    const v = /^(list|lista|board|quadro|tree|arvore|árvore|ciclo|cycle|roadmap)(?:\s+(semanas|weeks|meses|months))?$/i.exec(s);
    if (v) {
      const w = v[1].toLowerCase();
      setView(w === 'list' || w === 'lista' ? 'list' : w === 'board' || w === 'quadro' ? 'board' : w === 'ciclo' || w === 'cycle' ? 'cycle' : w === 'roadmap' ? 'roadmap' : 'tree');
      if (w === 'roadmap' && v[2]) void tick().then(() => setZoom(/^(semanas|weeks)$/i.test(v[2]) ? 'weeks' : 'months'));
      return true;
    }
    return false;
  }

  function openRules(): void {
    if (readOnly || !store.current) return void toasts.push(t.pane.readOnly, 'warn');
    rulesOpen = true;
  }

  /** The view's palette entries (the bar keeps only the views and + Nova, §1). */
  const commands = $derived(projectCommands({ rules: !readOnly && store.current ? openRules : undefined, note: p.onsource ? () => p.onsource?.() : undefined, adopt: readOnly ? undefined : openAdoptPicker }));

  const viewsKeys = $derived([
    { keys: '1–6', label: t.keys.views },
    { keys: 'v', label: t.keys.views },
  ]);
  /** The legend line: the view's five most used keys plus `?` (§1). */
  const legendLine = $derived.by(() => {
    const k = t.keys;
    const q = tq.keys;
    const tail = [{ keys: '⇥', label: q.panel }, { keys: 'a', label: k.add }, { keys: '/', label: k.filter }, { keys: '?', label: k.help }];
    if (view === 'cycle') return [{ keys: 'h l', label: tc.keys.column }, { keys: 'L H', label: tc.keys.plan }, { keys: '[c ]c', label: tc.keys.cycles }, { keys: 'c', label: tc.keys.pick }, { keys: '⇥', label: q.panel }, { keys: '?', label: k.help }];
    if (view === 'reports') return [{ keys: 'h l', label: tc.keys.chart }, { keys: 't', label: tc.keys.table }, { keys: '[c ]c', label: tc.keys.cycles }, ...viewsKeys, { keys: '?', label: k.help }];
    if (view === 'roadmap') return [{ keys: 'h l', label: t.roadmap.keys.time }, { keys: 'j k', label: t.roadmap.keys.bar }, { keys: '⇥', label: q.panel }, { keys: '+ −', label: t.roadmap.keys.zoom }, { keys: '/', label: k.filter }, { keys: '?', label: k.help }];
    if (view === 'board') return [{ keys: 'h l', label: k.column }, { keys: 'x', label: q.advance }, ...tail];
    if (view === 'tree') return [{ keys: 'j k', label: k.cursor }, { keys: 'h l', label: k.fold }, ...tail];
    return [{ keys: 'j k', label: k.cursor }, { keys: 'h l', label: k.fold }, ...tail];
  });
  /** The `?` card: every key of the view. */
  const legendItems = $derived.by(() => {
    const k = t.keys;
    const q = tq.keys;
    const win = { keys: '⌃w hjkl', label: k.window };
    if (view === 'reports') return [{ keys: 'h l j k', label: tc.keys.chart }, { keys: 't', label: tc.keys.table }, { keys: '[c ]c [C ]C', label: tc.keys.cycles }, { keys: 'g a', label: tc.keys.active }, { keys: 'g42⏎', label: tc.keys.jump }, ...viewsKeys, { keys: ']v [v', label: k.views }, { keys: 'f', label: tnApp.hints }, { keys: '?', label: k.help }];
    if (view === 'cycle') {
      return [
        { keys: 'j k', label: k.cursor },
        { keys: 'h l', label: tc.keys.column },
        { keys: 'L > H <', label: tc.keys.plan },
        { keys: 'J K', label: k.reorder },
        { keys: '[c ]c [C ]C', label: tc.keys.cycles },
        { keys: 'g a', label: tc.keys.active },
        { keys: 'c', label: tc.keys.pick },
        { keys: 'g42⏎', label: tc.keys.jump },
        { keys: 'C', label: tc.keys.newCycle },
        { keys: 'S', label: tc.keys.start },
        { keys: 'X', label: tc.keys.close },
        { keys: '⏎', label: k.open },
        { keys: '⇥', label: q.panel },
        win,
        { keys: 'x', label: q.advance },
        { keys: 'm', label: k.status },
        { keys: '/', label: k.filter },
        { keys: 'u', label: k.undo },
        ...viewsKeys,
        { keys: 'f', label: tnApp.hints },
        { keys: '?', label: k.help },
      ];
    }
    if (view === 'roadmap') {
      return [
        { keys: 'j k J K', label: t.roadmap.keys.bar },
        { keys: 'gg G', label: t.roadmap.keys.bar },
        { keys: 'h l', label: t.roadmap.keys.time },
        { keys: 'H L', label: t.roadmap.keys.end },
        { keys: '+ −', label: t.roadmap.keys.zoom },
        { keys: 't', label: t.roadmap.keys.today },
        { keys: '⏎ o', label: k.open },
        { keys: '⇥', label: q.panel },
        win,
        { keys: '/', label: k.filter },
        { keys: 'u', label: k.undo },
        ...viewsKeys,
        { keys: 'f', label: tnApp.hints },
        { keys: '?', label: k.help },
      ];
    }
    const base = [
      { keys: 'j k', label: k.cursor },
      { keys: '⏎', label: k.open },
      { keys: '⇥', label: q.panel },
      win,
      { keys: 'a', label: k.add },
      { keys: '/', label: k.filter },
      { keys: 'x', label: k.done },
      { keys: 'm', label: k.status },
      { keys: 'p', label: k.projects },
      { keys: 's', label: k.lens },
      { keys: 'u', label: k.undo },
      ...viewsKeys,
      { keys: 'f', label: tnApp.hints },
      { keys: '?', label: k.help },
    ];
    if (view === 'board') {
      return [
        { keys: 'h l', label: q.step },
        { keys: 'j k', label: q.card },
        { keys: 'H L', label: q.flow },
        { keys: 'J K', label: q.reorder },
        { keys: 'm', label: q.move },
        { keys: 'x', label: q.advance },
        { keys: '⇥', label: q.panel },
        win,
        { keys: 'C', label: q.comment },
        { keys: 'a', label: k.add },
        { keys: '/', label: k.filter },
        { keys: 'u', label: k.undo },
        ...viewsKeys,
        { keys: 'f', label: tnApp.hints },
        { keys: '?', label: k.help },
      ];
    }
    if (view === 'list') base.splice(2, 0, { keys: 'h l', label: k.fold }, { keys: 'H L', label: k.status }, { keys: 'J K', label: k.reorder }, { keys: 's g', label: t.group.pickTitle }, { keys: 's s', label: k.saveFilter });
    if (view === 'tree') base.splice(2, 0, { keys: 'h l z a', label: k.fold }, { keys: '> <', label: k.parent });
    return base;
  });
  const viewLabels = $derived<Record<ViewId, string>>({ board: t.views.board, list: t.views.list, tree: t.views.tree, cycle: t.views.cycle, roadmap: t.views.roadmap, reports: t.views.reports });
  const legend = $derived({ mode: pendingKeys || `${t.pane.legendMode} · ${viewLabels[view]}`, items: legendLine, ex, commands });
  const emptyText = $derived(store.rows.length === 0 ? t.filter.emptyBook : t.filter.empty);
  const pendingList = $derived(store.pending);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  class="p2"
  class:p2-calm={!motionAllowed()}
  class:p2-adrift={!!adrift}
  data-space-leader
  bind:this={root}
  bind:clientWidth={paneW}
  tabindex="-1"
  onkeydown={onkey}
  onfocus={(e) => { if (e.target === root && !picker && !cap) root?.focus(); }}
  onfocusin={() => { panel.source = panelSource; panel.focused = false; }}
  use:legendWhileFocused={legend}
  aria-label={fmt(t.pane.aria, { name: title })}
  data-testid="project2-view"
  data-view={view}
>
  <!-- The bar is not a focus stop (§3.1): keys and `f` reach its buttons. -->
  <header class="p2-bar">
    <span class="p2-name" title={p.notePath}>{title}{#if store.overview}<span class="p2-ov"> · {t.overview.name}</span>{/if}</span>
    {#if paneW > 0 && paneW < 640}
      <!-- Narrow (§2): one menu chip opens the view picker; the keys do not change. -->
      <button type="button" tabindex="-1" class="p2-menu" onclick={() => (viewPick = true)} aria-haspopup="dialog" aria-label={fmt(t.views.menu, { view: viewLabels[view] })} data-testid="p2-view-menu">▾ {viewLabels[view]}</button>
    {:else}
    <div class="p2-views" role="tablist" aria-label={t.pane.views} data-testid="p2-views">
      {#each VIEW_IDS as v, i (v)}
        <button type="button" role="tab" tabindex="-1" aria-selected={view === v} class:active={view === v} onclick={() => setView(v)} title={fmt(t.pane.viewTitle, { label: viewLabels[v], n: i + 1 })} data-testid={`p2-view-${v}`}><kbd aria-hidden="true">{i + 1}</kbd>{viewLabels[v]}</button>
      {/each}
    </div>
    {/if}
    {#if store.model}<span class="p2-meta">{plural(t.head.open, counts)}{#if store.offline} · {t.head.offline}{/if}</span>{/if}
    <span class="p2-sp"></span>
    {#if store.ruleWarnings.length}<button type="button" tabindex="-1" class="ui-btn ghost sm p2-warn" onclick={() => (rulesOpen = true)} title={fmt(tp21.rules.warnTitle, { text: store.ruleWarnings[0] })} data-testid="p2-rule-warn">⚠ {tp21.rules.warnings}</button>{/if}
    {#if !readOnly}<button type="button" tabindex="-1" class="ui-btn ghost sm" onclick={() => openCapture('add')} title={t.cap.open} data-testid="p2-add">+ {t.cap.add}</button>{/if}
    {#if live}<live.Discs people={live.people} />{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>

  <div class="p2-filter">
    <span class="p2-slash" aria-hidden="true">/</span>
    <input
      bind:this={filterEl}
      data-no-draft
      bind:value={filterText}
      type="text"
      tabindex="-1"
      placeholder={view === 'reports' ? t.views.filterReports : t.filter.placeholder}
      aria-label={t.filter.aria}
      autocomplete="off"
      spellcheck="false"
      oninput={() => (filterTouched = true)}
      onkeydown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          if (e.key === 'Escape' && filterText !== '') filterText = '';
          root?.focus({ preventScroll: true });
        }
      }}
      data-testid="p2-filter"
    />
    <LabelSuggest input={filterEl} {known} {reg} onapply={(x) => { filterText = x; filterTouched = true; }} />
    {#if filterText}<button type="button" tabindex="-1" class="p2-x" aria-label={t.filter.clear} title={t.filter.clear} onclick={() => { filterText = ''; filterTouched = true; root?.focus(); }}>×</button>{/if}
    {#if view === 'reports'}{#if filterText}<span class="p2-count">{t.views.filterReports}</span>{/if}{:else if filterText}<span class="p2-count" aria-live="polite">{plural(t.filter.count, hits.length)}</span>{/if}
    {#if view === 'list' && group !== 'status'}<button type="button" tabindex="-1" class="ui-btn ghost sm" onclick={openGroups} title={t.group.title} data-testid="p2-group-chip">{fmt(t.group.by, { by: t.group.names[group] })}</button>{/if}
  </div>

  {#if pendingList.length}
    <ul class="p2-pend" aria-label={t.cap.pendingTitle}>
      {#each pendingList as pc (pc.key)}
        {@const say = pc.error ?? (stuck(pc) ? t.cap.stuck : null)}
        <li class:err={!!say}>
          <span class="p2-badge">{pc.maybe ? t.cap.maybe : pc.error ? t.cap.failed : t.cap.pending}</span>
          <span class="p2-pl">{pc.line}</span>
          {#if say}
            <span class="p2-pe">{say}</span>
            <button type="button" class="ui-btn ghost sm" onclick={() => { void store.retryPending(pc.key); root?.focus({ preventScroll: true }); }} data-testid="p2-retry">{common.action.retry}</button>
          {/if}
          <button type="button" class="p2-x" aria-label={t.cap.drop} title={t.cap.drop} onclick={() => { store.dropPending(pc.key); root?.focus({ preventScroll: true }); }}>×</button>
        </li>
      {/each}
    </ul>
  {/if}
  {#if store.orphans}
    {@const old = store.orphans}
    <section class="p2-pend p2-old" aria-label={t.cap.orphansTitle} data-testid="p2-orphans">
      <p>{fmt(t.cap.orphans, { date: formatDate(old.until, { day: 'numeric', month: 'long' }) })}</p>
      <div>
        <button type="button" class="ui-btn sm" onclick={() => downloadText(exportFilename(old.items), bundleMarkdown(old.items))}>{t.cap.exportOrphans}</button>
        <button type="button" class="ui-btn ghost sm" onclick={() => { store.dropOrphans(); root?.focus({ preventScroll: true }); }}>{t.cap.drop}</button>
      </div>
      <ul>{#each old.items as o (o.noteID)}<li><span class="p2-pl">{o.text}</span></li>{/each}</ul>
    </section>
  {/if}

  <div class="p2-body" style={view !== 'board' && inset ? `padding-${panel.dock}: ${inset}px` : undefined}>
    {#if store.error && !store.rows.length}
      <p class="p2-err" role="alert">{store.error}</p>
    {:else if store.loading && !store.rows.length}
      <div class="p2-skel" aria-busy="true">{#each [62, 88, 74, 91, 55] as w, i (i)}<span class="skeleton" style="width: {w}%"></span>{/each}</div>
    {:else if store.model && store.model.model !== 2}
      <p class="p2-err" role="alert">{t.err.needsServer}</p>
    {:else if view === 'cycle'}
      {#if !cyc.calculating && cycList.length === 0}
        <p class="p2-soon" data-testid="cycle-none">{tc.ruler.noCycles}</p>
      {:else if reg && cols}
        <!-- Lazy: the ruler and the two columns are their own chunk. -->
        {#await import('./CycleView2.svelte') then { default: CycleView2 }}
          <CycleView2
            bind:this={cycleRef}
            cycles={cycList}
            max={cyc.summary?.max_points ?? 0}
            viewed={viewedIdx}
            report={cyc.report?.cycle.path === viewedCycle?.path ? cyc.report : null}
            calculating={cyc.calculating}
            local={cyc.local}
            today={store.today}
            {cols}
            col={cycCol}
            {reg}
            projects={projectMap}
            here={store.project}
            {cur}
            selected={chosen}
            fresh={store.fresh}
            {scrubbing}
            onpickcycle={(i) => { scrubbing = false; viewCycle(i); root?.focus({ preventScroll: true }); }}
            onscrub={(i) => { scrubbing = true; viewCycle(i); }}
            onall={() => (cyclePick = { query: '' })}
            onpick={(r, col, e) => { cycCol = col; pickRow(r, e); }}
            onopen={(r) => openRow(r)}
            onstatus={statusOf}
          />
        {/await}
      {/if}
    {:else if view === 'reports'}
      {#await import('./ReportsView2.svelte') then { default: ReportsView2 }}
        <ReportsView2 bind:this={reportsRef} cycles={cycList} viewed={viewedCycle} report={cyc.report?.cycle.path === viewedCycle?.path ? cyc.report : null} status={cyc.status} rows={store.rows} today={store.today} />
      {/await}
    {:else if view === 'roadmap' && road}
      {#if road.bars.length === 0}
        <p class="p2-empty" data-testid="p2-roadmap-empty">{filtering ? t.filter.empty : t.roadmap.empty}</p>
      {:else}
        <!-- Lazy: the timeline is its own chunk, loaded on the first Roadmap. -->
        {#await import('./RoadmapView2.svelte') then { default: RoadmapView2 }}
          <RoadmapView2 bind:this={roadRef} model={road} {cur} {zoom} fresh={store.fresh} label={t.roadmap.aria} onpick={(id) => { setCur(id, false); root?.focus({ preventScroll: true }); }} onopen={(id) => openPath(id)} />
        {/await}
      {/if}
    {:else if reg && nav.length === 0 && view !== 'board'}
      <p class="p2-empty">{emptyText}</p>
    {:else if reg}
      {#if view === 'list'}
        <IssueListView bind:this={listRef} items={listItems} {reg} projects={projectMap} here={store.project} {cur} selected={chosen} fresh={store.fresh} label={t.views.list} onpick={(r, e) => { pickRow(r, e); }} onopen={(r) => openRow(r)} onstatus={statusOf} onhead={(id) => { setCur(id, false); foldGroup('toggle', id); root?.focus({ preventScroll: true }); }} />
      {:else if view === 'tree'}
        <IssueTreeView bind:this={treeRef} {lines} {reg} projects={projectMap} here={store.project} {cur} selected={chosen} fresh={store.fresh} label={t.views.tree} onpick={(r, e) => { pickRow(r, e); }} onopen={(r) => openRow(r)} onstatus={statusOf} onfold={(r) => fold('toggle', r.path)} />
      {:else}
        <FlowBoard
          bind:this={boardRef}
          steps={flowSteps}
          arrows={flowArrowList}
          {reg}
          {cur}
          {curStage}
          selected={chosen}
          fresh={store.fresh}
          ringHidden={panel.focused}
          {inset}
          insetSide={panel.dock}
          stats={statsOfRow}
          {dragCheck}
          label={t.views.board}
          onpick={pickRow}
          onpickstage={(id) => { curStage = id; cur = null; adrift = null; clearSel(); root?.focus({ preventScroll: true }); }}
          onopen={(r) => openRow(r)}
          ondropcard={onFlowDrop}
          ondrag={onFlowDrag}
          linkOf={linkOfRow}
        />
      {/if}
    {/if}
  </div>

  {#if cap}
    <form class="p2-cap" onsubmit={(e) => { e.preventDefault(); void submitCapture(); }}>
      <span class="p2-cap-m">{cap.mode === 'edit' ? t.cap.edit : cap.mode === 'child' ? fmt(t.cap.child, { key: cap.row?.key ?? '' }) : t.cap.new}</span>
      <input
        bind:this={capEl}
        bind:value={cap.text}
        type="text"
        placeholder={cap.mode === 'edit' ? t.cap.editPlaceholder : t.cap.placeholder}
        aria-label={t.cap.aria}
        autocomplete="off"
        spellcheck="false"
        onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeCapture(); } }}
        data-testid="p2-capture"
      />
      <LabelSuggest above input={capEl} {known} {reg} onapply={(x) => { if (cap) cap.text = x; }} />
      {#if preview && cap.text.trim()}
        <span class="p2-prev" aria-live="polite">{preview.title}{#each preview.bits as b (b)}<span class="chip">{b}</span>{/each}{#each preview.warnings as w (w)}<span class="chip warn">{w}</span>{/each}</span>
      {/if}
      {#if cap.error}<span class="p2-cap-e" role="alert">{cap.error}</span>{/if}
    </form>
  {/if}

  {#if confirm}
    <div class="p2-confirm" role="alertdialog" aria-label={t.pane.cancelQ} data-testid="p2-confirm">
      {fmt(t.pane.cancelAsk, { what: confirm.length === 1 ? confirm[0].key : plural(t.pane.manyIssues, confirm.length) })} <kbd>y</kbd> / <kbd>n</kbd>
    </div>
  {/if}

  {#if flowAsk}
    <div class="p2-confirm" role="alertdialog" aria-label={tq.keys.confirmMode} data-testid="flow-confirm">
      {fmt(tq.move.confirm, { from: nameOfStatus(reg?.status(flowAsk.row.status)?.id ?? flowAsk.row.status), to: nameOfStatus(flowAsk.to) })} <kbd>y</kbd> / <kbd>n</kbd>
    </div>
  {/if}

  {#if flowPick}
    <FlowPicker title={flowPick.title} items={flowPick.items} anchor={flowPick.anchor} onpick={flowPicked} onclose={() => { flowPick = null; void tick().then(() => root?.focus({ preventScroll: true })); }} />
  {/if}

  {#if picker && pickerItems}
    <Picker title={pickerItems.title} items={pickerItems.items} multi={pickerItems.multi} checked={pickerItems.checked} current={pickerItems.current} empty={pickerItems.empty} onpick={picked} onconfirm={projectsPicked} onclose={closePicker} />
  {/if}

  {#if rulesOpen && reg && store.current}
    {@const nid = paneNotes().find((n) => n.path === store.project)?.id}
    {#if nid}
      <!-- Lazy: the rules dialog opens rarely, so it stays out of this chunk. -->
      {#await import('./RulesDialog.svelte') then { default: RulesDialog }}
        <RulesDialog vaultID={p.vaultID} noteID={nid} path={store.project} {reg} rows={store.rows} onclose={() => { rulesOpen = false; void tick().then(() => root?.focus({ preventScroll: true })); }} onsaved={(w) => { store.ruleWarnings = w; }} />
      {/await}
    {/if}
  {/if}

  {#if groupPick}
    <Picker title={t.group.pickTitle} items={GROUPS.map((g) => ({ id: g, label: t.group.names[g] }))} current={group} onpick={groupPicked} onclose={() => { groupPick = false; void tick().then(() => root?.focus({ preventScroll: true })); }} />
  {/if}

  {#if notePick}
    <Picker title={tp21.adopt.pickNote} items={adoptable} empty={tp21.adopt.pickNoteEmpty} onpick={adoptPicked} onclose={closeNotePick} />
  {/if}

  {#if newCyc}
    <form class="p2-cap" onsubmit={(e) => { e.preventDefault(); void submitNewCycle(); }}>
      <span class="p2-cap-m">{tc.act.newTitle}</span>
      <input
        bind:this={newCycEl}
        bind:value={newCyc.text}
        type="text"
        placeholder={tc.act.newPlaceholder}
        aria-label={tc.act.newAria}
        autocomplete="off"
        spellcheck="false"
        onkeydown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeNewCycle(); } }}
        data-testid="cycle-new"
      />
      {#if newCyc.error}<span class="p2-cap-e" role="alert">{newCyc.error}</span>{/if}
    </form>
  {/if}

  {#if cyclePick}
    {#await import('./CyclePicker.svelte') then { default: CyclePicker }}
      <CyclePicker cycles={cycList} viewed={viewedCycle?.path ?? ''} today={store.today} query={cyclePick.query} onpick={cyclePicked} onclose={() => { cyclePick = null; void tick().then(() => root?.focus({ preventScroll: true })); }} />
    {/await}
  {/if}

  {#if closeAsk}
    <Picker
      title={fmt(tc.act.closeTitle, { name: nameOf(closeAsk.cycle) })}
      items={[
        closeAsk.next ? { id: 'next', label: plural(tc.act.carryNext, closeAsk.open, { name: nameOf(closeAsk.next) }) } : { id: 'next', label: plural(tc.act.carryNext, closeAsk.open, { name: '—' }), hint: tc.act.carryNoNext, disabled: true },
        { id: 'backlog', label: fmt(tc.act.carryBack, { n: closeAsk.open }) },
      ]}
      current={closeAsk.next ? 'next' : 'backlog'}
      onpick={(id) => void closePicked(id)}
      onclose={() => { closeAsk = null; void tick().then(() => root?.focus({ preventScroll: true })); }}
    />
  {/if}

  {#if notice}<p class="p2-notice" role="status" data-testid="p2-notice">{notice}</p>{/if}

  {#if viewPick}
    <ViewPicker current={view} labels={viewLabels} overview={hasOverview || !readOnly} onpick={viewPicked} onclose={() => { viewPick = false; void tick().then(() => root?.focus({ preventScroll: true })); }} />
  {/if}

  {#if help}
    <div class="p2-help" role="note" data-testid="p2-help">
      <h4>{fmt(t.keys.title, { view: viewLabels[view] })}</h4>
      <dl>{#each legendItems as k (k.keys)}<dt><kbd>{k.keys}</kbd></dt><dd>{k.label}</dd>{/each}</dl>
      <p class="p2-help-foot">{t.keys.foot}</p>
    </div>
  {/if}
</section>

<style>
  .p2 { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; background: var(--surface-0); position: relative; }
  .p2-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 14px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); min-width: 0; }
  .p2-name { font-weight: 600; font-size: var(--text-md); color: var(--ink-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 28ch; }
  .p2-ov { color: var(--ink-3); font-weight: 400; }
  .p2-meta { font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .p2-views { display: flex; gap: 2px; overflow-x: auto; scrollbar-width: none; flex: none; max-width: 100%; }
  .p2-views button { all: unset; display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px; border-radius: 6px; cursor: pointer; font-size: var(--text-sm); color: var(--ink-2); white-space: nowrap; }
  .p2-views button:hover { color: var(--ink-1); background: var(--surface-2); }
  .p2-views button.active { color: var(--ink-1); background: var(--accent-wash); box-shadow: inset 0 -2px 0 var(--accent); }
  .p2-views kbd { font-family: var(--font-mono); font-size: 10px; color: var(--ink-3); }
  .p2-menu { all: unset; display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border-radius: 6px; cursor: pointer; font-size: var(--text-sm); color: var(--ink-1); background: var(--accent-wash); white-space: nowrap; }
  .p2-menu:hover { background: var(--surface-2); }
  .p2-soon { margin: auto; color: var(--ink-3); font-size: var(--text-sm); text-align: center; }
  /* The cursor on a row nobody chose yet. */
  .p2-adrift :global(.fb-ring) { border: 1px dashed var(--accent); box-shadow: none; }
  .p2-adrift :global(:is(.ir, .rm-row).cur) { background: transparent; box-shadow: none; outline: 1px dashed var(--accent); outline-offset: -1px; }
  .p2-notice { position: absolute; left: var(--sp-4); bottom: var(--sp-3); z-index: 6; margin: 0; padding: 4px 10px; border: 1px solid var(--hairline); border-radius: var(--radius); background: var(--surface-2); font-size: var(--text-xs); color: var(--ink-1); pointer-events: none; }
  .p2-sp { flex: 1; }
  .p2 :global(.ui-btn.on) { background: var(--accent-wash); }
  .p2-filter { position: relative; display: flex; align-items: center; gap: var(--sp-2); padding: 2px var(--sp-3); min-height: 28px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); }
  .p2-slash { color: var(--ink-3); font-family: var(--font-mono); }
  .p2-filter input { all: unset; flex: 1; min-width: 0; font-size: var(--text-sm); padding: 3px 0; }
  .p2-filter input:focus-visible { box-shadow: 0 1px 0 var(--accent); }
  .p2-x { all: unset; cursor: pointer; color: var(--ink-3); padding: 0 6px; font-size: 14px; line-height: 1; }
  .p2-x:hover { color: var(--ink-1); }
  .p2-x:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  .p2-count { font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .p2-pend { list-style: none; margin: 0; padding: 4px var(--sp-3); display: flex; flex-direction: column; gap: 2px; border-bottom: 1px solid var(--hairline); background: var(--surface-1, var(--surface-0)); }
  .p2-pend li { display: flex; align-items: center; gap: 8px; font-size: var(--text-sm); min-height: 26px; }
  .p2-badge { font-size: 10px; text-transform: uppercase; letter-spacing: var(--tracking-caps); padding: 0 6px; border-radius: 8px; background: var(--accent-wash); color: var(--accent-ink, var(--accent)); }
  /* The reason goes under the line it is about, which stays whole. */
  .p2-pend li.err { flex-wrap: wrap; padding: 4px 0; }
  .p2-pend li.err .p2-pl { flex: 1 1 60%; white-space: normal; overflow-wrap: anywhere; }
  .p2-pend li.err .p2-pe { flex: 1 1 180px; }
  .p2-pend li.err .p2-badge { background: color-mix(in oklch, var(--color-warning) 18%, transparent); color: var(--color-warning); }
  .p2-pl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .p2-old { padding: 8px var(--sp-3); gap: 6px; font-size: var(--text-sm); }
  .p2-old p { margin: 0; color: var(--ink-2); }
  .p2-old div { display: flex; gap: 8px; }
  .p2-old ul { list-style: none; margin: 0; padding: 0; max-height: 24vh; overflow: auto; }
  .p2-old .p2-pl { white-space: normal; overflow-wrap: anywhere; }
  .p2-pe { color: var(--color-warning); font-size: var(--text-xs); }
  .p2-body { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
  .p2-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-3) var(--sp-4); }
  .p2-empty { color: var(--ink-3); font-size: var(--text-sm); margin: var(--sp-5) var(--sp-4); }
  .p2-skel { display: flex; flex-direction: column; gap: 12px; padding: var(--sp-5); }
  .p2-skel .skeleton { height: 14px; border-radius: 6px; }
  .p2-cap { position: relative; display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); padding: 6px var(--sp-3); border-top: 1px solid var(--hairline); background: var(--surface-1, var(--surface-0)); }
  .p2-cap-m { font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); text-transform: uppercase; letter-spacing: var(--tracking-caps); white-space: nowrap; }
  .p2-cap input { all: unset; flex: 1 1 240px; min-width: 0; font-size: var(--text-sm); padding: 4px 0; }
  .p2-cap input:focus-visible { box-shadow: 0 1px 0 var(--accent); }
  .p2-prev { flex-basis: 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 5px; font-size: var(--text-xs); color: var(--ink-2); }
  .chip { font-size: 11px; padding: 0 6px; border-radius: 8px; background: var(--surface-2); color: var(--ink-2); }
  .chip.warn { background: color-mix(in oklch, var(--color-warning) 18%, transparent); color: var(--color-warning); }
  .p2-cap-e { flex-basis: 100%; font-size: var(--text-xs); color: var(--color-warning); }
  .p2-confirm {
    position: absolute; left: 50%; bottom: var(--sp-4); transform: translateX(-50%); z-index: 6; padding: 8px 14px; border-radius: var(--radius-lg); font-size: var(--text-sm);
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
    border: 1px solid color-mix(in oklch, var(--color-warning) 50%, transparent); box-shadow: var(--elev-3);
  }
  .p2-confirm kbd, .p2-help kbd { font-family: var(--font-mono); font-size: 11px; padding: 1px 5px; border-radius: 4px; background: var(--surface-2); border: 1px solid var(--hairline); }
  .p2-help {
    position: absolute; right: var(--sp-3); top: 84px; z-index: 5; width: min(340px, calc(100% - 24px)); max-height: calc(100% - 100px); overflow: auto; padding: var(--sp-3) var(--sp-4);
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-3);
  }
  .p2-help h4 { margin: 0 0 var(--sp-2); font-size: var(--text-sm); }
  .p2-help dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: var(--text-xs); }
  .p2-help dt { white-space: nowrap; }
  .p2-help dd { margin: 0; color: var(--ink-2); }
  .p2-help-foot { margin: var(--sp-2) 0 0; color: var(--ink-3); font-size: var(--text-xs); }
  @media (max-width: 720px) {
    .p2-bar { flex-wrap: wrap; padding-left: var(--sp-3); }
    .p2-views { order: 3; width: 100%; }
    .p2-meta { display: none; }
    .p2-help { top: 120px; }
  }
</style>
