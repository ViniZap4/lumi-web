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
  import { books } from '../../lib/books.svelte.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { legendWhileFocused } from '../../lib/view-legend.svelte.ts';
  import { motionAllowed, animate, SPRING } from '../../lib/motion.ts';
  import tnApp from '../../lib/i18n/catalog/navapp.ts';
  import { panel, type PanelItem } from '../../lib/panel.svelte.ts';
  import tn from '../../lib/i18n/catalog/nav.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';
  import { parseCaptureLabels, categoryClosed } from '../../lib/ops/projects2-parse.ts';
  import { ProjectsStore2 } from '../../lib/projects2/store.svelte.ts';
  import { Projects2Keymap, VIEW_COMMANDS, type P2Command } from '../../lib/projects2/keys.ts';
  import { filterRows } from '../../lib/projects2/filter.ts';
  import { boardColumns, columnOpen, groupRows, hopColumn, treeLines, type Column } from '../../lib/projects2/rows.ts';
  import { GROUPS, LENS_QUERY, VIEW_IDS, type GroupBy, type Lens, type Row, type ViewId } from '../../lib/projects2/types.ts';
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
  import LabelSuggest from './LabelSuggest.svelte';
  import RulesDialog from './RulesDialog.svelte';
  import { knownLabels } from '../../lib/projects2/labels.ts';
  import { adoptHost } from '../../lib/projects2/adopt-host.svelte.ts';
  import tp21 from '../../lib/i18n/catalog/p21.ts';

  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();
  const p: NoteViewProps = $props();
  const readOnly = $derived(books.isReadOnly(p.vaultID));

  /** The v1 tab ids still reach this view (`Space P b/s/i/g`, saved layouts). */
  function viewOf(tab: string | null | undefined): ViewId {
    if (tab === 'issues' || !tab) return rememberedDisplay();
    return (VIEW_IDS as readonly string[]).includes(tab) ? (tab as ViewId) : 'list';
  }
  // Issues displays (SPEC-NAVEGACAO §2): remembered per project, per device.
  const DISPLAYS: readonly ViewId[] = ['list', 'board', 'tree'];
  const displayKey = (): string => `lumi:display:${p.vaultID}:${p.notePath}`;
  function rememberedDisplay(): ViewId {
    try {
      const d = localStorage.getItem(displayKey());
      return DISPLAYS.includes(d as ViewId) ? (d as ViewId) : 'list';
    } catch {
      return 'list';
    }
  }
  function lensOf(tab: string | null | undefined): string {
    return tab === 'backlog' ? LENS_QUERY.backlog : tab === 'sprint' ? LENS_QUERY.cycle : '';
  }

  const me = untrack(() => {
    const b = books.bookForVault(p.vaultID);
    return (b && books.accounts.get(books.accountKeyOf(b))?.username) || '';
  });
  const store = new ProjectsStore2(untrack(() => p.vaultID), untrack(() => p.notePath), me);
  const km = new Projects2Keymap();

  let root = $state<HTMLElement | null>(null);
  let filterEl = $state<HTMLInputElement | null>(null);
  let capEl = $state<HTMLInputElement | null>(null);
  let listRef = $state<{ reveal(path: string): void; page(): number } | null>(null);
  let boardRef = $state<{ reveal(path: string): void; pulse(from: string, to: string): void } | null>(null);
  let treeRef = $state<{ reveal(path: string): void; page(): number } | null>(null);

  let view = $state<ViewId>(untrack(() => viewOf(p.tab)));
  let filterText = $state(untrack(() => lensOf(p.tab)));
  let filterTouched = $state(untrack(() => lensOf(p.tab) !== ''));
  let group = $state<GroupBy>('status');
  let cur = $state<string | null>(null);
  /** Board: the focused stage (an empty stage is a focus too, §12). */
  let curStage = $state<string | null>(null);
  /** Board: the move picker (§4.3) and the inline out-of-flow confirm (§4.1). */
  let flowPick = $state<{ row: Row; title: string; items: FlowPickItem[]; anchor: DOMRect | null } | null>(null);
  let flowAsk = $state<{ row: Row; to: string; o: FlowOutcome; place?: { before?: Row; after?: Row } } | null>(null);
  /** Board viewport inset while the floating panel is open (LUMI-250). */
  let inset = $state(0);
  let anchor = $state<string | null>(null);
  let folded = $state<ReadonlySet<string>>(new Set());
  let expanded = $state<ReadonlySet<string>>(new Set());
  let help = $state(false);
  let confirm = $state<Row[] | null>(null);
  let picker = $state<{ kind: 'status' | 'type' | 'projects' | 'parent' | 'cycle' | 'release'; rows: Row[] } | null>(null);
  let cap = $state<{ mode: 'add' | 'child' | 'edit'; row?: Row; text: string; error?: string } | null>(null);
  let notePick = $state(false);
  let rulesOpen = $state(false);
  let yPending = false;
  let dPending = false;
  let busy = $state(false);

  // The tab (saved with the layout, in the URL) drives the view.
  $effect(() => {
    const v = viewOf(p.tab);
    untrack(() => {
      if (v !== view) view = v;
    });
  });

  onMount(() => {
    void store.init().then(() => {
      // The project's default filter, unless a lens or the user set one.
      if (!filterTouched && filterText === '' && store.current?.filter) filterText = store.current.filter;
    });
    const online = () => void store.flush();
    window.addEventListener('online', online);
    if (p.active) void tick().then(() => root?.focus({ preventScroll: true }));
    return () => window.removeEventListener('online', online);
  });

  // Feed changes (any note of the book): re-read the rows, debounced.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let seen = false;
  $effect(() => {
    void paneNotes().map((n) => n.updated_at).join('|');
    if (!untrack(() => seen)) {
      seen = true;
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void store.reload(), 500);
  });
  onDestroy(() => {
    if (timer) clearTimeout(timer);
    store.destroy();
  });

  // ---- derived models ----------------------------------------------------------

  const reg = $derived(store.model?.reg ?? null);
  const mctx = $derived.by(() => {
    void store.rev;
    return reg ? store.matchCtx() : null;
  });
  /** The board shows done issues unless the filter names a status. */
  const effective = $derived(view === 'board' && !/(^|\s)status:/i.test(filterText) ? `${filterText} status:all`.trim() : filterText);
  const hits = $derived(mctx ? filterRows(mctx, store.rows, effective) : []);
  const projectMap = $derived(new Map(store.projects.map((x) => [x.path, x])));
  const groupLabels = $derived({ none: t.group.none, other: t.group.others, noProject: t.group.noProject, noCycle: t.group.noCycle });

  const listItems = $derived.by((): ListItem[] => {
    if (view !== 'list' || !reg) return [];
    const gs = groupRows(hits, group, reg, projectMap, groupLabels);
    const out: ListItem[] = [];
    const seenRow = new Set<string>();
    for (const g of gs) {
      if (group !== 'none') out.push({ kind: 'head', id: 'h:' + g.id, label: g.label, count: g.rows.length });
      for (const r of g.rows) {
        const dup = group === 'project' && seenRow.has(r.path);
        seenRow.add(r.path);
        out.push({ kind: 'row', id: g.id + '|' + r.path, row: r, shared: group === 'project' && r.projects.length > 1 });
        void dup;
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
  const noteIdOf = (path: string): string | undefined => paneNotes().find((n) => n.path === path)?.id;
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
    return [];
  });
  const curRow = $derived(cur ? (store.rows.find((r) => r.path === cur) ?? null) : null);
  const selection = $derived.by((): ReadonlySet<string> => {
    if (!anchor || !cur) return new Set();
    const a = nav.findIndex((r) => r.path === anchor);
    const b = nav.findIndex((r) => r.path === cur);
    if (a < 0 || b < 0) return new Set();
    return new Set(nav.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.path));
  });
  const counts = $derived.by(() => {
    let open = 0;
    for (const r of store.rows) if (r.category !== 'done' && r.category !== 'canceled') open++;
    return open;
  });
  const cycleName = $derived.by(() => {
    const c = store.cycles.find((x) => x.status === 'active');
    return c?.title ?? null;
  });
  const title = $derived(store.current?.title ?? p.title ?? t.pane.project);
  const known = $derived(knownLabels(reg, store.rows));
  const hasOverview = $derived(store.projects.some((x) => x.overview));

  // Keep the cursor on a visible row.
  $effect(() => {
    const ns = nav;
    untrack(() => {
      if (cur && ns.some((r) => r.path === cur)) {
        if (view === 'board') curStage = stageOfPath(flowSteps, cur);
        return;
      }
      if (view === 'board' && !cur && curStage && flowSteps.some((s) => s.stages.some((g) => g.id === curStage))) return;
      cur = ns[0]?.path ?? null;
      if (view === 'board') curStage = cur ? stageOfPath(flowSteps, cur) : (firstSlot(flowSteps)?.stage ?? null);
      if (anchor && !ns.some((r) => r.path === anchor)) anchor = null;
    });
  });

  // ---- cursor ----------------------------------------------------------------------

  function setCur(path: string | null, reveal = true): void {
    cur = path;
    if (view === 'board' && path) curStage = stageOfPath(flowSteps, path) ?? curStage;
    if (path && reveal) {
      void tick().then(() => {
        listRef?.reveal(path);
        treeRef?.reveal(path);
        boardRef?.reveal(path);
      });
    }
  }

  function moveCur(d: number): void {
    if (!nav.length) return;
    if (view === 'board') return moveCard(d);
    const i = nav.findIndex((r) => r.path === cur);
    setCur(nav[Math.max(0, Math.min(nav.length - 1, i < 0 ? 0 : i + d))].path);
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
      anchor = null;
    }
  }

  function columnOf(path: string | null): Column | null {
    return columns.find((c) => c.rows.some((r) => r.path === path)) ?? null;
  }

  /** Board: h / l hop steps; each step remembers its card by id (§12). */
  function moveCol(d: number): void {
    const at = slotNow();
    if (!at) return;
    goSlot(flowHorizontal(flowSteps, at, d, flowMemory));
  }

  function pageBy(n: number): void {
    const k = (view === 'tree' ? treeRef?.page() : listRef?.page()) ?? 10;
    moveCur(n * k);
  }

  // ---- views, lens, group ----------------------------------------------------------

  function setView(v: ViewId): void {
    if (v === 'roadmap') return void toasts.push(t.pane.roadmapSoon, 'info');
    if (v === view) return;
    // A change of display slides the body along the shared axis (SPEC-NAVEGACAO §2; ≤ 220 ms, never under Reduce Motion).
    const dir = DISPLAYS.indexOf(v) >= DISPLAYS.indexOf(view) ? 1 : -1;
    view = v;
    if (motionAllowed() && DISPLAYS.includes(v)) {
      void tick().then(() => animate(root?.querySelector('.p2-body'), [{ opacity: 0, transform: `translateX(${dir * 16}px)` }, { opacity: 1, transform: 'none' }], Math.min(220, SPRING.glide.ms), SPRING.glide.easing));
    }
    if (DISPLAYS.includes(v)) {
      try {
        localStorage.setItem(displayKey(), v);
      } catch {
        /* storage unavailable */
      }
    }
    p.ontab?.(v);
    void tick().then(() => root?.focus({ preventScroll: true }));
  }

  function lens(l: Lens): void {
    filterText = LENS_QUERY[l];
    filterTouched = true;
    anchor = null;
  }

  function nextGroup(): void {
    if (view !== 'list') return;
    group = GROUPS[(GROUPS.indexOf(group) + 1) % GROUPS.length];
    toasts.push(fmt(t.group.now, { by: t.group.names[group] }));
  }

  // ---- opening notes ----------------------------------------------------------------

  function openPath(path: string, split = false): void {
    const id = paneNotes().find((n) => n.path === path)?.id;
    if (!id) return void toasts.push(t.pane.noteNotFound, 'warn');
    if (p.opennote) p.opennote(id, split);
    else p.openLink('/' + path, split ? 'vsplit' : 'current');
  }

  // ---- the side panel (SPEC-NAVEGACAO §4) -------------------------------------------------
  function panelItem(r: Row | null): PanelItem | null {
    const n = r ? paneNotes().find((x) => x.path === r.path) : null;
    return r && n ? { vault: p.vaultID, noteID: n.id, path: r.path, title: r.title } : null;
  }
  const panelSource = {
    current: () => panelItem(curRow),
    focusBack: () => void tick().then(() => root?.focus({ preventScroll: true })),
  };
  // The panel previews the selection: it follows the cursor.
  $effect(() => {
    const it = panelItem(curRow);
    untrack(() => {
      if (panel.item?.vault === p.vaultID) panel.follow(it);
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

  async function toggleOverview(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      if (store.overview) {
        let last: string | null = null;
        try {
          last = localStorage.getItem('lumi.project.last:' + p.vaultID);
        } catch {
          /* private mode */
        }
        const real = store.projectChoices();
        const to = real.find((x) => x.path === last) ?? real[0];
        if (to) openPath(to.path);
        return;
      }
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

  /** The rows a hand acts on: the visual selection, else the cursor row. */
  function targets(): Row[] {
    if (selection.size) return nav.filter((r) => selection.has(r.path));
    return curRow ? [curRow] : [];
  }

  function guard(): Row[] | null {
    if (readOnly) {
      toasts.push(t.pane.readOnly, 'warn');
      return null;
    }
    const ts = targets();
    if (!ts.length) {
      toasts.push(t.pane.noItem, 'warn');
      return null;
    }
    return ts;
  }

  const sfx = (rs: readonly Row[], what: string): string => (rs.length === 1 ? `${rs[0].key} · ${what}` : plural(t.pane.manyUpdated, rs.length) + ' · ' + what);

  function openPicker(kind: NonNullable<typeof picker>['kind']): void {
    const rows = guard();
    if (!rows) return;
    picker = { kind, rows };
  }

  /** Done toggle: closes with the first `done` status, reopens with the first `todo`. */
  function toggleDone(): void {
    const rows = guard();
    if (!rows || !reg) return;
    const closing = !categoryClosed(rows[0].category);
    const s = closing ? reg.firstOf('done') : reg.firstOf('todo');
    if (!s) return;
    void store.setMany(rows, 'status', s.id, sfx(rows, s.name));
    anchor = null;
  }

  function askCancel(): void {
    const rows = guard();
    if (rows) confirm = rows;
  }

  function doCancel(rows: Row[]): void {
    const s = reg?.firstOf('canceled');
    if (!s) return void toasts.push(t.pane.noCanceled, 'warn');
    void store.setMany(rows, 'status', s.id, sfx(rows, s.name));
    anchor = null;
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
    setCur(path, false);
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
        return applyOutcome(r, o, o.to ? place(o.to) : undefined);
    }
  }

  const nameOfStatus = (id: string): string => reg?.status(id)?.name ?? id;

  /** The policy of an outcome: move (with its toast), ask inline, or refuse. */
  function applyOutcome(r: Row, o: FlowOutcome, place?: { before?: Row; after?: Row }): void {
    if (!o.to || !reg) return;
    const from = reg.status(r.status)?.id ?? r.status;
    if (o.action === 'refuse') return void toasts.push(fmt(tq.move.blocked, { from: nameOfStatus(from), to: nameOfStatus(o.to) }), 'warn');
    if (o.action === 'confirm') {
      flowAsk = { row: r, to: o.to, o, place };
      return;
    }
    doMove(r, o.to, o, place);
  }

  function doMove(r: Row, to: string, o: FlowOutcome, place?: { before?: Row; after?: Row }): void {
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
    setCur(r.path, false);
    void store.move(r, { status: to, ...(place ?? {}) }, label);
    if (o.return && o.in_flow !== false) void tick().then(() => boardRef?.pulse(from, to));
    void tick().then(() => boardRef?.reveal(r.path));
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
    if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
    const r = store.rows.find((x) => x.path === path);
    if (!r || !reg || stage === '~other') return;
    const from = reg.status(r.status)?.id ?? r.status;
    const rowsTo = flowSteps.flatMap((x) => x.stages).find((g) => g.id === stage)?.rows.filter((x) => x.path !== path) ?? [];
    const place = before ? { before } : rowsTo.length ? { after: rowsTo[rowsTo.length - 1] } : undefined;
    if (from === stage) {
      if (place) void store.move(r, place, `${r.key} · ${t.pane.moved}`);
      return;
    }
    applyOutcome(r, flowCheck(flowList, policy, from, stage), place);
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
    const from = reg.status(fp.row.status)?.id ?? fp.row.status;
    if (id === from) return;
    applyOutcome(fp.row, flowCheck(flowList, policy, from, id));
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
    if (rows.length > 1) return toggleDone();
    const r = rows[0];
    const st = await statsFor(r);
    if (!st || st.tasks.total + st.tasks.canceled === 0) return toggleDone();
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

  /** `C`: the panel, focused in its composer. */
  function newComment(): void {
    const it = panelItem(curRow);
    if (!it) return void toasts.push(tq.move.noCard, 'warn');
    panel.show(it, true);
    panel.compose++;
  }

  // The board makes room for the panel (LUMI-250): its viewport insets by
  // the panel's width instead of being covered; the focused card stays in view.
  $effect(() => {
    const open = panel.open && view === 'board';
    void panel.shownWidth;
    void panel.dock;
    untrack(() => {
      if (!open) {
        inset = 0;
        return;
      }
      void tick().then(() => {
        const pr = document.querySelector('[data-testid="side-panel"]')?.getBoundingClientRect();
        const me = root?.getBoundingClientRect();
        if (!pr || !me || pr.width > me.width * 0.9) return void (inset = 0);
        inset = panel.dock === 'left' ? Math.max(0, pr.right - me.left + 24) : Math.max(0, me.right - pr.left + 24);
        if (cur) setTimeout(() => boardRef?.reveal(cur!), 60);
      });
    });
  });

  // ---- picker -------------------------------------------------------------------------------

  const pickerItems = $derived.by((): { title: string; items: PickItem[]; multi?: boolean; checked?: string[]; current?: string; empty?: string } | null => {
    if (!picker || !reg) return null;
    const r0 = picker.rows[0];
    switch (picker.kind) {
      case 'status':
        return { title: t.picker.status, items: reg.statuses.map((s) => ({ id: s.id, label: s.name, cat: s.category })), current: reg.status(r0.status)?.id };
      case 'type':
        return { title: t.picker.type, items: [...reg.types].sort((a, b) => a.level - b.level).map((x) => ({ id: x.id, label: x.name, hint: 'L' + x.level })), current: reg.type(r0.type)?.id };
      case 'projects':
        return { title: t.picker.projects, multi: true, items: store.projectChoices().map((x) => ({ id: x.path, label: x.title })), checked: r0.projects };
      case 'parent': {
        const lvl = reg.level(r0.type).level;
        const bad = new Set(picker.rows.map((x) => x.path));
        const items = store.rows
          .filter((x) => !bad.has(x.path) && reg.level(x.type).level < lvl && x.category !== 'canceled')
          .map((x) => ({ id: x.key || x.path, label: `${x.key} ${x.title}`, hint: reg.type(x.type)?.name ?? x.type }));
        return { title: t.picker.parent, items, empty: t.picker.noParents };
      }
      case 'cycle':
        return { title: t.picker.cycle, items: [{ id: '', label: t.picker.noCycle }, ...store.cycleChoices().map((c) => ({ id: c.path, label: c.title, hint: c.start ? `${c.start} → ${c.end ?? ''}` : '' }))], current: r0.cycle ?? '' };
      case 'release':
        return { title: t.picker.release, items: [{ id: '', label: t.picker.noRelease }, ...store.releaseChoices().map((c) => ({ id: c.path, label: c.title, hint: c.due ?? '' }))], current: r0.release ?? '' };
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

  function picked(id: string): void {
    const pk = picker;
    if (!pk) return;
    closePicker();
    const rows = pk.rows;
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
    void store.setMany(pk.rows, 'projects', { add, remove }, sfx(pk.rows, t.fields.projects));
  }

  function clearParent(): void {
    const rows = guard();
    if (!rows) return;
    void store.setMany(rows, 'parent', null, sfx(rows, t.fields.parent));
  }

  // ---- capture ------------------------------------------------------------------------------

  function openCapture(mode: 'add' | 'child' | 'edit'): void {
    if (readOnly) return void toasts.push(t.pane.readOnly, 'warn');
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
      if (r.path) setCur(r.path);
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
    if (view !== 'tree' || !path) return;
    const l = lines.find((x) => x.row.path === path);
    if (!l?.parent) return;
    const n = new Set(folded);
    const shut = n.has(path);
    if (op === 'toggle' ? shut : op === 'open') n.delete(path);
    else n.add(path);
    folded = n;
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
        return moveCur(Number(a.n ?? 1));
      case 'cursor.up':
        return moveCur(-Number(a.n ?? 1));
      case 'cursor.top':
        if (view === 'board') return void (slotNow() && goSlot(flowEdge(flowSteps, slotNow()!, true)));
        return setCur(nav[0]?.path ?? null);
      case 'cursor.bottom':
        if (view === 'board') return void (slotNow() && goSlot(flowEdge(flowSteps, slotNow()!, false)));
        return setCur(nav[nav.length - 1]?.path ?? null);
      case 'scroll.half':
        return pageBy(Number(a.n ?? 1));
      case 'cursor.left':
        return view === 'board' ? moveCol(-Number(a.n ?? 1)) : view === 'tree' ? treeLeft() : undefined;
      case 'cursor.right':
        return view === 'board' ? moveCol(Number(a.n ?? 1)) : view === 'tree' ? fold('open') : undefined;
      case 'explorer.filter':
        return void filterEl?.focus();
      case 'explorer.match.next':
        return moveCur(1);
      case 'explorer.match.prev':
        return moveCur(-1);
      case 'project.tab':
        return setView(a.view as ViewId);
      case 'project.tab.next':
      case 'project.tab.prev': {
        const open: ViewId[] = VIEW_IDS.filter((v) => v !== 'roadmap');
        const i = open.indexOf(view);
        return setView(open[(i + (c.command === 'project.tab.next' ? 1 : -1) + open.length) % open.length]);
      }
      case 'project.display': {
        // `v` cycles Lista → Quadro → Árvore (Issues only).
        const i = DISPLAYS.indexOf(view);
        return i < 0 ? undefined : setView(DISPLAYS[(i + 1) % DISPLAYS.length]);
      }
      case 'panel.toggle':
        return panel.toggle();
      case 'panel.focus':
        return panel.swapFocus();
      case 'panel.dock':
        return panel.setDock(a.side === 'left' ? 'left' : 'right');
      case 'project.lens':
        return lens(a.lens as Lens);
      case 'project.group':
        return nextGroup();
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
        anchor = anchor ? null : cur;
        return;
      case 'project.item.delete':
        return askCancel();
      case 'project.item.yank':
        return yank();
      case 'project.item.edit':
        return openCapture('edit');
      case 'project.item.add':
        return openCapture(a.child ? 'child' : 'add');
      case 'project.reports':
        return void toasts.push(t.pane.reportsSoon, 'info');
      case 'project.fold':
        return fold(a.op as 'open' | 'close' | 'toggle');
      case 'history.undo':
        return void store.undo();
      case 'history.redo':
        return void store.redo();
      default:
        return void toasts.push(t.pane.roadmapSoon, 'info');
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

  let digitTimer: ReturnType<typeof setTimeout> | null = null;

  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.altKey || !e.isTrusted && !e.key) return;
    if ((e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"], [role="dialog"]')) return;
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
      if (e.key === 'y' || e.key === 'Y' || e.key === 'Enter') doMove(fa.row, fa.to, fa.o, fa.place);
      return;
    }
    if (e.key === 'Escape') {
      if (help) help = false;
      else if (anchor) anchor = null;
      else return;
      e.preventDefault();
      return;
    }
    // Space belongs to the shell (leader); ⌘ chords too, but ⌘K is the palette.
    if (e.key === ' ' || e.metaKey) return;
    const res = km.feed(e, { tab: view, panel: panel.open });
    if (!res) return;
    if (res.command === 'pending') {
      // `g` also starts the shell's `g b` / `g s`: leave the key to it.
      if (km.pending !== 'g') e.preventDefault();
      // A lone 1–4 on the board waits for a motion (`3l`), else it is the tab.
      if (view === 'board' && /^[1-4]$/.test(km.pending || km.typedCount)) {
        if (digitTimer) clearTimeout(digitTimer);
        digitTimer = setTimeout(() => {
          const c = km.takeTab();
          if (c) run(c);
        }, 600);
      }
      return;
    }
    if (digitTimer) {
      clearTimeout(digitTimer);
      digitTimer = null;
    }
    if (!VIEW_COMMANDS.has(res.command)) {
      if (res.command === 'help.open') {
        e.preventDefault();
        help = !help;
      }
      return;
    }
    e.preventDefault();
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
    const v = /^(list|lista|board|quadro|tree|arvore|árvore)$/i.exec(s);
    if (v) {
      setView(/^(list|lista)$/i.test(v[1]) ? 'list' : /^(board|quadro)$/i.test(v[1]) ? 'board' : 'tree');
      return true;
    }
    return false;
  }

  const legendItems = $derived.by(() => {
    const k = t.keys;
    const base = [
      { keys: 'j k', label: k.cursor },
      { keys: '⏎', label: k.open },
      { keys: 'a', label: k.add },
      { keys: '/', label: k.filter },
      { keys: 'x', label: k.done },
      { keys: 'm', label: k.status },
      { keys: 'p', label: k.projects },
      { keys: 's', label: k.lens },
      { keys: 'u', label: k.undo },
      { keys: '1–3', label: k.views },
      { keys: 'f', label: tnApp.hints },
      { keys: '?', label: k.help },
    ];
    if (view === 'board') {
      const q = tq.keys;
      return [
        { keys: 'h l', label: q.step },
        { keys: 'j k', label: q.card },
        { keys: 'H L', label: q.flow },
        { keys: 'J K', label: q.reorder },
        { keys: 'm', label: q.move },
        { keys: 'x', label: q.advance },
        { keys: '⇥', label: q.panel },
        { keys: 'C', label: q.comment },
        { keys: 'f', label: tnApp.hints },
        { keys: '/', label: k.filter },
        { keys: 'u', label: k.undo },
        { keys: '?', label: k.help },
      ];
    }
    if (view === 'list') base.splice(2, 0, { keys: 'H L', label: k.status }, { keys: 'J K', label: k.reorder });
    if (view === 'tree') base.splice(2, 0, { keys: 'z a', label: k.fold }, { keys: '> <', label: k.parent });
    return base;
  });
  const viewLabels = $derived<Record<ViewId, string>>({ list: t.views.list, board: t.views.board, tree: t.views.tree, roadmap: t.views.roadmap });
  const legend = $derived({ mode: view === 'roadmap' ? t.pane.legendMode : fmt(tn.display.status, { display: viewLabels[view] }), items: legendItems, ex });
  const emptyText = $derived(store.rows.length === 0 ? t.filter.emptyBook : t.filter.empty);
  const pendingList = $derived(store.pending);
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  class="p2"
  class:p2-calm={!motionAllowed()}
  data-space-leader
  bind:this={root}
  tabindex="-1"
  onkeydown={onkey}
  onfocus={(e) => { if (e.target === root && !picker && !cap) root?.focus(); }}
  onfocusin={() => { panel.source = panelSource; panel.focused = false; }}
  use:legendWhileFocused={legend}
  aria-label={fmt(t.pane.aria, { name: title })}
  data-testid="project2-view"
  data-view={view}
>
  <header class="p2-bar">
    <span class="p2-name" title={p.notePath}>{title}{#if store.overview}<span class="p2-ov"> · {t.overview.name}</span>{/if}</span>
    {#if store.model}<span class="p2-meta">{plural(t.head.open, counts)}{#if cycleName} · {fmt(t.head.cycle, { name: cycleName })}{/if}{#if store.offline} · {t.head.offline}{/if}</span>{/if}
    <div class="ui-seg p2-views" role="tablist" aria-label={t.pane.views}>
      <button type="button" role="tab" aria-selected={view !== 'roadmap'} class:active={view !== 'roadmap'} onclick={() => setView(rememberedDisplay())} title={fmt(t.pane.viewTitle, { label: tn.display.issues, n: 1 })} data-testid="p2-tab-issues">{tn.display.issues}</button>
      <button type="button" role="tab" aria-selected={view === 'roadmap'} class:active={view === 'roadmap'} onclick={() => setView('roadmap')} title={fmt(t.pane.viewTitle, { label: tn.display.roadmap, n: 4 })} data-testid="p2-tab-roadmap">{tn.display.roadmap}</button>
    </div>
    <span class="p2-sp"></span>
    {#if hasOverview || !readOnly}
      <button type="button" class="ui-btn ghost sm" class:on={store.overview} aria-pressed={store.overview} onclick={() => void toggleOverview()} title={store.overview ? t.overview.backTitle : hasOverview ? t.overview.openTitle : t.overview.enableTitle} data-testid="p2-overview">{store.overview ? t.overview.back : hasOverview ? t.overview.name : t.overview.enable}</button>
    {/if}
    {#if store.ruleWarnings.length}<button type="button" class="ui-btn ghost sm p2-warn" onclick={() => (rulesOpen = true)} title={fmt(tp21.rules.warnTitle, { text: store.ruleWarnings[0] })} data-testid="p2-rule-warn">⚠ {tp21.rules.warnings}</button>{/if}
    {#if !store.overview && !readOnly && store.current}<button type="button" class="ui-btn ghost sm" onclick={() => (rulesOpen = true)} title={tp21.rules.buttonTitle} data-testid="p2-rules">{tp21.rules.button}</button>{/if}
    {#if p.onsource}<button type="button" class="ui-btn ghost sm" onclick={() => p.onsource?.()} title={t.pane.noteTitle}>{t.pane.note}</button>{/if}
    {#if p.paneControls}{@render p.paneControls()}{/if}
  </header>

  <div class="p2-filter">
    <span class="p2-slash" aria-hidden="true">/</span>
    <input
      bind:this={filterEl}
      bind:value={filterText}
      type="text"
      placeholder={t.filter.placeholder}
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
    {#if filterText}<button type="button" class="p2-x" aria-label={t.filter.clear} title={t.filter.clear} onclick={() => { filterText = ''; filterTouched = true; root?.focus(); }}>×</button>{/if}
    <span class="p2-count" aria-live="polite">{plural(t.filter.count, hits.length)}</span>
    {#if view !== 'roadmap'}
      <div class="ui-seg p2-display" role="group" aria-label={tn.display.label} data-testid="p2-display">
        {#each DISPLAYS as d, i (d)}
          <button type="button" aria-pressed={view === d} class:active={view === d} onclick={() => setView(d)} title={fmt(t.pane.viewTitle, { label: viewLabels[d], n: i + 1 })} data-testid={`p2-view-${d}`}>{viewLabels[d]}</button>
        {/each}
      </div>
    {/if}
    {#if view === 'list'}<button type="button" class="ui-btn ghost sm" onclick={nextGroup} title={t.group.title}>{fmt(t.group.by, { by: t.group.names[group] })}</button>{/if}
    {#if !readOnly}<button type="button" class="ui-btn ghost sm" onclick={openAdoptPicker} title={tp21.adopt.addTitle} data-testid="p2-adopt">{tp21.adopt.add}</button>{/if}
    {#if !readOnly}<button type="button" class="ui-btn sm" onclick={() => openCapture('add')} title={t.cap.open} data-testid="p2-add">+ {t.cap.add}</button>{/if}
  </div>

  {#if pendingList.length}
    <ul class="p2-pend" aria-label={t.cap.pendingTitle}>
      {#each pendingList as pc (pc.key)}
        <li class:err={!!pc.error}>
          <span class="p2-badge">{pc.error ? t.cap.failed : t.cap.pending}</span>
          <span class="p2-pl">{pc.line}</span>
          {#if pc.error}<span class="p2-pe">{pc.error}</span>{/if}
          <button type="button" class="p2-x" aria-label={t.cap.drop} title={t.cap.drop} onclick={() => store.dropPending(pc.key)}>×</button>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="p2-body">
    {#if store.error && !store.rows.length}
      <p class="p2-err" role="alert">{store.error}</p>
    {:else if store.loading && !store.rows.length}
      <div class="p2-skel" aria-busy="true">{#each [62, 88, 74, 91, 55] as w, i (i)}<span class="skeleton" style="width: {w}%"></span>{/each}</div>
    {:else if store.model && store.model.model !== 2}
      <p class="p2-err" role="alert">{t.err.needsServer}</p>
    {:else if reg && nav.length === 0 && view !== 'board'}
      <p class="p2-empty">{emptyText}</p>
    {:else if reg}
      {#if view === 'list'}
        <IssueListView bind:this={listRef} items={listItems} {reg} projects={projectMap} here={store.project} {cur} selected={selection} fresh={store.fresh} label={t.views.list} onpick={(r, e) => { setCur(r.path, false); if (e.shiftKey) anchor = anchor ?? cur; else anchor = null; root?.focus({ preventScroll: true }); }} onopen={(r) => openRow(r)} onstatus={(r) => { setCur(r.path, false); openPicker('status'); }} />
      {:else if view === 'tree'}
        <IssueTreeView bind:this={treeRef} {lines} {reg} projects={projectMap} here={store.project} {cur} selected={selection} fresh={store.fresh} label={t.views.tree} onpick={(r, e) => { setCur(r.path, false); if (e.shiftKey) anchor = anchor ?? cur; else anchor = null; root?.focus({ preventScroll: true }); }} onopen={(r) => openRow(r)} onstatus={(r) => { setCur(r.path, false); openPicker('status'); }} onfold={(r) => fold('toggle', r.path)} />
      {:else}
        <FlowBoard
          bind:this={boardRef}
          steps={flowSteps}
          arrows={flowArrowList}
          {reg}
          {cur}
          {curStage}
          selected={selection}
          fresh={store.fresh}
          ringHidden={panel.focused}
          {inset}
          insetSide={panel.dock}
          stats={statsOfRow}
          {dragCheck}
          label={t.views.board}
          onpick={(r) => { setCur(r.path, false); anchor = null; root?.focus({ preventScroll: true }); }}
          onpickstage={(id) => { curStage = id; cur = null; root?.focus({ preventScroll: true }); }}
          onopen={(r) => openRow(r)}
          ondropcard={onFlowDrop}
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
      <RulesDialog vaultID={p.vaultID} noteID={nid} path={store.project} {reg} rows={store.rows} onclose={() => { rulesOpen = false; void tick().then(() => root?.focus({ preventScroll: true })); }} onsaved={(w) => { store.ruleWarnings = w; }} />
    {/if}
  {/if}

  {#if notePick}
    <Picker title={tp21.adopt.pickNote} items={adoptable} empty={tp21.adopt.pickNoteEmpty} onpick={adoptPicked} onclose={closeNotePick} />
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
  .p2-views { overflow-x: auto; scrollbar-width: none; flex: none; max-width: 100%; }
  .p2-views button { display: inline-flex; align-items: center; gap: 5px; }
  .p2-sp { flex: 1; }
  .p2 :global(.ui-btn.on) { background: var(--accent-wash); }
  .p2-filter { position: relative; display: flex; align-items: center; gap: var(--sp-2); padding: 5px var(--sp-3); border-bottom: 1px solid var(--hairline); }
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
  .p2-pend li.err .p2-badge { background: color-mix(in oklch, var(--color-warning) 18%, transparent); color: var(--color-warning); }
  .p2-pl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
