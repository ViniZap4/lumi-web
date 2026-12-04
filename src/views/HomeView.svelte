<script lang="ts">
  // Início (HOME.md + HOME2.md, owner decisions 2026-12-03): the launch
  // view, and where an empty book returns to (Esc). A calm page over
  // every account on this device:
  //   header      greeting + today's date, one sync dot per account
  //   ações       Nova nota · Agenda · Calendário · Hoje · Paleta · Buscar
  //   Hoje        today + overdue across all books (agenda.read per book,
  //               bounded concurrency, cached; sections fill in)
  //   Recentes    the last notes opened on this device (local only);
  //               `b` narrows them to one book
  //   Livros      the focused book large on the left (state, notes,
  //               account, its recents), a dense list on the right;
  //               open → the book's own opening rule (SPEC-PARTE2 §2)
  //   Ações       the quick actions, the cursor's last stop (Apple order)
  // Keys: the explorer's motions (lib/shell-keymap 'list' context +
  // lib/list-motion): j/k with counts, gg/G, ⌃d/⌃u, / filter with n/N,
  // h back (clears a filter), l/Enter open, o open in a split, Tab /
  // Shift-Tab sections, x concludes a Hoje item, gS its status, m the
  // row's menu, f hint mode, b the Recentes book, gb Livros, g1–g9 open
  // a book, r refreshes, Space the palette, Esc back to the open book.
  // Keyboard pass (owner 2026-12-03): the cursor is always visible and
  // focused, survives toasts / menus / overlays and returning from a book
  // (lib/home/home-cursor). Own lazy chunk (App.svelte).
  import TaskStatusMark from '../components/TaskStatusMark.svelte';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { books } from '../lib/books.svelte.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import { accounts, type Account } from '../lib/accounts.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { isEditableTarget } from '../lib/shortcuts.ts';
  import { HomeKeymap, type HomeAction } from '../lib/home/home-keymap.ts';
  import { VerbHistory } from '../lib/verb-history.ts';
  import { cursorAt, cursorIndex, rememberCursor, rememberedCursor, sectionJump, type HomeCursor, type HomeSection } from '../lib/home/home-cursor.ts';
  import { homeMenu, type HomeMenuID } from '../lib/home/home-menu.ts';
  import { matches, nextMatch, stepCursor } from '../lib/list-motion.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { readAgenda, rescheduleItem, runItemOp, toggleItem, type AgendaItem } from '../lib/dates/agenda.svelte.ts';
  import { todayLocal, dayLabel, quickDates } from '../lib/dates/when.ts';
  import HintOverlay from '../components/HintOverlay.svelte';
  import { inlineTitle } from '../lib/dates/inline.ts';
  import DateIcon from '../components/DateIcon.svelte';
  import { RECENTS_SHOWN, cycleFilter, recentsOfBook, type RecentRow } from '../lib/home/recents.ts';
  import { loadRecentRows } from '../lib/home/recents-live.ts';
  import { TodayAggregator, type TodayBook } from '../lib/home/today.svelte.ts';
  import { TODAY_SHOWN, accountState, greeting, longDate, relTime, type TodayRow } from '../lib/home/today.ts';
  import type { Book } from '../lib/books-model.ts';
  import type { PaletteCommand } from '../lib/palette.ts';
  import type { NoteSummary } from '../lib/types.ts';
  import type { LegendItem } from '../lib/legend.ts';
  import SyncDot from '../components/SyncDot.svelte';
  import NoteIcon from '../components/NoteIcon.svelte';
  import ToastStack from '../components/ToastStack.svelte';
  import CommandLegend from '../components/CommandLegend.svelte';
  import BookFocus from '../components/books/BookFocus.svelte';
  import BookRowContent from '../components/books/BookRowContent.svelte';
  import { lazyComponent } from './vault/lazy.svelte.ts';
  // The Hoje item menu (right click: … Transformar em nota) loads on use.
  const ItemMenu = lazyComponent(() => import('../components/dates/ItemMenu.svelte'));

  const CommandPalette = lazyComponent(() => import('../components/CommandPalette.svelte'));
  const VaultCreateModal = lazyComponent(() => import('../components/VaultCreateModal.svelte'));
  const HelpOverlay = lazyComponent(() => import('../components/HelpOverlay.svelte'));

  // ---- clock -----------------------------------------------------------------
  let now = $state(new Date());
  const today = $derived(todayLocal(now));
  const clock = setInterval(() => (now = new Date()), 60_000);
  onDestroy(() => clearInterval(clock));

  // ---- books -----------------------------------------------------------------
  const order = $derived(books.ordered);
  /** The book Agenda / Calendário / Hoje / Nova nota act on. */
  const defaultBook = $derived<Book | null>(books.active ?? order[0] ?? null);
  const groups = $derived(
    accounts.list
      .map((a) => ({ account: a, books: order.filter((b) => books.accountKeyOf(b) === a.key) }))
      .filter((g) => g.books.length > 0 || g.account.status === 'needs_login'),
  );
  function accountDot(a: Account): 'needs_login' | 'error' | 'offline' | 'syncing' | 'up_to_date' | 'read_only' | 'not_bound' {
    const own = order.filter((b) => books.accountKeyOf(b) === a.key).map((b) => sync.statusOf(b).state);
    if (a.status === 'needs_login') return 'needs_login';
    const feed = sync.feedOf(a.key)?.state;
    return accountState(own, feed === 'open' ? 'up_to_date' : feed === 'backoff' ? 'offline' : 'syncing');
  }

  // ---- Hoje ------------------------------------------------------------------
  const agg = new TodayAggregator((v, args, signal) => readAgenda(v, args, signal));
  onDestroy(() => agg.destroy());
  const todayBooks = $derived<TodayBook[]>(
    order.map((b, i) => {
      const st = sync.statusOf(b).state;
      return {
        vault: b.vault_id,
        name: b.name,
        order: i,
        head: sync.catchUp[b.id]?.head ?? 0,
        // "offline" also covers a feed still connecting: only a real
        // network failure (or a sign-in) stops the read.
        readable: !books.revoked[b.id] && st !== 'needs_login' && !sync.isOffline(b),
      };
    }),
  );
  // Reload when a book's head moves (feed) or the day changes; the
  // aggregator asks only books whose cached answer went stale.
  const todaySig = $derived(today + '|' + todayBooks.map((b) => `${b.vault}:${b.head}:${b.readable ? 1 : 0}`).join(','));
  let loadTimer: ReturnType<typeof setTimeout> | null = null;
  let firstLoad = true;
  $effect(() => {
    void todaySig;
    untrack(() => {
      if (loadTimer) clearTimeout(loadTimer);
      if (firstLoad) {
        firstLoad = false;
        void agg.load(todayBooks, today);
        return;
      }
      loadTimer = setTimeout(() => void agg.load(todayBooks, today), 400);
    });
  });
  onDestroy(() => loadTimer && clearTimeout(loadTimer));
  const hoje = $derived(agg.rows.slice(0, TODAY_SHOWN));
  const hojeMore = $derived(Math.max(0, agg.rows.length - TODAY_SHOWN));

  // ---- Recentes (every account; `b` narrows them to one book) -------------------
  let allRecents = $state.raw<RecentRow[]>(loadRecentRows());
  $effect(() => {
    void books.list.length;
    void accounts.list.length;
    allRecents = untrack(() => loadRecentRows());
  });
  const bookName = (vault: string) => books.bookForVault(vault)?.name ?? '';
  const isOf = (r: RecentRow, b: Book) => r.vault === b.vault_id && r.account === books.accountKeyOf(b);
  const recentsOf = (b: Book, n = RECENTS_SHOWN) => recentsOfBook(allRecents, b.vault_id, books.accountKeyOf(b), n);
  /** Books `b` cycles through: the ones with something to show. */
  const recentBookIDs = $derived(order.filter((b) => allRecents.some((r) => isOf(r, b))).map((b) => b.id));
  let recentsBookID = $state<string | null>(null);
  const recentsBook = $derived(recentsBookID ? (books.list.find((b) => b.id === recentsBookID) ?? null) : null);
  const recents = $derived(recentsBook ? recentsOf(recentsBook) : allRecents.slice(0, RECENTS_SHOWN));
  function cycleRecents(dir: 1 | -1 = 1): void {
    // On a Livros row: that book's recents (Apple parity).
    if (cur?.sec === 'livros') return pinRecents(cur.book);
    const inRecents = cur?.sec === 'recentes';
    recentsBookID = cycleFilter(recentBookIDs, recentsBookID, dir);
    if (inRecents) void tick().then(() => jumpTo('recentes'));
  }
  /** Recentes narrowed to `b`, cursor on its first row. */
  function pinRecents(b: Book | null): void {
    if (!b) return;
    if (!allRecents.some((r) => isOf(r, b))) return flash(`Nenhuma nota aberta em ${b.name} neste aparelho.`);
    recentsBookID = b.id;
    void tick().then(() => jumpTo('recentes'));
  }

  // ---- `/` filter (all three sections; n / N walk the matches) -------------------
  let query = $state('');
  let lastQuery = $state('');
  let filterOpen = $state(false);
  let filterInput = $state<HTMLInputElement | null>(null);
  function setQuery(q: string): void {
    query = q;
    if (q.trim()) lastQuery = q;
  }
  async function openFilter(): Promise<void> {
    filterOpen = true;
    await tick();
    filterInput?.focus();
    filterInput?.select();
  }
  function closeFilter(clear: boolean): void {
    if (clear) setQuery('');
    filterOpen = query !== '';
    void tick().then(focusCursor);
  }
  function onFilterKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeFilter(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      closeFilter(false);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor(cursor + (e.key === 'ArrowDown' ? 1 : -1));
    }
  }

  // ---- what each section shows -------------------------------------------------
  const hojeRows = $derived(hoje.filter((r) => matches(`${r.item.title} ${r.book}`, query)));
  const recRows = $derived(recents.filter((r) => matches(`${r.title} ${bookName(r.vault)}`, query)));
  const bookGroups = $derived(
    groups
      .map((g) => ({ ...g, books: g.books.filter((b) => matches(`${b.name} ${g.account.username}`, query)) }))
      .filter((g) => g.books.length > 0 || (!query.trim() && g.account.status === 'needs_login')),
  );

  // ---- Ações (the quick actions: the last section, Apple's order) ---------------
  type QuickID = 'new' | 'agenda' | 'calendar' | 'today' | 'palette' | 'filter';
  const QUICK: ReadonlyArray<{ id: QuickID; label: string; keys: string; book: boolean }> = [
    { id: 'new', label: 'Nova nota', keys: '␣nn', book: true },
    { id: 'agenda', label: 'Agenda', keys: '␣da', book: true },
    { id: 'calendar', label: 'Calendário', keys: '␣dc', book: true },
    { id: 'today', label: 'Hoje', keys: '␣dh', book: true },
    { id: 'palette', label: 'Paleta', keys: '␣␣', book: false },
    { id: 'filter', label: 'Filtrar', keys: '/', book: false },
  ];
  function runQuick(id: QuickID): void {
    if (id === 'palette') paletteMode = 'all';
    else if (id === 'filter') void openFilter();
    else inBook(id);
  }

  // ---- navigation: one cursor over the sections, kept on its item ---------------
  type NavItem =
    | { sec: 'hoje'; key: string; label: string; row: TodayRow }
    | { sec: 'recentes'; key: string; label: string; row: RecentRow }
    | { sec: 'livros'; key: string; label: string; book: Book }
    | { sec: 'acoes'; key: string; label: string; action: QuickID };
  const nav = $derived<NavItem[]>([
    ...hojeRows.map((r): NavItem => ({ sec: 'hoje', key: 'h:' + r.vault + ':' + (r.item.note_id ?? r.item.note) + ':' + r.item.order + ':' + r.item.title, label: `${r.item.title} ${r.book}`, row: r })),
    ...recRows.map((r): NavItem => ({ sec: 'recentes', key: 'r:' + r.account + ':' + r.vault + ':' + r.note, label: `${r.title} ${bookName(r.vault)}`, row: r })),
    ...bookGroups.flatMap((g) => g.books.map((b): NavItem => ({ sec: 'livros', key: 'b:' + b.id, label: `${b.name} ${g.account.username}`, book: b }))),
    // Ações sit out a filter (they match nothing); a book action needs a book.
    ...(query.trim() ? [] : QUICK.filter((q) => !q.book || defaultBook)).map((q): NavItem => ({ sec: 'acoes', key: 'a:' + q.id, label: q.label, action: q.id })),
  ]);
  const navKeys = $derived(nav.map((n) => n.key));
  const navAt = $derived(new Map(nav.map((n, i) => [n.key, i])));
  /** The cursor follows its item when lists change around it (a filter,
   *  Hoje filling in); a vanished item leaves it at the same row; until
   *  the user moves it, it stays on the first row (Hoje's late rows do
   *  not push it into Recentes). Remembered for `Space g h`. */
  let cursorState = $state<HomeCursor>(rememberedCursor());
  const cursor = $derived(cursorIndex(navKeys, cursorState));
  function setCursor(i: number): void {
    if (nav.length === 0) return;
    cursorState = cursorAt(navKeys, i);
    rememberCursor(cursorState);
  }
  /** A row took focus (click, hint, Tab from the browser): the cursor
   *  follows, without counting as a move when it is already there. */
  function onRowFocus(i: number): void {
    if (i !== cursor) setCursor(i);
  }
  const cur = $derived<NavItem | undefined>(nav[cursor]);
  const curSec = $derived<HomeSection | null>(cur?.sec ?? null);
  /** The book the Livros column shows large: the one under the cursor,
   *  else the open book, else the first. */
  const focusBook = $derived<Book | null>(cur?.sec === 'livros' ? cur.book : (books.active ?? bookGroups[0]?.books[0] ?? order[0] ?? null));

  let root = $state<HTMLElement | null>(null);
  let viewEl = $state<HTMLElement | null>(null);
  /** Keyboard-first device (a fine pointer) or a key was pressed here:
   *  the cursor row holds focus. Touch-only devices keep the page calm. */
  let keyboardFirst = false;
  function cursorEl(): HTMLElement | null {
    return root?.querySelector<HTMLElement>(`[data-nav="${cursor}"]`) ?? null;
  }
  function focusCursor(): void {
    const el = cursorEl();
    el?.focus({ preventScroll: true });
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' });
  }
  /** Focus is nowhere (on body, or on a row that just left the DOM). */
  function focusLost(): boolean {
    if (typeof document === 'undefined') return false;
    const a = document.activeElement as HTMLElement | null;
    return !a || a === document.body || !a.isConnected;
  }
  async function followFocus(): Promise<void> {
    await tick();
    const a = document.activeElement as HTMLElement | null;
    // Keep focus where the user put it (a button, the filter field).
    if (a && a !== document.body && a.isConnected && !a.hasAttribute?.('data-nav')) return;
    if (a?.getAttribute?.('data-nav') === String(cursor) && a.isConnected) return;
    if (a?.hasAttribute?.('data-nav') || keyboardFirst) focusCursor();
  }
  // The cursor moved, or the rows moved under it (Hoje filling in, a
  // filter): focus follows the cursor row.
  $effect(() => {
    void cursor;
    void navKeys;
    void followFocus();
  });
  // Never lose focus to <body>: a concluded row leaving Hoje, a toast, a
  // menu / palette / help / hint mode / modal closing, the filter
  // closing — the cursor row takes it back (on the next frame, once the
  // overlay's own focus restore has run).
  $effect(() => {
    void nav.length;
    void cursor;
    const busy = overlayOpen() || !!itemMenu || hintsOpen || filterOpen;
    if (busy) return;
    void tick().then(() => {
      requestAnimationFrame(() => {
        if (keyboardFirst && focusLost() && !overlayOpen() && !itemMenu && !hintsOpen) focusCursor();
      });
    });
  });

  function jumpTo(sec: HomeSection): boolean {
    const at = nav.findIndex((x) => x.sec === sec);
    if (at >= 0) setCursor(at);
    return at >= 0;
  }
  function jumpSection(dir: 1 | -1): void {
    const at = sectionJump(nav.map((n) => n.sec), cursor, dir);
    if (at != null) setCursor(at);
  }

  // ---- actions -------------------------------------------------------------------
  function flash(text: string, tone: 'info' | 'warn' | 'error' = 'info'): void {
    toasts.push(text, tone);
  }

  function openBook(b: Book): void {
    if (sync.statusOf(b).state === 'needs_login') {
      uiState.openSignIn(b.server_url, b.account);
      return;
    }
    books.setActive(b.id);
  }

  /** The item menu (`m`, the menu key, right click) of a row. */
  let itemMenu = $state<{ item: NavItem; x: number; y: number } | null>(null);
  let hintsOpen = $state(false);
  // Leaving Início (a book opened, Esc): remember a moved cursor.
  onDestroy(() => {
    if (cursorState.touched && nav.length > 0) rememberCursor(cursorAt(navKeys, cursor));
  });
  function openMenu(i: number, at?: { x: number; y: number }): void {
    const n = nav[i];
    if (!n) return;
    if (n.sec === 'acoes') return flash('As ações não têm menu: ⏎ executa.');
    setCursor(i);
    let p = at;
    if (!p) {
      const r = root?.querySelector<HTMLElement>(`[data-nav="${i}"]`)?.getBoundingClientRect();
      p = { x: (r?.left ?? 40) + 24, y: (r?.bottom ?? 80) + 2 };
    }
    itemMenu = { item: n, ...p };
  }
  const menuActions = $derived.by(() => {
    const m = itemMenu?.item;
    if (!m) return [];
    const spec = homeMenu(m.sec, m.sec === 'hoje' ? { item: m.row.item, readOnly: books.isReadOnly(m.row.vault), today } : {});
    return spec.map((e) => ({ ...e, run: () => runMenu(m, e.id) }));
  });
  function runMenu(m: NavItem, id: HomeMenuID): void {
    const i = navAt.get(m.key) ?? cursor;
    switch (id) {
      case 'open': return runNav(i);
      case 'split': return runNav(i, m.sec !== 'livros');
      case 'recentsBook':
        if (m.sec === 'livros') return pinRecents(m.book);
        if (m.sec === 'recentes') return pinRecents(books.bookForVault(m.row.vault));
        return;
    }
    if (m.sec !== 'hoje') return;
    const r = m.row;
    switch (id) {
      case 'linked': return openLinked(r);
      case 'toggle': return void toggle(r);
      case 'status': return void pickStatus(r);
      case 'promote': return void promoteRow(r);
      case 'today':
      case 'tomorrow':
      case 'nextWeek': {
        const q = quickDates(today);
        return void reschedule(r, id === 'today' ? q[0].date : id === 'tomorrow' ? q[1].date : q[2].date);
      }
    }
  }
  const reloadBook = (vault: string) => () => void agg.load(todayBooks, today, { only: vault });
  /** `u` / `.` on Início: its writes (x, status, reagendar), newest first;
   *  `.` runs the last one again on the cursor's Hoje item. */
  const history = new VerbHistory<TodayRow>();
  async function undoLast(): Promise<void> {
    const err = await history.undo();
    if (err) flash(err, 'warn');
    void agg.load(todayBooks, today, { force: true });
  }
  async function reschedule(r: TodayRow, date: string): Promise<void> {
    if (books.isReadOnly(r.vault)) return flash('Somente leitura: você não pode alterar este livro.', 'warn');
    const res = await rescheduleItem(r.vault, r.item, date, reloadBook(r.vault));
    if (!res.ok) flash(res.error, 'warn');
    else history.record(res.undo, (x) => reschedule(x, date));
    void agg.load(todayBooks, today, { only: r.vault, force: true });
  }
  /** `gS` / the menu's "Mudar status…": the status picker at the row,
   *  then task.setStatus / card.setStatus (one undoable op). */
  async function pickStatus(r: TodayRow): Promise<void> {
    const it = r.item;
    if (!((it.kind === 'task' || it.kind === 'card') && it.addr)) return flash('Só tarefas e cartões têm status.', 'warn');
    if (books.isReadOnly(r.vault)) return flash('Somente leitura: você não pode alterar este livro.', 'warn');
    const el = cursorEl();
    const box = el?.getBoundingClientRect();
    const [{ openStatusPicker }, { renderTaskStatuses }, { statusArgs }] = await Promise.all([
      import('../lib/status-picker.ts'),
      import('../lib/task-status-current.ts'),
      import('../lib/task-status-edit.ts'),
    ]);
    const change = await openStatusPicker({
      x: (box?.left ?? 40) + 24,
      y: (box?.bottom ?? 80) + 2,
      set: renderTaskStatuses(),
      current: { symbol: it.status?.symbol ?? (it.done ? 'x' : ' '), modifier: it.status?.modifier ?? '' },
      returnFocus: el,
    });
    if (!change) return;
    await setStatus(r, statusArgs(change));
  }
  async function setStatus(r: TodayRow, args: Record<string, unknown>): Promise<void> {
    const it = r.item;
    if (!((it.kind === 'task' || it.kind === 'card') && it.addr)) return flash('Só tarefas e cartões têm status.', 'warn');
    if (books.isReadOnly(r.vault)) return flash('Somente leitura: você não pode alterar este livro.', 'warn');
    const op = it.kind === 'card' ? 'card.setStatus' : 'task.setStatus';
    const res = await runItemOp(r.vault, it, op, { [it.kind === 'card' ? 'card' : 'task']: it.addr, ...args }, 'Status alterado.', reloadBook(r.vault));
    if (!res.ok) flash(res.error, 'warn');
    else history.record(res.undo, (x) => setStatus(x, args));
    void agg.load(todayBooks, today, { only: r.vault, force: true });
  }
  async function promoteRow(r: TodayRow): Promise<void> {
    const { promoteItemWithToast } = await import('../lib/templates/templates.ts');
    await promoteItemWithToast(r.vault, r.item, (id) => openNote(r.vault, id), () => void agg.load(todayBooks, today, { only: r.vault }));
  }

  /** The promoted note a task or card stands for (agenda linked_note):
   *  by id from the server, else by path. */
  function openLinked(r: TodayRow, split = false): void {
    const it = r.item;
    if (!it.linked_note) return;
    const b = books.bookForVault(r.vault);
    if (!b) return flash('Esse livro não está mais neste aparelho.', 'warn');
    const p: { vault: string; note?: string; path?: string; split?: boolean } = it.linked_note_id ? { vault: r.vault, note: it.linked_note_id } : { vault: r.vault, path: it.linked_note };
    if (split && it.linked_note_id && besideCurrent(r.vault, it.linked_note_id)) return;
    if (split) p.split = true;
    uiState.pendingNote = p;
    openBook(b);
  }

  /** `o` / ⌘-click on another book's note (SPEC-PARTE2 §3.1): the current
   *  book (the last one open) opens as it would, with that note in a
   *  cross-book pane beside it — the app does not move to the other
   *  book. False when there is no other current book (today's `o`). */
  function besideCurrent(vault: string, note: string): boolean {
    const host = books.active;
    if (!host || host.vault_id === vault || sync.statusOf(host).state === 'needs_login') return false;
    uiState.pendingNote = { vault: host.vault_id, beside: { vault, note } };
    openBook(host);
    return true;
  }

  function openNote(vault: string, note: string | undefined, split = false): void {
    const b = books.bookForVault(vault);
    if (!b) return flash('Esse livro não está mais neste aparelho.', 'warn');
    if (split && note && besideCurrent(vault, note)) return;
    if (note) uiState.pendingNote = split ? { vault, note, split: true } : { vault, note };
    openBook(b);
  }

  function inBook(what: 'agenda' | 'calendar' | 'today' | 'new', vault?: string): void {
    const b = vault ? books.bookForVault(vault) : defaultBook;
    if (!b) {
      flash('Crie ou ligue um livro primeiro.', 'warn');
      return;
    }
    if (what !== 'agenda' && what !== 'calendar' && books.isReadOnly(b.vault_id)) {
      flash('Somente leitura: este livro não aceita novas notas.', 'warn');
      return;
    }
    uiState.pendingDates = { vault: b.vault_id, what };
    openBook(b);
  }

  async function toggle(r: TodayRow): Promise<void> {
    const it = r.item;
    if (it.kind !== 'task' && it.kind !== 'card' && it.kind !== 'note') return flash('Este item não tem caixa de seleção.', 'warn');
    if (books.isReadOnly(r.vault)) return flash('Somente leitura: você não pode alterar este livro.', 'warn');
    agg.markDone(r.vault, it, true);
    const res = await toggleItem(r.vault, it, () => void agg.load(todayBooks, today, { only: r.vault }));
    if (!res.ok) {
      agg.markDone(r.vault, { ...it, done: true } as AgendaItem, false);
      flash(res.error, 'warn');
    } else history.record(res.undo, (x) => toggle(x));
    setTimeout(() => void agg.load(todayBooks, today, { only: r.vault }), 600);
  }

  /** Open the item at `i` (`split`: a note beside the book's last one). */
  function runNav(i: number, split = false): void {
    const n = nav[i];
    if (!n) return;
    if (n.sec === 'hoje') openNote(n.row.vault, n.row.item.note_id, split);
    else if (n.sec === 'recentes') openNote(n.row.vault, n.row.note, split);
    else if (n.sec === 'acoes') runQuick(n.action);
    else openBook(n.book);
  }

  /** `h` / Esc / q: one level back — the filter, then the Recentes book.
   *  False when there was nothing to clear. */
  function back(): boolean {
    if (query || filterOpen) {
      closeFilter(true);
      return true;
    }
    if (recentsBookID) {
      recentsBookID = null;
      return true;
    }
    return false;
  }

  /** `[` / `]`: the previous / next book (as everywhere). */
  function stepBook(dir: 1 | -1): void {
    if (order.length === 0) return;
    const at = books.active ? order.findIndex((b) => b.id === books.active?.id) : -1;
    const b = order[(((at < 0 ? (dir > 0 ? -1 : 0) : at) + dir) % order.length + order.length) % order.length];
    if (b) openBook(b);
  }

  function refresh(): void {
    allRecents = loadRecentRows();
    void agg.load(todayBooks, today, { force: true });
    sync.retryAll();
  }

  // ---- palette ---------------------------------------------------------------------
  let paletteMode = $state<null | 'all' | 'command'>(null);
  const paletteCommands = $derived<PaletteCommand[]>([
    { id: 'today', title: 'Hoje (nota do dia)', keys: '␣dh :hoje', leader: 'dh', group: 'daily diário nota do dia today hoje', run: () => inBook('today') },
    { id: 'agenda', title: 'Agenda', keys: '␣da :agenda', leader: 'da', group: 'datas agenda tarefas prazos atrasadas', run: () => inBook('agenda') },
    { id: 'calendar', title: 'Calendário', keys: '␣dc :calendario', leader: 'dc', group: 'datas calendário mês semana', run: () => inBook('calendar') },
    { id: 'new', title: 'Nova nota…', keys: '␣nn', leader: 'nn', group: 'create nova nota', run: () => inBook('new') },
    { id: 'new-daily', title: 'Nova nota do dia', keys: '␣nd', leader: 'nd', group: 'daily diário hoje', run: () => inBook('today') },
    ...order.map((b, i) => ({ id: 'book:' + b.id, title: `Abrir livro: ${b.name}`, keys: i < 9 ? `g${i + 1}` : undefined, group: 'livro book abrir open ' + b.account, run: () => openBook(b) })),
    { id: 'recents-filter', title: 'Recentes: próximo livro', keys: 'b', group: 'recentes filtro livro filter', run: () => cycleRecents(1) },
    { id: 'manage', title: 'Gerenciar livros e contas', group: 'livros books contas accounts sair gerenciar', run: () => books.openPicker() },
    { id: 'new-book', title: 'Novo livro…', group: 'livro book criar create', run: () => (uiState.createBookOpen = true) },
    { id: 'add-server', title: 'Adicionar servidor…', group: 'conta account servidor server entrar login', run: () => uiState.openAddServer() },
    { id: 'settings', title: 'Configurações', keys: ',', group: 'settings ajustes preferências', run: () => uiState.openSettings('general') },
    { id: 'theme', title: 'Tema…', group: 'theme tema cores', run: () => uiState.openThemePicker() },
    { id: 'help', title: 'Atalhos', keys: '?', group: 'keys teclas atalhos ajuda help', run: () => (uiState.helpOpen = true) },
  ]);
  /** Recents as palette notes (id = index into `allRecents`). */
  const paletteNotes = $derived<NoteSummary[]>(
    allRecents.slice(0, 40).map((r, i) => ({ id: String(i), vault_id: r.vault, path: `${bookName(r.vault)}/${r.title}`, title: r.title, created_at: r.at, updated_at: r.at, kind: r.kind === 'canvas' ? 'canvas' : 'markdown' })),
  );
  function runEx(line: string): boolean {
    const l = line.trim().toLowerCase();
    if (/^(in[ií]cio|home)$/.test(l)) return true;
    if (l === 'agenda') return (inBook('agenda'), true);
    if (/^calend[aá]rio$/.test(l)) return (inBook('calendar'), true);
    if (/^(hoje|today|daily)$/.test(l)) return (inBook('today'), true);
    if (/^(settings|configura[cç][oõ]es)$/.test(l)) return (uiState.openSettings('general'), true);
    return false;
  }

  // ---- keys ------------------------------------------------------------------------
  const keymap = new HomeKeymap();
  let pending = $state<string | null>(null);
  function overlayOpen(): boolean {
    return !!(paletteMode || uiState.helpOpen || uiState.accountModal || uiState.createBookOpen || uiState.settings || uiState.themePickerOpen);
  }
  /** Rows that fit the viewport (⌃d / ⌃u move half of it). */
  function pageRows(): number {
    const h = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
    return Math.max(4, Math.floor(h / 44));
  }

  /** One key's action on Início. */
  function run(a: HomeAction): void {
    const to = a.kind === 'section' || a.kind === 'toggle' || a.kind === 'split' || a.kind === 'recentsBook' || a.kind === 'statusPick' || a.kind === 'undo' || a.kind === 'repeat' ? null : stepCursor(a, cursor, nav.length, pageRows());
    if (to != null) return setCursor(to);
    switch (a.kind) {
      case 'section': return jumpSection(a.dir);
      case 'toggle':
        if (cur?.sec === 'hoje') void toggle(cur.row);
        else flash('x conclui os itens de Hoje.');
        return;
      case 'statusPick':
        if (cur?.sec === 'hoje') void pickStatus(cur.row);
        else flash('gS muda o status dos itens de Hoje.');
        return;
      case 'undo': return void undoLast();
      case 'repeat': {
        const err = history.repeat(cur?.sec === 'hoje' ? cur.row : null);
        if (err) flash(err === 'Nenhum item sob o cursor.' ? '. repete nos itens de Hoje.' : err, 'warn');
        return;
      }
      // Opening counts as standing on the row: Space g h comes back to it.
      case 'split': setCursor(cursor); return runNav(cursor, cur?.sec !== 'livros');
      case 'recentsBook': return cycleRecents(1);
      case 'open': setCursor(cursor); return runNav(cursor);
      case 'menu': return openMenu(cursor);
      case 'hints': hintsOpen = true; return;
      case 'prevBook': return stepBook(-1);
      case 'nextBook': return stepBook(1);
      case 'parent': back(); return;
      case 'clearOrBack':
      case 'close':
        // Nothing left to clear: back to the open book (Apple parity).
        if (!back()) books.closeHome();
        return;
      case 'filter': return void openFilter();
      case 'nextMatch':
      case 'prevMatch': {
        const i = nextMatch(nav.map((n) => n.label), cursor, a.kind === 'nextMatch' ? 1 : -1, query, lastQuery);
        if (i == null) flash('Nenhum filtro ainda: / para filtrar.');
        else setCursor(i);
        return;
      }
      case 'book': {
        const b = order[a.n - 1];
        if (b) openBook(b);
        return;
      }
      // `gb`: the books level here is the Livros section.
      case 'picker': jumpTo('livros'); return;
      case 'home': setCursor(0); return;
      case 'refresh': return refresh();
      case 'palette': paletteMode = 'all'; return;
      case 'command': paletteMode = 'command'; return;
      case 'settings': uiState.openSettings('general'); return;
      case 'help': uiState.helpOpen = true; return;
    }
  }

  function handleKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || isEditableTarget(e.target) || overlayOpen() || itemMenu || hintsOpen || e.metaKey || e.altKey) return;
    keyboardFirst = true;
    if (e.ctrlKey && e.key === 'k') {
      e.preventDefault();
      paletteMode = 'all';
      return;
    }
    // A focused plain button keeps Tab, Enter and Space.
    const onButton = (e.target as HTMLElement | null)?.matches?.('button:not([data-nav]), a[href]');
    if (onButton && (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ')) return;
    const a = keymap.feed(e);
    pending = keymap.pending;
    if (!a) return;
    e.preventDefault();
    if (a.kind === 'pending') return;
    // A key always brings the cursor row back into focus and view (focus
    // may sit on a hint-clicked link or nowhere).
    const before = cursor;
    run(a);
    if (cursor === before && focusLost()) void tick().then(focusCursor);
  }

  onMount(() => {
    window.addEventListener('keydown', handleKey);
    // Keyboard-first: the cursor row takes focus where a pointer is fine.
    let fine = false;
    try {
      fine = window.matchMedia('(pointer: fine)').matches;
    } catch {
      /* jsdom */
    }
    keyboardFirst = fine;
    // The remembered row (Space g h comes back where it left), else the first.
    if (fine) void tick().then(() => {
      const el = cursorEl();
      el?.focus({ preventScroll: true });
      el?.scrollIntoView?.({ block: 'nearest' });
    });
    return () => window.removeEventListener('keydown', handleKey);
  });

  // The legend follows the cursor's section: what the keys do HERE.
  const legendBase: LegendItem[] = [
    { keys: 'j k', label: 'mover' },
    { keys: '⏎ l', label: 'abrir' },
    { keys: 'Tab', label: 'seção' },
  ];
  const legendTail: LegendItem[] = [
    { keys: '/', label: 'filtrar' },
    { keys: 'f', label: 'dicas' },
    { keys: 'gb', label: 'livros' },
    { keys: '␣', label: 'comandos' },
    { keys: 'gg G', label: 'topo/fim' },
    { keys: 'n N', label: 'resultados' },
    { keys: '␣dh', label: 'nota de hoje' },
    { keys: 'r', label: 'atualizar' },
    { keys: ',', label: 'ajustes' },
    { keys: '?', label: 'atalhos' },
  ];
  const legend = $derived<LegendItem[]>([
    ...legendBase,
    ...(curSec === 'hoje'
      ? [{ keys: 'x', label: 'concluir' }, { keys: 'm', label: 'menu' }, { keys: 'gS', label: 'status' }, { keys: 'o', label: 'ao lado' }, { keys: 'u .', label: 'desfazer · repetir' }]
      : curSec === 'recentes'
        ? [{ keys: 'o', label: 'ao lado' }, { keys: 'b', label: 'recentes por livro' }, { keys: 'm', label: 'menu' }]
        : curSec === 'livros'
          ? [{ keys: 'b', label: 'recentes do livro' }, { keys: 'm', label: 'menu' }]
          : []),
    ...(recentsBookID || query ? [{ keys: 'Esc', label: 'limpar' }] : books.active ? [{ keys: 'Esc', label: 'voltar ao livro' }] : []),
    ...legendTail,
  ]);
  const focusHints: ReadonlyArray<readonly [string, string]> = [
    ['⏎', 'abrir o livro'],
    ['gb', 'livros'],
    ['␣', 'comandos'],
    ['?', 'atalhos'],
  ];
</script>

<div class="home-view" data-testid="home-view" bind:this={viewEl}>
  <header class="topbar">
    <span class="ui-wordmark"><span class="mark"></span>lumi</span>
    <div class="top-actions">
      <button class="ui-btn ghost sm" type="button" onclick={() => books.openPicker()} data-testid="home-manage">Gerenciar livros</button>
      <button class="ui-btn ghost sm icon" onclick={() => uiState.openThemePicker()} type="button" title="Tema" aria-label="Tema">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/></svg>
      </button>
      <button class="ui-btn ghost sm icon" onclick={() => uiState.openSettings('general')} type="button" title="Configurações (,)" aria-label="Configurações">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10.5" cy="4.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="5.5" cy="11.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
      </button>
    </div>
  </header>

  <main class="content" bind:this={root} aria-label="Início">
    <section class="head" style="--i: 0">
      <p class="ui-eyebrow">início</p>
      <h1 class="greet">{greeting(now)}</h1>
      <p class="date" data-testid="home-date">{longDate(now)}</p>
      {#if accounts.list.length > 0}
        <ul class="acct-dots" aria-label="Contas">
          {#each accounts.list as a (a.key)}
            <li title={`${a.username} @ ${serverLabel(a.server_url)}`}>
              <SyncDot state={accountDot(a)} />
              <span class="acct-name">{a.display_name || a.username}</span><span class="acct-host">@{serverLabel(a.server_url)}</span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    {#each books.banners as b (b.id)}
      <div class="banner" role="status">
        <span>{b.text}</span>
        <button class="ui-link" type="button" aria-label="Fechar aviso" onclick={() => books.dismissBanner(b.id)}>ok</button>
      </div>
    {/each}

    <div class="quick" class:on={curSec === 'acoes'} role="toolbar" aria-label="Ações rápidas" style="--i: 1" data-testid="home-actions">
      {#each QUICK as q (q.id)}
        {@const i = navAt.get('a:' + q.id) ?? -1}
        <button
          class="ui-btn sm"
          class:ghost={!q.book}
          class:cursor={i >= 0 && cursor === i}
          type="button"
          data-nav={i >= 0 ? i : undefined}
          data-testid="home-action"
          tabindex={i >= 0 && cursor === i ? 0 : -1}
          disabled={q.book && !defaultBook}
          onclick={() => { if (i >= 0) setCursor(i); runQuick(q.id); }}
          onfocus={() => i >= 0 && onRowFocus(i)}
        >{q.label} <kbd>{q.keys}</kbd></button>
      {/each}
    </div>

    {#if filterOpen || query}
      <div class="filter" data-testid="home-filter">
        <span class="slash" aria-hidden="true">/</span>
        <input
          class="filter-input"
          type="search"
          placeholder="filtrar hoje, recentes e livros"
          aria-label="Filtrar Início"
          value={query}
          bind:this={filterInput}
          oninput={(e) => setQuery(e.currentTarget.value)}
          onkeydown={onFilterKey}
        />
        <span class="filter-count">{nav.length}</span>
      </div>
    {/if}

    {#if order.length === 0 && !books.loading}
      <section class="empty-books" data-testid="home-no-books" style="--i: 2">
        <span class="ui-wordmark lit"><span class="mark"></span>lumi</span>
        <p>Nenhum livro neste aparelho ainda.</p>
        <div class="empty-actions">
          <button class="ui-btn primary" type="button" onclick={() => (uiState.createBookOpen = true)}>Criar um livro</button>
          <button class="ui-btn" type="button" onclick={() => uiState.openAddServer()}>Entrar num servidor</button>
        </div>
      </section>
    {:else}
      <div class="cols">
        <section class="sec" aria-labelledby="h-hoje" data-testid="home-today" style="--i: 2">
          <div class="sec-head">
            <h2 id="h-hoje" class:on={curSec === 'hoje'}>Hoje</h2>
            <span class="sec-actions">
              <button class="ui-link" type="button" onclick={() => inBook('today', cur?.sec === 'hoje' ? cur.row.vault : undefined)} data-testid="home-daily">Nota de hoje</button>
              <button class="ui-link" type="button" onclick={() => inBook('agenda', cur?.sec === 'hoje' ? cur.row.vault : undefined)}>Ver agenda</button>
            </span>
          </div>
          {#if hojeRows.length > 0}
            <ul class="rows">
              {#each hojeRows as r, i (r.vault + ':' + (r.item.note_id ?? r.item.note) + ':' + r.item.order + ':' + r.item.line + ':' + r.item.title)}
                {@const it = r.item}
                <li class="row" class:cursor={cursor === i} style="--j: {i}">
                  <input
                    type="checkbox"
                    class="check"
                    checked={it.done}
                    disabled={it.kind === 'canvas' || books.isReadOnly(r.vault)}
                    aria-label={`Concluir ${it.title}`}
                    tabindex="-1"
                    onchange={() => void toggle(r)}
                  />
                  <button type="button" class="row-main" data-nav={i} data-testid="home-today-item" tabindex={cursor === i ? 0 : -1} onclick={() => { setCursor(i); runNav(i); }} onfocus={() => onRowFocus(i)} oncontextmenu={(e) => { e.preventDefault(); openMenu(i, { x: e.clientX, y: e.clientY }); }}>
                    <span class="row-title"><TaskStatusMark status={it.status} />{@html inlineTitle(it.title || '(sem título)')}</span>
                    <span class="row-meta">
                      <span class="chip" class:late={r.overdue}><DateIcon kind={r.overdue ? 'overdue' : it.time ? 'clock' : 'calendar'} size={11} />{r.overdue ? dayLabel(today, it.date ?? today) : 'hoje'}{it.time ? ` · ${it.time}` : ''}{#if it.remind}<DateIcon kind="bell" size={11} />{/if}{#if it.recurrence}<DateIcon kind="repeat" size={11} />{/if}</span>
                      {#if it.board}<span class="mono">{it.board}{it.lane ? ` › ${it.lane}` : ''}</span>{/if}
                      <span class="book-tag">{r.book}</span>
                    </span>
                  </button>
                  {#if it.linked_note}<button type="button" class="linked" tabindex="-1" onclick={(e) => { setCursor(i); openLinked(r, e.metaKey || e.ctrlKey); }} title="Abrir a nota {it.linked_note}" data-testid="home-today-linked">↗ abrir nota</button>{/if}
                </li>
              {/each}
            </ul>
            {#if hojeMore > 0 && !query}<p class="more">+{hojeMore} na agenda</p>{/if}
          {:else if query && hoje.length > 0}
            <p class="calm">Nada em Hoje com “{query}”.</p>
          {:else if agg.pending}
            <div class="skel" aria-hidden="true" data-testid="home-today-skeleton">
              {#each [0, 1, 2] as k (k)}<span class="skeleton" style="width: {82 - k * 14}%"></span>{/each}
            </div>
          {:else}
            <p class="calm" data-testid="home-today-empty">Nada para hoje. Um dia livre.</p>
          {/if}
          {#if agg.failed.length > 0}
            <p class="calm small">Sem resposta de {agg.failed.join(', ')}.</p>
          {/if}
        </section>

        <section class="sec" aria-labelledby="h-rec" data-testid="home-recents" style="--i: 3">
          <div class="sec-head">
            <h2 id="h-rec" class:on={curSec === 'recentes'}>Recentes</h2>
            {#if recentBookIDs.length > 0 || recentsBookID}
              <button class="filter-chip" class:on={!!recentsBook} type="button" onclick={() => cycleRecents(1)} title="b: próximo livro" data-testid="home-recents-filter">
                {recentsBook ? recentsBook.name : 'Todos os livros'} <kbd>b</kbd>
              </button>
            {/if}
          </div>
          {#if recRows.length > 0}
            <ul class="rows dense">
              {#each recRows as r, k (r.account + r.vault + r.note)}
                {@const i = hojeRows.length + k}
                <li class="row" class:cursor={cursor === i} style="--j: {k}">
                  <button type="button" class="row-main line" data-nav={i} data-testid="home-recent" tabindex={cursor === i ? 0 : -1} onclick={() => { setCursor(i); runNav(i); }} onfocus={() => onRowFocus(i)} oncontextmenu={(e) => { e.preventDefault(); openMenu(i, { x: e.clientX, y: e.clientY }); }}>
                    <span class="row-ic"><NoteIcon kind={r.kind} /></span>
                    <span class="row-title">{r.title}</span>
                    {#if !recentsBook}<span class="row-book">{bookName(r.vault)}</span>{/if}
                    <span class="row-when">{relTime(r.at, now.getTime())}</span>
                  </button>
                </li>
              {/each}
            </ul>
          {:else if query && recents.length > 0}
            <p class="calm">Nada em Recentes com “{query}”.</p>
          {:else if recentsBook}
            <p class="calm">Nenhuma nota aberta em {recentsBook.name} neste aparelho.</p>
          {:else}
            <p class="calm">As notas que você abrir aparecem aqui.</p>
          {/if}
        </section>
      </div>

      <section class="sec livros" aria-labelledby="h-livros" data-testid="home-books" style="--i: 4">
        <div class="sec-head">
          <h2 id="h-livros" class:on={curSec === 'livros'}>Livros</h2>
          <span class="sec-actions">
            <button class="ui-link" type="button" onclick={() => (uiState.createBookOpen = true)}>Novo livro</button>
            <button class="ui-link" type="button" onclick={() => uiState.openAddServer()}>Ligar livro de um servidor</button>
          </span>
        </div>
        <div class="shelf">
          <div class="shelf-focus">
            {#if focusBook}
              <BookFocus book={focusBook} recents={recentsOf(focusBook, 5)} hints={focusHints} now={now.getTime()} onrecent={(r) => openNote(r.vault, r.note)} />
            {/if}
          </div>
          <div class="shelf-list">
            {#each bookGroups as g (g.account.key)}
              <h3 class="group">{g.account.display_name || g.account.username}<span class="group-host">@{serverLabel(g.account.server_url)}</span></h3>
              {#if g.books.length === 0}
                <p class="calm small">Entre de novo para ver os livros desta conta. <button class="ui-link" type="button" onclick={() => uiState.openSignIn(g.account.server_url, g.account.username)}>Entrar</button></p>
              {/if}
              <ul class="book-rows">
                {#each g.books as b (b.id)}
                  {@const i = navAt.get('b:' + b.id) ?? -1}
                  <li>
                    <button type="button" class="book-row" class:cursor={cursor === i} data-nav={i} data-testid="home-book" tabindex={cursor === i ? 0 : -1} onclick={() => { setCursor(i); openBook(b); }} onfocus={() => onRowFocus(i)} oncontextmenu={(e) => { e.preventDefault(); openMenu(i, { x: e.clientX, y: e.clientY }); }}>
                      <BookRowContent book={b} n={order.indexOf(b) + 1} active={b.id === books.activeID} now={now.getTime()} />
                    </button>
                  </li>
                {/each}
              </ul>
            {/each}
            {#if query && bookGroups.length === 0}<p class="calm">Nenhum livro com “{query}”.</p>{/if}
          </div>
        </div>
      </section>
    {/if}
  </main>

  {#if editorSettings.value.legend}
    <CommandLegend items={legend} {pending} mode="INÍCIO" />
  {/if}
  <ToastStack />
  {#if hintsOpen}
    <!-- f / F: every clickable thing on Início (rows, actions, links, toasts). -->
    <HintOverlay root={() => viewEl} onclose={() => (hintsOpen = false)} />
  {/if}
</div>

{#if itemMenu && ItemMenu.current}
  <ItemMenu.current x={itemMenu.x} y={itemMenu.y} actions={menuActions} onclose={() => (itemMenu = null)} />
{/if}

{#if paletteMode && CommandPalette.current}
  <CommandPalette.current
    commands={paletteCommands}
    notes={paletteNotes}
    commandMode={paletteMode === 'command'}
    onex={runEx}
    oncommandmode={() => (paletteMode = 'command')}
    onnote={(id) => { const r = allRecents[Number(id)]; if (r) openNote(r.vault, r.note); }}
    onclose={() => (paletteMode = null)}
  />
{/if}

{#if uiState.createBookOpen && VaultCreateModal.current}
  <VaultCreateModal.current onclose={() => (uiState.createBookOpen = false)} onCreated={(id) => books.openByVault(id)} />
{/if}

{#if uiState.helpOpen && HelpOverlay.current}
  <HelpOverlay.current first="Início" onclose={() => (uiState.helpOpen = false)} />
{/if}

<style>
  .home-view {
    height: 100vh;
    height: 100dvh;
    background: var(--surface-0, var(--color-background));
    color: var(--color-text);
    display: flex;
    flex-direction: column;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 44px;
    padding: 0 var(--sp-4);
    flex: none;
  }
  .top-actions { display: flex; gap: var(--sp-1); align-items: center; }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    width: 100%;
    max-width: 1080px;
    margin: 0 auto;
    padding: clamp(var(--sp-4), 5vh, 48px) var(--sp-4) var(--sp-7);
    display: flex;
    flex-direction: column;
    gap: var(--sp-5);
    outline: none;
  }
  /* Entrance: sections rise in turn (gentle; ≤ 160 ms of stagger). */
  .content > :global(*) { animation: home-in var(--spring-gentle-ms) var(--spring-gentle) both; animation-delay: calc(var(--i, 0) * 40ms); }
  .cols > :global(*) { animation: home-in var(--spring-gentle-ms) var(--spring-gentle) both; animation-delay: calc(var(--i, 0) * 40ms); }
  .rows > li { animation: row-in var(--spring-glide-ms) var(--spring-glide) both; animation-delay: calc(min(var(--j, 0), 10) * 18ms); }
  @keyframes home-in { from { opacity: 0; transform: translateY(14px); } }
  @keyframes row-in { from { opacity: 0; transform: translateY(4px); } }

  .head { display: flex; flex-direction: column; gap: 2px; }
  .head .ui-eyebrow { margin: 0 0 var(--sp-1); }
  .greet {
    margin: 0;
    font-size: clamp(1.9rem, 4vw, var(--text-3xl));
    line-height: 1.06;
    letter-spacing: -0.03em;
    font-weight: 720;
    color: var(--md-heading, var(--color-text));
  }
  .date { margin: 0; color: var(--ink-2, var(--color-text-dim)); font-size: var(--text-md); }
  .acct-dots { list-style: none; display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); margin-top: var(--sp-2); padding: 0; font-size: var(--text-xs); color: var(--ink-3, var(--color-text-dim)); }
  .acct-dots li { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
  .acct-name { color: var(--ink-2, var(--color-text)); }
  .acct-host { margin-left: -4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .quick { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .quick kbd { margin-left: 4px; opacity: 0.75; }
  /* The cursor on an action: a lit ring that pops in on the snappy spring. */
  .quick .ui-btn { outline: none; }
  .quick .ui-btn.cursor {
    border-color: var(--color-primary);
    color: var(--accent-ink, var(--color-primary));
    box-shadow: 0 0 0 3px var(--accent-soft, color-mix(in srgb, var(--color-primary) 30%, transparent));
    animation: cursor-pop var(--spring-snappy-ms) var(--spring-snappy);
  }
  @keyframes cursor-pop { from { transform: scale(0.96); box-shadow: 0 0 0 0 transparent; } }

  .banner { display: flex; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); background: var(--tint-primary); border: 1px solid color-mix(in srgb, var(--color-primary) 30%, transparent); border-radius: var(--radius); font-size: var(--text-sm); }

  .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-5); }
  @media (max-width: 860px) { .cols, .shelf { grid-template-columns: minmax(0, 1fr); } .shelf-focus { position: static; } }

  .sec { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
  .sec-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 650; letter-spacing: -0.01em; transition: color var(--dur-fade, 160ms) var(--ease, ease); }
  /* The section holding the cursor reads lit (Apple: the accent title). */
  .sec-head h2.on { color: var(--accent-ink, var(--color-primary)); }
  .sec-actions { display: inline-flex; gap: var(--sp-3); font-size: var(--text-sm); }
  .rows { list-style: none; margin: 0; padding: 0; border: 1px solid var(--hairline); border-radius: var(--radius); overflow: hidden; background: var(--surface-1, transparent); }
  .row { display: flex; align-items: center; gap: var(--sp-2); padding-left: var(--sp-3); position: relative; }
  .row + .row { border-top: 1px solid var(--hairline-soft, var(--hairline)); }
  /* The cursor (keyboard pass 2026-12-03): a lit row with an accent bar
     that grows in on the snappy spring each time the cursor lands, and a
     ring while the row has keyboard focus. Reduce Motion: no animation
     (app.css turns every animation off). */
  .row { transition: background var(--dur-fade, 160ms) var(--ease, ease); }
  .row.cursor { background: color-mix(in oklch, var(--color-primary) 11%, var(--surface-1, transparent)); }
  .row.cursor::before {
    content: ''; position: absolute; left: 0; top: 5px; bottom: 5px; width: 3px; border-radius: 3px; background: var(--color-primary);
    transform-origin: center; animation: cursor-bar var(--spring-snappy-ms) var(--spring-snappy);
  }
  .row.cursor:focus-within { box-shadow: inset 0 0 0 1px var(--accent-soft, color-mix(in srgb, var(--color-primary) 35%, transparent)); }
  @keyframes cursor-bar { from { transform: scaleY(0.25); opacity: 0.2; } }
  .check { flex: none; width: 15px; height: 15px; accent-color: var(--color-primary); margin: 0; }
  .row-main {
    flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; align-items: flex-start;
    padding: 9px var(--sp-3) 9px var(--sp-1); background: none; border: 0; color: inherit; text-align: left; cursor: pointer; font: inherit; outline: none;
  }
  .row-main:focus-visible { box-shadow: none; }
  .row-title { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-md); }
  .row-title :global(.note-icon) { flex: none; color: var(--ink-3, var(--color-text-dim)); }
  .row-meta { display: inline-flex; flex-wrap: wrap; gap: 4px var(--sp-2); font-size: var(--text-xs); color: var(--ink-3, var(--color-text-dim)); }
  .chip { display: inline-flex; align-items: center; gap: 3px; padding: 0 6px; border-radius: 999px; background: var(--tint-primary); color: var(--color-primary); }
  .chip.late { background: color-mix(in srgb, var(--color-warning) 14%, transparent); color: var(--color-warning); }
  .linked { flex: none; margin-right: var(--sp-3); padding: 1px 8px; border: 0; border-radius: 999px; background: var(--accent-wash); color: var(--accent-ink); font: inherit; font-size: var(--text-xs); cursor: pointer; white-space: nowrap; }
  .linked:hover { background: var(--tint-active); }
  .book-tag { color: var(--ink-2, var(--color-text-dim)); }
  .mono { font-family: var(--font-mono); }
  /* Recentes: one dense line per note (title · book · when). */
  .row-main.line { flex-direction: row; align-items: center; gap: var(--sp-3); padding-top: 8px; padding-bottom: 8px; }
  .row-main.line .row-title { flex: 1; min-width: 0; font-family: var(--font-mono); font-size: var(--text-sm); }
  .row-ic { flex: none; display: grid; place-items: center; color: var(--ink-4); }
  .row.cursor .row-ic { color: var(--color-primary); }
  .row-book, .row-when { flex: none; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .row-book { max-width: 16ch; overflow: hidden; text-overflow: ellipsis; }
  .row-when { min-width: 8ch; text-align: right; }
  .filter-chip { display: inline-flex; align-items: center; gap: 6px; padding: 1px 4px 1px 10px; border: 1px solid var(--hairline); border-radius: var(--radius-pill); background: none; color: var(--ink-3); font: inherit; font-size: var(--text-xs); cursor: pointer; }
  .filter-chip:hover { color: var(--color-text); background: var(--tint-hover); }
  .filter-chip.on { color: var(--accent-ink); background: var(--accent-wash); border-color: var(--accent-soft); }
  .filter { display: flex; align-items: center; gap: var(--sp-2); height: 36px; padding: 0 var(--sp-3); border: 1px solid var(--accent-soft); border-radius: var(--radius); background: var(--accent-wash); animation: ui-rise var(--spring-snappy-ms) var(--spring-snappy); }
  .slash { font-family: var(--font-mono); color: var(--accent); font-weight: 700; }
  .filter-input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--color-text); font-family: var(--font-mono); font-size: var(--text-sm); }
  .filter-count { font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--ink-3); }

  .more, .calm { margin: 0; font-size: var(--text-sm); color: var(--ink-3, var(--color-text-dim)); }
  .calm { padding: var(--sp-3); border: 1px dashed var(--hairline); border-radius: var(--radius); }
  .calm.small { padding: 0; border: 0; font-size: var(--text-xs); }
  .skel { display: flex; flex-direction: column; gap: 10px; padding: var(--sp-3); border: 1px solid var(--hairline); border-radius: var(--radius); }
  .skel .skeleton { height: 14px; }

  .group { display: flex; align-items: baseline; gap: 2px; margin: var(--sp-3) 0 var(--sp-1); padding-left: 10px; font-family: var(--font-mono); font-size: var(--text-2xs); font-weight: 500; letter-spacing: var(--tracking-caps); text-transform: uppercase; color: var(--ink-3); }
  .group:first-child { margin-top: 0; }
  .group-host { text-transform: none; letter-spacing: 0; color: var(--ink-4); }

  /* Livros (owner 2026-12-03, the per-book home's look): the focused
     book large on the left, a dense list on the right. */
  .shelf { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.4fr); gap: var(--sp-6); align-items: start; padding-top: var(--sp-2); }
  .shelf-focus { position: sticky; top: 0; padding-top: var(--sp-1); }
  .shelf-list { min-width: 0; }
  .book-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .book-row {
    position: relative;
    width: 100%; display: flex; align-items: center; padding: 4px 12px; border: 0; border-radius: var(--radius); background: none;
    color: inherit; font: inherit; text-align: left; cursor: pointer; outline: none;
    transition: background var(--dur-tap) var(--ease), transform var(--spring-snappy-ms) var(--spring-snappy);
  }
  .book-row:hover { background: var(--tint-hover); }
  .book-row:active { transform: scale(0.99); }
  .book-row.cursor { background: color-mix(in oklch, var(--color-primary) 13%, var(--surface-1, transparent)); }
  .book-row.cursor::before {
    content: ''; position: absolute; left: 0; top: 6px; bottom: 6px; width: 3px; border-radius: 3px; background: var(--color-primary);
    animation: cursor-bar var(--spring-snappy-ms) var(--spring-snappy);
  }
  .book-row.cursor :global(.br-ic) { color: var(--color-primary); }
  .book-row.cursor:focus { box-shadow: inset 0 0 0 1px var(--accent-soft); }

  .empty-books { display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); padding: var(--sp-7) var(--sp-4); text-align: center; color: var(--ink-3, var(--color-text-dim)); }
  .empty-books .lit { font-size: var(--text-xl); color: var(--color-text); text-shadow: 0 0 28px color-mix(in srgb, var(--color-primary) 45%, transparent); }
  .empty-actions { display: inline-flex; gap: var(--sp-2); flex-wrap: wrap; justify-content: center; }

  @media (max-width: 560px) {
    .topbar { padding: 0 var(--sp-3); }
    .content { padding-left: var(--sp-4); padding-right: var(--sp-4); gap: var(--sp-4); }
    .shelf { grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); }
    .shelf-focus { position: static; }
    .row-book { display: none; }
    .quick :global(kbd) { display: none; }
  }
</style>
