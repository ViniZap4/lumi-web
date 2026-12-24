<script lang="ts">
  // Início (HOME3, owner decision 2026-12-06: minimal, like the quiet
  // book backdrop). The launch view, and where an empty book returns to
  // (Esc). Over every account on this device:
  //   title    "Início"
  //   status   overall sync dot + label · N livros · N tarefas hoje
  //            (only when > 0; click or `t` opens the agenda)
  //   list     ONE list: the books, in the device's manual order (J/K
  //            move a book within its account). Recent notes show
  //            only under the `/` filter, indented under the books.
  //   ways out the backdrop's line (WaysOut)
  // Keys: the explorer's motions (lib/shell-keymap 'list' context +
  // lib/list-motion): j/k with counts, gg/G, ⌃d/⌃u, / filter with n/N,
  // h/Esc/q back (clears a filter), l/Enter open, o open a note in a
  // split, t agenda, a new book, u link a book, s accounts and servers
  // (LUMI-144: Início is the only place to switch books), m the row
  // menu, f hint mode, gb back to the open book's row, g1–g9 open a
  // book, [ ] cycle, r refresh, Space the palette. Books group under
  // account (and server group) headers, and show their access level and
  // the read-only seal (LUMI-165, SPEC-PARTE2 §2.2).
  // The count comes from bounded, cached agenda reads (lib/home/today).
  // The cursor is always visible and focused, survives toasts / menus /
  // overlays and returning from a book (lib/home/home-cursor). Own lazy
  // chunk (App.svelte).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { books } from '../lib/books.svelte.ts';
  import { appNav } from '../lib/nav/app-nav.svelte.ts';
  import { appNavCommands } from '../lib/nav/app-nav-commands.ts';
  import { settingsPaletteCommands } from '../lib/settings/palette-hook.svelte.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import { accounts, type Account } from '../lib/accounts.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { SERVER_LOCKED, accountAt } from '../lib/fixed-server.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { isEditableTarget } from '../lib/shortcuts.ts';
  import { HomeKeymap, type HomeAction } from '../lib/home/home-keymap.ts';
  import { cursorAt, cursorIndex, rememberCursor, rememberedCursor, type HomeCursor } from '../lib/home/home-cursor.ts';
  import { homeMenu, type HomeMenuID } from '../lib/home/home-menu.ts';
  import { matches, nextMatch, stepCursor } from '../lib/list-motion.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { readAgenda } from '../lib/dates/agenda.svelte.ts';
  import { todayLocal } from '../lib/dates/when.ts';
  import { lazyComponent as lazyHints } from './vault/lazy.svelte.ts';
  const HintOverlay = lazyHints(() => import('../components/HintOverlay.svelte'));
  import { accountCommands } from '../lib/account-commands.ts';
  import AccountChip from '../components/AccountChip.svelte';
  import { type RecentRow } from '../lib/home/recents.ts';
  import { loadRecentRows } from '../lib/home/recents-live.ts';
  import { TodayAggregator, type TodayBook } from '../lib/home/today.svelte.ts';
  import { accountState, relTime } from '../lib/home/today.ts';
  import { stateLabel } from '../lib/bookstatus.ts';
  import { sortBooks, type Book } from '../lib/books-model.ts';
  import { leaderCommand, typedAhead, type PaletteCommand } from '../lib/palette.ts';
  import type { NoteSummary } from '../lib/types.ts';
  import type { LegendItem } from '../lib/legend.ts';
  import SyncDot from '../components/SyncDot.svelte';
  import NoteIcon from '../components/NoteIcon.svelte';
  import { kinds } from '../lib/kind-index.svelte.ts';
  import { foreignNotes } from '../lib/foreign-notes.svelte.ts';
  import { holdKeyboard } from '../lib/hold-keyboard.ts';
  import ToastStack from '../components/ToastStack.svelte';
  import CommandLegend from '../components/CommandLegend.svelte';
  import QuietBackdrop from '../components/QuietBackdrop.svelte';
  import WaysOut from '../components/WaysOut.svelte';
  import BookRowContent from '../components/books/BookRowContent.svelte';
  import { homeSections } from '../lib/home/home-groups.ts';
  import tb from '../lib/i18n/catalog/books.ts';
  import ta from '../lib/i18n/catalog/accountSwitch.ts';
  import { lazyComponent } from './vault/lazy.svelte.ts';
  import { holdForDialog } from '../lib/dialog-focus.svelte.ts';
  import t from '../lib/i18n/catalog/home.ts';
  import { conversations, type Conversation } from '../lib/home/conversations.svelte.ts';
  import { getNote } from '../lib/api.ts';
  import tc from '../lib/i18n/catalog/common.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  // The row menu (right click / `m`) loads on use.
  const ItemMenu = lazyComponent(() => import('../components/dates/ItemMenu.svelte'));
  import type { ItemAction } from '../components/dates/ItemMenu.svelte';
  import { goesOn } from '../lib/shell-keymap.ts';

  const CommandPalette = lazyComponent(() => import('../components/CommandPalette.svelte'));
  const VaultCreateModal = lazyComponent(() => import('../components/VaultCreateModal.svelte'));
  const HelpOverlay = lazyComponent(() => import('../components/HelpOverlay.svelte'));

  // ---- clock -----------------------------------------------------------------
  let now = $state(new Date());
  const today = $derived(todayLocal(now));
  const clock = setInterval(() => (now = new Date()), 60_000);
  onDestroy(() => clearInterval(clock));

  // ---- books -----------------------------------------------------------------
  /** Selector order: what g1–g9 and [ ] mean everywhere. */
  const order = $derived(books.ordered);
  /** The book the agenda opens in. */
  const defaultBook = $derived<Book | null>(books.active ?? order[0] ?? null);
  /** The one list: the device's manual order (`sort`), never last opened
   *  (SPEC-PARTE2 §2.1, LUMI-292; spec/vectors/home). */
  const manual = $derived(sortBooks(books.list));
  /** An account whose session ended and that has no book to show. */
  const reauth = $derived(accounts.list.filter((a) => a.status === 'needs_login' && !order.some((b) => books.accountKeyOf(b) === a.key)));
  function accountDot(a: Account): 'needs_login' | 'error' | 'offline' | 'syncing' | 'up_to_date' | 'read_only' | 'not_bound' {
    const own = order.filter((b) => books.accountKeyOf(b) === a.key).map((b) => sync.statusOf(b).state);
    if (a.status === 'needs_login') return 'needs_login';
    const feed = sync.feedOf(a.key)?.state;
    return accountState(own, feed === 'open' ? 'up_to_date' : feed === 'backoff' ? 'offline' : 'syncing');
  }
  /** The most urgent state over every account. */
  const overall = $derived(accounts.list.length === 0 ? 'up_to_date' : accountState(accounts.list.map(accountDot), 'up_to_date'));

  // ---- tarefas hoje (the count only; bounded, cached agenda reads) --------------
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
  const taskCount = $derived(agg.rows.length);

  // ---- recents (only ever shown under the `/` filter) ---------------------------
  let allRecents = $state.raw<RecentRow[]>(loadRecentRows());
  $effect(() => {
    void books.list.length;
    void accounts.list.length;
    allRecents = untrack(() => loadRecentRows());
  });
  const bookName = (vault: string) => books.bookForVault(vault)?.name ?? '';
  /** A recent note's kind style when its book's list is at hand (SPEC-CORES-TIPOS §6). */
  function recentKind(r: RecentRow) {
    void kinds.rev;
    const n = foreignNotes.list(r.vault).find((x) => x.id === r.note);
    return n ? kinds.noteStyle(r.vault, n) : null;
  }

  // ---- `/` filter (books and recent notes; n / N walk the matches) --------------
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

  // ---- navigation: one cursor over the list, kept on its item -------------------
  type NavItem =
    | { sec: 'books'; key: string; label: string; book: Book }
    | { sec: 'recentes'; key: string; label: string; row: RecentRow }
    | { sec: 'conversas'; key: string; label: string; conv: Conversation };
  /** Account (and server group) sections, filtered; headers are not rows. */
  const sections = $derived(
    homeSections(manual, (b) => books.groupOf(b.vault_id), { thisDevice: tb.thisDevice, personal: t.groups.personal, org: t.groups.org, server: SERVER_LOCKED ? () => '' : serverLabel }, query),
  );
  /** The current account's section, and that account when it has no book. */
  const current = $derived(accounts.get(books.activeAccountKey() ?? ''));
  const currentSection = $derived(current ? `${current.server_url}|${current.username}` : '');
  const bookless = $derived(books.bookless ? accounts.get(books.bookless) : null);
  const bookRows = $derived(sections.flatMap((x) => x.books));
  const recRows = $derived(query.trim() ? allRecents.filter((r) => matches(`${r.title} ${bookName(r.vault)}`, query)) : []);
  // "Conversas" (SPEC-QUADRO-VIVO §10.3): your open threads, newest first;
  // hidden under the `/` filter, which lists books and recents.
  const convRows = $derived(query.trim() ? [] : conversations.list.filter((c) => order.some((b) => b.vault_id === c.vault)).slice(0, 5));
  let convTitles = $state<Record<string, string>>({});
  $effect(() => {
    for (const c of convRows) {
      const k = c.vault + ':' + c.note;
      if (k in untrack(() => convTitles)) continue;
      const rec = allRecents.find((r) => r.vault === c.vault && r.note === c.note);
      convTitles = { ...untrack(() => convTitles), [k]: rec?.title ?? '' };
      if (!rec) void getNote(c.vault, c.note).then((n) => (convTitles = { ...convTitles, [k]: n.title || c.note }), () => (convTitles = { ...convTitles, [k]: c.note }));
    }
  });
  const convTitle = (c: Conversation): string => convTitles[c.vault + ':' + c.note] || c.note;
  const nav = $derived<NavItem[]>([
    ...bookRows.map((b): NavItem => ({ sec: 'books', key: 'b:' + b.id, label: `${b.name} ${b.account}`, book: b })),
    ...convRows.map((c): NavItem => ({ sec: 'conversas', key: 'c:' + c.vault + ':' + c.note + ':' + c.thread, label: `${convTitle(c)} ${bookName(c.vault)}`, conv: c })),
    ...recRows.map((r): NavItem => ({ sec: 'recentes', key: 'r:' + r.account + ':' + r.vault + ':' + r.note, label: `${r.title} ${bookName(r.vault)}`, row: r })),
  ]);
  const navKeys = $derived(nav.map((n) => n.key));
  const navAt = $derived(new Map(nav.map((n, i) => [n.key, i])));
  /** The cursor follows its item when the list changes around it (a
   *  filter); a vanished item leaves it at the same row; until the user
   *  moves it, it stays on the first row. Remembered for `Space g h`. */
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
  // The cursor moved, or the rows moved under it (a filter): focus
  // follows the cursor row.
  $effect(() => {
    void cursor;
    void navKeys;
    void followFocus();
  });
  // Never lose focus to <body>: a toast, a menu / palette / help / hint
  // mode / modal closing, the filter closing: the cursor row takes it
  // back (on the next frame, once the overlay's own focus restore ran).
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

  /** The row menu (`m`, the menu key, right click) of a row. */
  let itemMenu = $state<{ item: NavItem; x: number; y: number } | null>(null);
  let hintsOpen = $state(false);
  let hintsSplit = $state(false);
  // Leaving Início (a book opened, Esc): remember a moved cursor.
  onDestroy(() => {
    if (cursorState.touched && nav.length > 0) rememberCursor(cursorAt(navKeys, cursor));
  });
  function openMenu(i: number, at?: { x: number; y: number }): void {
    const n = nav[i];
    if (!n) return;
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
    const acts: ItemAction[] = homeMenu(m.sec === 'conversas' ? 'recentes' : m.sec).map((e) => ({ ...e, run: () => runMenu(m, e.id) }));
    // A book's access, read-only at the top (SPEC-PARTE2 §2.2).
    const level = m.sec === 'books' ? books.accessOf(m.book.vault_id) : null;
    if (m.sec === 'books' && level) {
      const role = books.info[m.book.vault_id]?.role;
      const word = tb.access[level];
      acts.unshift({ id: 'access', label: role ? fmt(tb.access.menuRole, { level: word, role }) : fmt(tb.access.menu, { level: word }), disabled: true, run: () => {} });
    }
    return acts;
  });
  function runMenu(m: NavItem, id: HomeMenuID): void {
    const i = navAt.get(m.key) ?? cursor;
    runNav(i, id === 'split');
  }

  /** `o` / ⌘-click on another book's note (SPEC-PARTE2 §3.1): the current
   *  book (the last one open) opens as it would, with that note in a
   *  cross-book pane beside it; the app does not move to the other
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
    if (!b) return flash(t.flash.bookGone, 'warn');
    if (split && note && besideCurrent(vault, note)) return;
    if (note) uiState.pendingNote = split ? { vault, note, split: true } : { vault, note };
    openBook(b);
  }

  /** `t` and the tasks segment: the agenda of the default book. */
  function openAgenda(): void {
    const b = defaultBook;
    if (!b) return flash(t.flash.needBook, 'warn');
    uiState.pendingDates = { vault: b.vault_id, what: 'agenda' };
    openBook(b);
  }
  function inBook(what: 'agenda' | 'calendar' | 'today' | 'new'): void {
    const b = defaultBook;
    if (!b) return flash(t.flash.needBook, 'warn');
    uiState.pendingDates = { vault: b.vault_id, what };
    openBook(b);
  }

  /** Open the row at `i` (`split`: a note beside the book's last one). */
  function runNav(i: number, split = false): void {
    const n = nav[i];
    if (!n) return;
    if (n.sec === 'recentes') openNote(n.row.vault, n.row.note, split);
    else if (n.sec === 'conversas') {
      conversations.markRead(n.conv.vault, n.conv.note);
      openNote(n.conv.vault, n.conv.note, split);
    } else openBook(n.book);
  }

  /** `h` / Esc / q: the filter, one level back. False when there was
   *  nothing to clear. */
  function back(): boolean {
    if (query || filterOpen) {
      closeFilter(true);
      return true;
    }
    return false;
  }

  /** `u` / books.link: the existing link flow (a server book). */
  function linkBook(): void {
    uiState.openAddServer();
  }
  /** `J`/`K` / books.move: the book under the cursor trades places with
   *  its neighbour of the same account (and server group) in the manual
   *  order; off while the filter is active (LUMI-292). */
  function moveBook(dir: 'up' | 'down'): void {
    if (cur?.sec !== 'books') return;
    if (query.trim() || filterOpen) {
      toasts.push(t.books.reorderFiltering);
      return;
    }
    const me = cur.book;
    const g = (b: Book): string => JSON.stringify(books.groupOf(b.vault_id));
    books.moveBook(me.id, dir, (a, b) => g(a) === g(b));
  }
  /** `s` / accounts.open: Configurações → Contas e servidores. */
  function openAccounts(): void {
    uiState.openSettings('accounts');
  }
  /** `gb` on Início: clear the filter, cursor on the open book's row. */
  function atActiveBook(): void {
    if (query || filterOpen) closeFilter(true);
    const id = books.activeID;
    if (!id || !books.list.some((b) => b.id === id)) return setCursor(0);
    // By key: the row is found once the cleared filter re-lists the books.
    cursorState = { key: 'b:' + id, hint: 0, touched: true };
    rememberCursor(cursorState);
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
  let paletteLeader = $state(false);
  /** Keys typed after Space while the palette's chunk still loads. */
  const paletteEarly: string[] = [];
  function closePalette(): void {
    paletteMode = null;
    paletteLeader = false;
    paletteEarly.length = 0;
  }
  $effect(() => {
    if (!paletteMode || CommandPalette.ready) return;
    return holdKeyboard({ load: CommandPalette.preload, keys: paletteEarly, onkey: earlyPaletteKey, giveUp: closePalette });
  });
  /** `;` first is the command line, a whole leader sequence runs its command. */
  function earlyPaletteKey(): void {
    const { chars, edited, lost } = typedAhead(paletteEarly);
    if (paletteMode === 'command' || lost || paletteEarly.at(-1)?.length !== 1) return;
    const typed = chars.join('');
    if (typed === ';') {
      paletteEarly.length = 0;
      paletteMode = 'command';
      return;
    }
    const hit = leaderCommand(paletteCommands, typed, paletteLeader && !edited && typed.length === 1);
    if (!hit) return;
    closePalette();
    hit.run();
  }
  const paletteCommands = $derived<PaletteCommand[]>([
    { id: 'today', title: t.palette.today, keys: '␣dh :hoje', leader: 'dh', group: 'daily diário nota do dia today hoje', run: () => inBook('today') },
    { id: 'agenda', title: t.palette.agenda, keys: '␣da :agenda', leader: 'd' + 'a' /* the copy lint reads a bare `da` as pt */, group: 'datas agenda tarefas prazos atrasadas', run: () => inBook('agenda') },
    { id: 'calendar', title: t.palette.calendar, keys: '␣dc :calendario', leader: 'dc', group: 'datas calendário mês semana', run: () => inBook('calendar') },
    { id: 'new', title: t.palette.new, keys: '␣nn', leader: 'nn', group: 'create nova nota', run: () => inBook('new') },
    { id: 'new-daily', title: t.palette.newDaily, keys: '␣nd', leader: 'nd', group: 'daily diário hoje', run: () => inBook('today') },
    ...order.map((b, i) => ({ id: 'book:' + b.id, title: fmt(t.palette.openBook, { name: b.name }), keys: i < 9 ? `g${i + 1}` : undefined, group: 'livro book abrir open ' + b.account, run: () => openBook(b) })),
    { id: 'manage', title: t.palette.manage, group: 'livros books contas accounts sair gerenciar', run: () => books.openPicker() },
    { id: 'new-book', title: t.palette.newBook, keys: 'a', group: 'livro book criar create', run: () => (uiState.createBookOpen = true) },
    { id: 'link-book', title: t.palette.linkBook, keys: 'u', group: 'livro book ligar link servidor server', run: linkBook },
    ...accountCommands(),
    { id: 'accounts', title: t.palette.accounts, keys: 's', group: 'contas accounts servidores servers', run: openAccounts },
    // `u` already says "Adicionar conta" when the server is fixed.
    ...(SERVER_LOCKED ? [] : [{ id: 'add-server', title: t.palette.addServer, group: 'conta account servidor server entrar login', run: () => uiState.openAddServer() }]),
    { id: 'settings', title: t.palette.settings, keys: ',', group: 'settings ajustes preferências', run: () => uiState.openSettings('landing') },
    { id: 'theme', title: t.palette.theme, group: 'theme tema cores', run: () => uiState.openThemePicker() },
    { id: 'help', title: t.palette.help, keys: '?', group: 'keys teclas atalhos ajuda help', run: () => (uiState.helpOpen = true) },
    // SPEC-NAVEGACAO: history of the app screens, `Space [` / `Space ]` / `Space w N`.
    ...appNavCommands(appNav()),
    ...settingsPaletteCommands(),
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
    const st = /^(?:settings|configura[cç][oõ]es)(?:\s+(.+))?$/.exec(l);
    if (st) return (uiState.openSettingsArg(st[1] ?? ''), true);
    return false;
  }

  // ---- keys ------------------------------------------------------------------------
  const keymap = new HomeKeymap();
  let pending = $state<string | null>(null);
  holdForDialog(() => uiState.createBookOpen, VaultCreateModal, () => (uiState.createBookOpen = false));
  holdForDialog(() => uiState.helpOpen, HelpOverlay, () => (uiState.helpOpen = false));
  function overlayOpen(): boolean {
    return !!(paletteMode || uiState.helpOpen || uiState.accountModal || uiState.accountSwitcher || uiState.createBookOpen || uiState.settings || uiState.themePickerOpen);
  }
  /** Rows that fit the viewport (⌃d / ⌃u move half of it). */
  function pageRows(): number {
    const h = typeof window !== 'undefined' && window.innerHeight ? window.innerHeight : 800;
    return Math.max(4, Math.floor(h / 44));
  }

  /** One key's action on Início. */
  function run(a: HomeAction): void {
    const to = a.kind === 'split' || a.kind === 'agenda' || a.kind === 'newBook' || a.kind === 'linkBook' || a.kind === 'accounts' || a.kind === 'moveBook' ? null : stepCursor(a, cursor, nav.length, pageRows());
    if (to != null) return setCursor(to);
    switch (a.kind) {
      // Opening counts as standing on the row: Space g h comes back to it.
      case 'split': setCursor(cursor); return runNav(cursor, cur?.sec === 'recentes');
      case 'open': setCursor(cursor); return runNav(cursor);
      case 'agenda': return openAgenda();
      case 'newBook': uiState.createBookOpen = true; return;
      case 'menu': return openMenu(cursor);
      case 'hints': hintsSplit = !!a.split; hintsOpen = true; return;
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
        if (i == null) flash(t.flash.noFilter);
        else setCursor(i);
        return;
      }
      case 'book': {
        const b = order[a.n - 1];
        if (b) openBook(b);
        return;
      }
      // `gb`: the cursor back on the open book's row, the filter cleared.
      case 'picker': return atActiveBook();
      case 'home': setCursor(0); return;
      case 'linkBook': return linkBook();
      case 'accounts': return openAccounts();
      case 'moveBook': return moveBook(a.dir);
      case 'refresh': return refresh();
      case 'palette': paletteLeader = true; paletteMode = 'all'; return;
      case 'command': paletteMode = 'command'; return;
      case 'settings': uiState.openSettings('landing'); return;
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
    if (a.kind === 'pending' || (e.repeat && !goesOn(a))) return;
    // A key always brings the cursor row back into focus and view (focus
    // may sit on a hint-clicked link or nowhere).
    const before = cursor;
    run(a);
    if (cursor === before && focusLost() && !overlayOpen()) void tick().then(focusCursor);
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

  const L = $derived(t.legend);
  const legend = $derived<LegendItem[]>([
    { keys: 'j k', label: L.move },
    { keys: '⏎ l', label: L.open },
    ...(cur?.sec === 'recentes' ? [{ keys: 'o', label: L.beside }] : []),
    { keys: 't', label: L.agenda },
    { keys: 'a', label: L.newBook },
    { keys: 'u', label: L.link },
    { keys: 's', label: L.accounts },
    { keys: '␣ u', label: ta.legend },
    ...(query ? [{ keys: 'Esc', label: L.clear }] : books.active ? [{ keys: 'Esc', label: L.backToBook }] : []),
    { keys: '/', label: L.filter },
    { keys: 'm', label: L.menu },
    { keys: 'f', label: L.hints },
    { keys: 'gb', label: L.books },
    { keys: '␣', label: L.commands },
    { keys: 'gg G', label: L.topBottom },
    { keys: 'n N', label: L.matches },
    { keys: 'r', label: L.refresh },
    { keys: ',', label: L.settings },
    { keys: '?', label: L.keys },
  ]);
  const ways = $derived([
    { keys: '-', label: t.ways.explorer, run: () => defaultBook && books.setActive(defaultBook.id) },
    { keys: '␣', label: t.ways.commands, run: () => (paletteMode = 'all') },
    { keys: '/', label: t.ways.search, run: () => void openFilter() },
    { keys: '?', label: t.ways.keys, run: () => (uiState.helpOpen = true) },
  ]);
</script>

<div class="home-view" data-testid="home-view" bind:this={viewEl}>
  <header class="topbar">
    <span class="ui-wordmark"><span class="mark"></span>lumi</span>
    <span class="top-acct"><AccountChip /></span>
    <div class="top-actions">
      <button class="ui-btn ghost sm" type="button" onclick={() => books.openPicker()} data-testid="home-manage">{t.manageBooks}</button>
      <button class="ui-btn ghost sm icon" onclick={() => uiState.openThemePicker()} type="button" title={t.theme} aria-label={t.theme}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/></svg>
      </button>
      <button class="ui-btn ghost sm icon" onclick={() => uiState.openSettings('landing')} type="button" title={t.settingsKey} aria-label={t.settings}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10.5" cy="4.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="5.5" cy="11.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
      </button>
    </div>
  </header>

  <QuietBackdrop bind:host={root} label={t.title}>
    <h1 class="q-name" data-testid="home-title">{t.title}</h1>
    <p class="q-status" aria-label={t.status.aria} data-testid="home-status">
      <SyncDot state={overall} />
      <span data-testid="home-state">{stateLabel(overall).toLowerCase()}</span>
      <span class="q-sep" aria-hidden="true">·</span>
      <span data-testid="home-count">{plural(tc.count.books, order.length)}</span>
      {#if taskCount > 0}
        <span class="q-sep" aria-hidden="true">·</span>
        <button type="button" class="q-tasks" onclick={openAgenda} title={t.status.tasksTitle} data-testid="home-tasks">{plural(t.status.tasks, taskCount)}</button>
      {/if}
    </p>

    {#each books.banners as b (b.id)}
      <div class="banner" role="status">
        <span>{b.text}</span>
        <button class="ui-link" type="button" aria-label={t.dismissBanner} onclick={() => books.dismissBanner(b.id)}>ok</button>
      </div>
    {/each}

    {#if filterOpen || query}
      <div class="filter" data-testid="home-filter">
        <span class="slash" aria-hidden="true">/</span>
        <input
          class="filter-input"
          type="search"
          placeholder={t.filterPlaceholder}
          aria-label={t.filterLabel}
          value={query}
          bind:this={filterInput}
          oninput={(e) => setQuery(e.currentTarget.value)}
          onkeydown={onFilterKey}
        />
        <span class="filter-count">{nav.length}</span>
      </div>
    {/if}

    {#if order.length === 0 && !books.loading}
      <section class="empty-books" data-testid="home-no-books">
        <p>{t.noBooks} · <button class="ui-link" type="button" onclick={() => (uiState.createBookOpen = true)}><kbd>a</kbd> {t.createBookKey}</button></p>
        <button class="ui-link" type="button" onclick={() => uiState.openAddServer()}>{t.signInServer}</button>
      </section>
    {:else}
      <section class="list" data-testid="home-books" aria-label={t.books.list}>
        <ul class="book-rows">
          {#each sections as sec (sec.key)}
            {#if sec.header != null}
              <li class="grp-h" class:sub={sec.level === 2} aria-hidden="true" data-testid="home-group">{sec.header}{#if sec.key === currentSection}<span class="grp-now" data-testid="home-current-account">{ta.current}</span>{/if}</li>
            {/if}
            {#each sec.books as b (b.id)}
              {@const i = navAt.get('b:' + b.id) ?? -1}
              <li>
                <button type="button" class="book-row" class:cursor={cursor === i} data-nav={i} data-testid="home-book" tabindex={cursor === i ? 0 : -1} onclick={() => { setCursor(i); openBook(b); }} onfocus={() => onRowFocus(i)} oncontextmenu={(e) => { e.preventDefault(); openMenu(i, { x: e.clientX, y: e.clientY }); }}>
                  <BookRowContent book={b} n={order.indexOf(b) + 1} active={b.id === books.activeID} now={now.getTime()} />
                </button>
              </li>
            {/each}
          {/each}
          {#each recRows as r (r.account + r.vault + r.note)}
            {@const i = navAt.get('r:' + r.account + ':' + r.vault + ':' + r.note) ?? -1}
            {@const ks = recentKind(r)}
            <li class="rec-li">
              <button type="button" class="book-row rec" class:cursor={cursor === i} data-nav={i} data-testid="home-recent" data-hint-split tabindex={cursor === i ? 0 : -1} onclick={(e) => { setCursor(i); runNav(i, e.ctrlKey || e.metaKey); }} onfocus={() => onRowFocus(i)} oncontextmenu={(e) => { e.preventDefault(); openMenu(i, { x: e.clientX, y: e.clientY }); }}>
                <span class="row-ic"><NoteIcon kind={ks?.icon ?? r.kind} tone={ks?.tone} dash={!!ks?.unregistered} /></span>
                <span class="row-title">{r.title}</span>
                <span class="row-book">{bookName(r.vault)}</span>
                <span class="row-when">{relTime(r.at, now.getTime())}</span>
              </button>
            </li>
          {/each}
        </ul>
        {#if bookless && !query.trim()}
          <p class="calm small" data-testid="home-bookless">{fmt(ta.bookless, { account: accountAt(bookless.username, serverLabel(bookless.server_url), '@') })} <span class="grp-now">{ta.current}</span></p>
        {/if}
        {#if convRows.length}
          <h2 class="conv-h" data-testid="home-conversations">{t.conversations.title}</h2>
          <ul class="book-rows">
            {#each convRows as c (c.vault + c.note + c.thread)}
              {@const i = navAt.get('c:' + c.vault + ':' + c.note + ':' + c.thread) ?? -1}
              <li class="rec-li">
                <button type="button" class="book-row rec" class:cursor={cursor === i} data-nav={i} data-testid="home-conversation" data-hint-split tabindex={cursor === i ? 0 : -1} onclick={(e) => { setCursor(i); runNav(i, e.ctrlKey || e.metaKey); }} onfocus={() => onRowFocus(i)}>
                  <span class="row-ic conv-dot" class:unread={c.unread} aria-hidden="true">●</span>
                  <span class="row-title">{convTitle(c)}</span>
                  <span class="row-book">{c.why === 'mention' ? t.conversations.mention : t.conversations.mine}{c.unread ? ` · ${t.conversations.unread}` : ''} · {bookName(c.vault)}</span>
                  <span class="row-when">{relTime(c.at, now.getTime())}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if query && nav.length === 0}<p class="calm">{fmt(t.books.noMatch, { q: query })}</p>{/if}
        {#each reauth as a (a.key)}
          <p class="calm small">{t.books.signInAgain} <button class="ui-link" type="button" onclick={() => uiState.openSignIn(a.server_url, a.username)}>{t.books.signIn}</button></p>
        {/each}
      </section>
    {/if}

    {#if order.length > 0 || books.loading}
      <nav class="book-actions" aria-label={t.actions.aria} data-testid="home-actions">
        <button type="button" class="ba" onclick={() => (uiState.createBookOpen = true)} data-testid="home-action-new"><kbd>a</kbd> {t.actions.newBook}</button>
        <span class="q-sep" aria-hidden="true">·</span>
        <button type="button" class="ba" onclick={linkBook} data-testid="home-action-link"><kbd>u</kbd> {t.actions.link}</button>
        <span class="q-sep" aria-hidden="true">·</span>
        <button type="button" class="ba" onclick={openAccounts} data-testid="home-action-accounts"><kbd>s</kbd> {t.actions.accounts}</button>
      </nav>
    {/if}

    <WaysOut items={ways} label={t.ways.aria} />
  </QuietBackdrop>

  {#if editorSettings.value.legend}
    <CommandLegend items={legend} {pending} mode={t.mode} />
  {/if}
  <ToastStack />
  {#if hintsOpen}
    <!-- f / F: every clickable thing on Início (rows, links, toasts). -->
    <HintOverlay.current root={() => viewEl} split={hintsSplit} onclose={() => (hintsOpen = false)} />
  {/if}
</div>

{#if itemMenu && ItemMenu.current}
  <ItemMenu.current x={itemMenu.x} y={itemMenu.y} actions={menuActions} onclose={() => (itemMenu = null)} />
{/if}

{#if paletteMode && CommandPalette.current}
  {@const early = typedAhead(paletteEarly)}
  <CommandPalette.current
    commands={paletteCommands}
    notes={paletteNotes}
    commandMode={paletteMode === 'command'}
    onex={runEx}
    oncommandmode={() => (paletteMode = 'command')}
    onnote={(id) => { const r = allRecents[Number(id)]; if (r) openNote(r.vault, r.note); }}
    initialQuery={early.chars.join('')}
    initialKeys={early.press}
    fromLeader={paletteLeader && !early.edited}
    onclose={closePalette}
  />
{/if}

{#if uiState.createBookOpen && VaultCreateModal.current}
  <VaultCreateModal.current onclose={() => (uiState.createBookOpen = false)} onCreated={(id) => books.openByVault(id)} />
{/if}

{#if uiState.helpOpen && HelpOverlay.current}
  <HelpOverlay.current first={t.title} onclose={() => (uiState.helpOpen = false)} />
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
  .top-acct { flex: 1; min-width: 0; display: flex; padding: 0 var(--sp-2); }
  .top-actions { display: flex; gap: var(--sp-1); align-items: center; }
  .book-rows > li { animation: row-in var(--spring-glide-ms) var(--spring-glide) both; }
  @keyframes row-in { from { opacity: 0; transform: translateY(4px); } }

  .q-status { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin: 0; font-family: var(--font-mono); font-size: var(--text-sm); color: var(--ink-3); }
  .q-tasks { padding: 0 4px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--accent-ink, var(--color-accent)); font: inherit; cursor: pointer; }
  .q-tasks:hover { background: var(--tint-hover); }
  .q-tasks:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }

  .banner { display: flex; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); background: var(--tint-primary); border: 1px solid color-mix(in srgb, var(--color-primary) 30%, transparent); border-radius: var(--radius); font-size: var(--text-sm); }
  .filter { display: flex; align-items: center; gap: var(--sp-2); height: 36px; padding: 0 var(--sp-3); border: 1px solid var(--accent-soft); border-radius: var(--radius); background: var(--accent-wash); animation: ui-rise var(--spring-snappy-ms) var(--spring-snappy); }
  .slash { font-family: var(--font-mono); color: var(--accent); font-weight: 700; }
  .filter-input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--color-text); font-family: var(--font-mono); font-size: var(--text-sm); }
  .filter-count { font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--ink-3); }

  .calm { margin: 0; padding: var(--sp-3); font-size: var(--text-sm); color: var(--ink-3, var(--color-text-dim)); }
  .calm.small { padding: 0; font-size: var(--text-xs); }
  .list { min-width: 0; padding-top: var(--sp-2); }
  .book-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .book-row {
    position: relative;
    width: 100%; display: flex; align-items: center; gap: var(--sp-3); padding: 4px 12px; border: 0; border-radius: var(--radius); background: none;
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
  @keyframes cursor-bar { from { transform: scaleY(0.25); opacity: 0.2; } }
  .book-row.cursor :global(.br-ic) { color: var(--color-primary); }
  .book-row.cursor:focus { box-shadow: inset 0 0 0 1px var(--accent-soft); }
  /* Recent notes under a filter: indented, kind icon · title · book. */
  .book-row.rec { padding-left: var(--sp-6); min-height: 30px; }
  .row-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--font-mono); font-size: var(--text-sm); }
  .row-ic { flex: none; display: grid; place-items: center; color: var(--ink-4); }
  .book-row.rec.cursor .row-ic { color: var(--color-primary); }
  .row-book, .row-when { flex: none; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .row-book { max-width: 16ch; overflow: hidden; text-overflow: ellipsis; }
  .row-when { min-width: 8ch; text-align: right; }

  .empty-books { display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--text-sm); color: var(--ink-3); }
  .empty-books p { margin: 0; }

  @media (max-width: 560px) {
    .topbar { padding: 0 var(--sp-3); }
    .row-book { display: none; }
  }
  .book-rows > li.grp-h { list-style: none; margin: var(--sp-3) 0 2px; padding: 0 12px; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); animation: none; }
  .grp-h:first-child { margin-top: 0; }
  .grp-now { margin-left: 8px; color: var(--accent); }
  .grp-h.sub { margin-top: var(--sp-2); padding-left: 24px; color: var(--ink-4); }
  .book-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); }
  .ba { display: inline-flex; align-items: center; gap: 6px; padding: 2px 4px; border: 0; border-radius: var(--radius-sm); background: none; color: inherit; font: inherit; cursor: pointer; transition: color var(--dur-tap) var(--ease), background var(--dur-tap) var(--ease); }
  .ba:hover { color: var(--color-text); background: var(--tint-hover); }
  .ba:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .ba kbd { opacity: 0.7; }
  .conv-h { font: 10.5px var(--font-mono); text-transform: uppercase; letter-spacing: var(--tracking-caps, .08em); color: var(--ink-3); margin: var(--sp-4) 0 var(--sp-1); font-weight: 500; }
  .conv-dot { color: var(--ink-3); font-size: 8px; }
  .conv-dot.unread { color: var(--accent); }
</style>
