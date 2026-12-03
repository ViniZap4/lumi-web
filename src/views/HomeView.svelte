<script lang="ts">
  // Início (HOME.md, owner decision 2026-12-03): the launch view. A calm
  // page over every account on this device:
  //   header      greeting + today's date, one sync dot per account
  //   ações       Nova nota · Agenda · Calendário · Hoje · Paleta · Buscar
  //   Hoje        today + overdue across all books (agenda.read per book,
  //               bounded concurrency, cached; sections fill in)
  //   Recentes    the last notes opened on this device (local only)
  //   Livros      books grouped by account, sync state, open → the book's
  //               own opening rule (SPEC-PARTE2 §2)
  // Keys: j/k move, Tab / Shift-Tab change section, Enter opens, x
  // concludes a Hoje item, gb jumps to Livros, g1–g9 open a book, r
  // refreshes, Space opens the palette (leader keys: d a, d c, d h, n n).
  // Own lazy chunk (App.svelte).
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { books } from '../lib/books.svelte.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import { accounts, type Account } from '../lib/accounts.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { noteCountOf } from '../lib/book-counts.ts';
  import { GChord, isEditableTarget } from '../lib/shortcuts.ts';
  import { readAgenda, toggleItem, type AgendaItem } from '../lib/dates/agenda.svelte.ts';
  import { todayLocal, dayLabel } from '../lib/dates/when.ts';
  import { inlineTitle } from '../lib/dates/inline.ts';
  import DateIcon from '../components/DateIcon.svelte';
  import { mergeRecents, readRecents, recentsStore, type RecentRow } from '../lib/home/recents.ts';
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
  import { lazyComponent } from './vault/lazy.svelte.ts';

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

  // ---- Recentes ----------------------------------------------------------------
  function loadRecents(): RecentRow[] {
    const alive = new Set(books.list.map((b) => books.accountKeyOf(b) + '\u0000' + b.vault_id));
    return mergeRecents(
      accounts.list.map((a) => ({ account: a.key, entries: readRecents(a.key, recentsStore(a.remember)) })),
      undefined,
      (vault, account) => alive.has(account + '\u0000' + vault),
    );
  }
  let recents = $state.raw<RecentRow[]>(loadRecents());
  $effect(() => {
    void books.list.length;
    void accounts.list.length;
    recents = untrack(loadRecents);
  });
  const bookName = (vault: string) => books.bookForVault(vault)?.name ?? '';

  // ---- navigation (j/k across items, Tab between sections) --------------------------
  type Sec = 'hoje' | 'recentes' | 'livros';
  type NavItem = { sec: Sec; key: string };
  const nav = $derived<NavItem[]>([
    ...hoje.map((r) => ({ sec: 'hoje' as Sec, key: 'h:' + r.vault + ':' + (r.item.note_id ?? r.item.note) + ':' + r.item.order })),
    ...recents.map((r) => ({ sec: 'recentes' as Sec, key: 'r:' + r.vault + ':' + r.note })),
    ...order.map((b) => ({ sec: 'livros' as Sec, key: 'b:' + b.id })),
  ]);
  let cursor = $state(0);
  const navIndex = (key: string) => nav.findIndex((n) => n.key === key);
  $effect(() => {
    if (cursor >= nav.length) cursor = Math.max(0, nav.length - 1);
  });

  let root = $state<HTMLElement | null>(null);
  async function followFocus(): Promise<void> {
    await tick();
    const a = document.activeElement as HTMLElement | null;
    if (a && a !== document.body && !a.closest?.('[data-nav]') && root?.contains(a) === false) return;
    if (a && a !== document.body && !a.hasAttribute?.('data-nav')) return;
    const el = root?.querySelector<HTMLElement>(`[data-nav="${cursor}"]`);
    el?.focus({ preventScroll: true });
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }
  $effect(() => {
    void cursor;
    void followFocus();
  });

  function jumpSection(dir: 1 | -1): void {
    if (nav.length === 0) return;
    const secs: Sec[] = ['hoje', 'recentes', 'livros'];
    const cur = nav[cursor]?.sec ?? 'hoje';
    let i = secs.indexOf(cur);
    for (let n = 0; n < secs.length; n++) {
      i = (i + dir + secs.length) % secs.length;
      const at = nav.findIndex((x) => x.sec === secs[i]);
      if (at >= 0) {
        cursor = at;
        return;
      }
    }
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

  function openNote(vault: string, note: string | undefined): void {
    const b = books.bookForVault(vault);
    if (!b) return flash('Esse livro não está mais neste aparelho.', 'warn');
    if (note) uiState.pendingNote = { vault, note };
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
    }
    setTimeout(() => void agg.load(todayBooks, today, { only: r.vault }), 600);
  }

  function runNav(i: number): void {
    const n = nav[i];
    if (!n) return;
    if (n.sec === 'hoje') {
      const r = hoje[i];
      if (r) openNote(r.vault, r.item.note_id);
    } else if (n.sec === 'recentes') {
      const r = recents[i - hoje.length];
      if (r) openNote(r.vault, r.note);
    } else {
      const b = order[i - hoje.length - recents.length];
      if (b) openBook(b);
    }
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
    { id: 'manage', title: 'Gerenciar livros e contas', group: 'livros books contas accounts sair gerenciar', run: () => books.openPicker() },
    { id: 'new-book', title: 'Novo livro…', group: 'livro book criar create', run: () => (uiState.createBookOpen = true) },
    { id: 'add-server', title: 'Adicionar servidor…', group: 'conta account servidor server entrar login', run: () => uiState.openAddServer() },
    { id: 'settings', title: 'Configurações', keys: ',', group: 'settings ajustes preferências', run: () => uiState.openSettings('general') },
    { id: 'theme', title: 'Tema…', group: 'theme tema cores', run: () => uiState.openThemePicker() },
    { id: 'help', title: 'Teclas', keys: '?', group: 'keys teclas ajuda help', run: () => (uiState.helpOpen = true) },
  ]);
  /** Recents as palette notes (id = index into `recents`). */
  const paletteNotes = $derived<NoteSummary[]>(
    recents.map((r, i) => ({ id: String(i), vault_id: r.vault, path: `${bookName(r.vault)}/${r.title}`, title: r.title, created_at: r.at, updated_at: r.at, kind: r.kind === 'canvas' ? 'canvas' : 'markdown' })),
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
  const chord = new GChord();
  function overlayOpen(): boolean {
    return !!(paletteMode || uiState.helpOpen || uiState.accountModal || uiState.createBookOpen || uiState.settings || uiState.themePickerOpen);
  }
  function handleKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || isEditableTarget(e.target) || overlayOpen() || e.metaKey || e.altKey) return;
    if ((e.ctrlKey && e.key === 'k') || (e.metaKey && e.key === 'k')) {
      e.preventDefault();
      paletteMode = 'all';
      return;
    }
    if (e.ctrlKey) return;
    const c = chord.feed(e);
    if (c) {
      e.preventDefault();
      if (c.kind === 'book') {
        const b = order[c.n - 1];
        if (b) openBook(b);
      } else if (c.kind === 'top') cursor = 0;
      else if (c.kind === 'picker') {
        // `gb`: the books level here is the Livros section.
        const at = nav.findIndex((n) => n.sec === 'livros');
        if (at >= 0) cursor = at;
      }
      return;
    }
    const n = nav.length;
    const onButton = (e.target as HTMLElement | null)?.matches?.('button:not([data-nav]), a[href]');
    switch (e.key) {
      case 'j':
      case 'ArrowDown':
        e.preventDefault();
        if (cursor < n - 1) cursor++;
        return;
      case 'k':
      case 'ArrowUp':
        e.preventDefault();
        if (cursor > 0) cursor--;
        return;
      case 'G':
        e.preventDefault();
        cursor = Math.max(0, n - 1);
        return;
      case 'Tab':
        if (onButton) return;
        e.preventDefault();
        jumpSection(e.shiftKey ? -1 : 1);
        return;
      case 'Enter':
      case 'l':
        if (onButton) return;
        e.preventDefault();
        runNav(cursor);
        return;
      case 'x':
        if (nav[cursor]?.sec === 'hoje' && hoje[cursor]) {
          e.preventDefault();
          void toggle(hoje[cursor]);
        }
        return;
      case 'r':
        e.preventDefault();
        recents = loadRecents();
        void agg.load(todayBooks, today, { force: true });
        sync.retryAll();
        return;
      case ' ':
        if (onButton) return;
        e.preventDefault();
        paletteMode = 'all';
        return;
      case ',':
        e.preventDefault();
        uiState.openSettings('general');
        return;
      case '?':
        e.preventDefault();
        uiState.helpOpen = true;
        return;
    }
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
    if (fine) void tick().then(() => root?.querySelector<HTMLElement>('[data-nav="0"]')?.focus({ preventScroll: true }));
    return () => window.removeEventListener('keydown', handleKey);
  });

  const legend: LegendItem[] = [
    { keys: 'j k', label: 'mover' },
    { keys: 'Tab', label: 'seção' },
    { keys: '⏎', label: 'abrir' },
    { keys: 'x', label: 'concluir' },
    { keys: 'gb', label: 'livros' },
    { keys: '␣', label: 'comandos' },
    { keys: '␣dh', label: 'nota de hoje' },
    { keys: 'r', label: 'atualizar' },
    { keys: ',', label: 'ajustes' },
  ];
</script>

<div class="home-view" data-testid="home-view">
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

    <div class="quick" role="toolbar" aria-label="Ações rápidas" style="--i: 1">
      <button class="ui-btn sm" type="button" onclick={() => inBook('new')} disabled={!defaultBook}>Nova nota <kbd>␣nn</kbd></button>
      <button class="ui-btn sm" type="button" onclick={() => inBook('agenda')} disabled={!defaultBook}>Agenda <kbd>␣da</kbd></button>
      <button class="ui-btn sm" type="button" onclick={() => inBook('calendar')} disabled={!defaultBook}>Calendário <kbd>␣dc</kbd></button>
      <button class="ui-btn sm" type="button" onclick={() => inBook('today')} disabled={!defaultBook}>Hoje <kbd>␣dh</kbd></button>
      <button class="ui-btn sm ghost" type="button" onclick={() => (paletteMode = 'all')}>Paleta <kbd>␣␣</kbd></button>
      <button class="ui-btn sm ghost" type="button" onclick={() => (paletteMode = 'all')}>Buscar <kbd>⌘K</kbd></button>
    </div>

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
            <h2 id="h-hoje">Hoje</h2>
            <span class="sec-actions">
              <button class="ui-link" type="button" onclick={() => inBook('today', hoje[cursor]?.vault)} data-testid="home-daily">Nota de hoje</button>
              <button class="ui-link" type="button" onclick={() => inBook('agenda', nav[cursor]?.sec === 'hoje' ? hoje[cursor]?.vault : undefined)}>Ver agenda</button>
            </span>
          </div>
          {#if hoje.length > 0}
            <ul class="rows">
              {#each hoje as r, i (r.vault + ':' + (r.item.note_id ?? r.item.note) + ':' + r.item.order + ':' + r.item.line + ':' + r.item.title)}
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
                  <button type="button" class="row-main" data-nav={i} data-testid="home-today-item" tabindex={cursor === i ? 0 : -1} onclick={() => { cursor = i; runNav(i); }} onfocus={() => (cursor = i)}>
                    <span class="row-title">{@html inlineTitle(it.title || '(sem título)')}</span>
                    <span class="row-meta">
                      <span class="chip" class:late={r.overdue}><DateIcon kind={r.overdue ? 'overdue' : it.time ? 'clock' : 'calendar'} size={11} />{r.overdue ? dayLabel(today, it.date ?? today) : 'hoje'}{it.time ? ` · ${it.time}` : ''}{#if it.remind}<DateIcon kind="bell" size={11} />{/if}{#if it.recurrence}<DateIcon kind="repeat" size={11} />{/if}</span>
                      {#if it.board}<span class="mono">{it.board}{it.lane ? ` › ${it.lane}` : ''}</span>{/if}
                      <span class="book-tag">{r.book}</span>
                    </span>
                  </button>
                </li>
              {/each}
            </ul>
            {#if hojeMore > 0}<p class="more">+{hojeMore} na agenda</p>{/if}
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
          <div class="sec-head"><h2 id="h-rec">Recentes</h2></div>
          {#if recents.length > 0}
            <ul class="rows">
              {#each recents as r, k (r.account + r.vault + r.note)}
                {@const i = hoje.length + k}
                <li class="row" class:cursor={cursor === i} style="--j: {k}">
                  <button type="button" class="row-main" data-nav={i} data-testid="home-recent" tabindex={cursor === i ? 0 : -1} onclick={() => { cursor = i; runNav(i); }} onfocus={() => (cursor = i)}>
                    <span class="row-title with-icon"><NoteIcon kind={r.kind} /> {r.title}</span>
                    <span class="row-meta"><span class="book-tag">{bookName(r.vault)}</span><span>{relTime(r.at, now.getTime())}</span></span>
                  </button>
                </li>
              {/each}
            </ul>
          {:else}
            <p class="calm">As notas que você abrir aparecem aqui.</p>
          {/if}
        </section>
      </div>

      <section class="sec" aria-labelledby="h-livros" data-testid="home-books" style="--i: 4">
        <div class="sec-head">
          <h2 id="h-livros">Livros</h2>
          <span class="sec-actions">
            <button class="ui-link" type="button" onclick={() => (uiState.createBookOpen = true)}>Novo livro</button>
            <button class="ui-link" type="button" onclick={() => uiState.openAddServer()}>Ligar livro de um servidor</button>
          </span>
        </div>
        {#each groups as g (g.account.key)}
          <h3 class="ui-eyebrow group">{g.account.display_name || g.account.username} @ {serverLabel(g.account.server_url)}</h3>
          {#if g.books.length === 0}
            <p class="calm small">Entre de novo para ver os livros desta conta. <button class="ui-link" type="button" onclick={() => uiState.openSignIn(g.account.server_url, g.account.username)}>Entrar</button></p>
          {/if}
          <ul class="cards">
            {#each g.books as b (b.id)}
              {@const i = hoje.length + recents.length + order.indexOf(b)}
              {@const st = sync.statusOf(b)}
              {@const count = noteCountOf(b.vault_id)}
              <li>
                <button type="button" class="card" class:cursor={cursor === i} class:current={b.id === books.activeID} data-nav={i} data-testid="home-book" tabindex={cursor === i ? 0 : -1} onclick={() => { cursor = i; openBook(b); }} onfocus={() => (cursor = i)}>
                  <span class="glyph" aria-hidden="true">{b.name.slice(0, 1).toUpperCase()}</span>
                  <span class="card-main">
                    <span class="card-name">{b.name}</span>
                    <span class="card-meta">
                      <SyncDot state={st.state} pending={st.pending} label vaultID={b.vault_id} />
                    </span>
                    <span class="card-meta dim">
                      <span class="badge">ligado</span>
                      {#if count != null}<span>{count} {count === 1 ? 'nota' : 'notas'}</span>{/if}
                      {#if b.last_opened_at}<span>aberto {relTime(b.last_opened_at, now.getTime())}</span>{/if}
                    </span>
                  </span>
                  {#if order.indexOf(b) < 9}<kbd class="gk">g{order.indexOf(b) + 1}</kbd>{/if}
                </button>
              </li>
            {/each}
          </ul>
        {/each}
      </section>
    {/if}
  </main>

  {#if editorSettings.value.legend}
    <CommandLegend items={legend} mode="INÍCIO" />
  {/if}
  <ToastStack />
</div>

{#if paletteMode && CommandPalette.current}
  <CommandPalette.current
    commands={paletteCommands}
    notes={paletteNotes}
    commandMode={paletteMode === 'command'}
    onex={runEx}
    oncommandmode={() => (paletteMode = 'command')}
    onnote={(id) => { const r = recents[Number(id)]; if (r) openNote(r.vault, r.note); }}
    onclose={() => (paletteMode = null)}
  />
{/if}

{#if uiState.createBookOpen && VaultCreateModal.current}
  <VaultCreateModal.current onclose={() => (uiState.createBookOpen = false)} onCreated={(id) => books.openByVault(id)} />
{/if}

{#if uiState.helpOpen && HelpOverlay.current}
  <HelpOverlay.current onclose={() => (uiState.helpOpen = false)} />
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

  .banner { display: flex; justify-content: space-between; gap: var(--sp-3); padding: var(--sp-2) var(--sp-3); background: var(--tint-primary); border: 1px solid color-mix(in srgb, var(--color-primary) 30%, transparent); border-radius: var(--radius); font-size: var(--text-sm); }

  .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-5); }
  @media (max-width: 860px) { .cols { grid-template-columns: minmax(0, 1fr); } }

  .sec { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .sec-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-3); flex-wrap: wrap; }
  .sec-head h2 { margin: 0; font-size: var(--text-lg); font-weight: 650; letter-spacing: -0.01em; }
  .sec-actions { display: inline-flex; gap: var(--sp-3); font-size: var(--text-sm); }
  .rows { list-style: none; margin: 0; padding: 0; border: 1px solid var(--hairline); border-radius: var(--radius); overflow: hidden; background: var(--surface-1, transparent); }
  .row { display: flex; align-items: center; gap: var(--sp-2); padding-left: var(--sp-3); position: relative; }
  .row + .row { border-top: 1px solid var(--hairline-soft, var(--hairline)); }
  .row.cursor { background: var(--tint-hover); }
  .row.cursor::before, .card.cursor::before { content: ''; position: absolute; left: 0; top: 6px; bottom: 6px; width: 2px; border-radius: 2px; background: var(--color-primary); }
  .check { flex: none; width: 15px; height: 15px; accent-color: var(--color-primary); margin: 0; }
  .row-main {
    flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; align-items: flex-start;
    padding: 9px var(--sp-3) 9px var(--sp-1); background: none; border: 0; color: inherit; text-align: left; cursor: pointer; font: inherit; outline: none;
  }
  .row-main:focus-visible { box-shadow: inset 0 0 0 2px var(--tint-primary); }
  .row-title { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--text-md); }
  .row-title.with-icon { display: inline-flex; align-items: center; gap: 6px; }
  .row-title :global(.note-icon) { flex: none; color: var(--ink-3, var(--color-text-dim)); }
  .row-meta { display: inline-flex; flex-wrap: wrap; gap: 4px var(--sp-2); font-size: var(--text-xs); color: var(--ink-3, var(--color-text-dim)); }
  .chip { display: inline-flex; align-items: center; gap: 3px; padding: 0 6px; border-radius: 999px; background: var(--tint-primary); color: var(--color-primary); }
  .chip.late { background: color-mix(in srgb, var(--color-warning) 14%, transparent); color: var(--color-warning); }
  .book-tag { color: var(--ink-2, var(--color-text-dim)); }
  .mono { font-family: var(--font-mono); }
  .more, .calm { margin: 0; font-size: var(--text-sm); color: var(--ink-3, var(--color-text-dim)); }
  .calm { padding: var(--sp-3); border: 1px dashed var(--hairline); border-radius: var(--radius); }
  .calm.small { padding: 0; border: 0; font-size: var(--text-xs); }
  .skel { display: flex; flex-direction: column; gap: 10px; padding: var(--sp-3); border: 1px solid var(--hairline); border-radius: var(--radius); }
  .skel .skeleton { height: 14px; }

  .group { margin: var(--sp-3) 0 var(--sp-1); font-weight: 400; }
  .cards { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: var(--sp-2); }
  .card {
    position: relative; width: 100%; display: flex; align-items: flex-start; gap: var(--sp-3); text-align: left;
    padding: var(--sp-3); border: 1px solid var(--hairline); border-radius: var(--radius); background: var(--surface-1, transparent);
    color: inherit; font: inherit; cursor: pointer; outline: none;
    transition: transform var(--spring-snappy-ms) var(--spring-snappy), border-color 120ms var(--ease);
  }
  .card:hover, .card.cursor { border-color: color-mix(in srgb, var(--color-primary) 40%, var(--hairline)); }
  .card.cursor { background: var(--tint-hover); }
  .card:active { transform: scale(0.98); }
  .glyph { flex: none; width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; font-size: var(--text-sm); font-weight: 600; color: var(--color-primary); background: var(--tint-primary); }
  .card.current .glyph { background: var(--color-primary); color: var(--color-background); }
  .card-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
  .card-name { font-weight: 600; font-size: var(--text-md); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .card-meta { display: inline-flex; flex-wrap: wrap; gap: 2px var(--sp-2); font-size: var(--text-xs); align-items: center; }
  .card-meta.dim { color: var(--ink-3, var(--color-text-dim)); }
  .badge { padding: 0 6px; border: 1px solid var(--hairline); border-radius: 999px; }
  .gk { flex: none; opacity: 0.6; }

  .empty-books { display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); padding: var(--sp-7) var(--sp-4); text-align: center; color: var(--ink-3, var(--color-text-dim)); }
  .empty-books .lit { font-size: var(--text-xl); color: var(--color-text); text-shadow: 0 0 28px color-mix(in srgb, var(--color-primary) 45%, transparent); }
  .empty-actions { display: inline-flex; gap: var(--sp-2); flex-wrap: wrap; justify-content: center; }

  @media (max-width: 560px) {
    .topbar { padding: 0 var(--sp-3); }
    .content { padding-left: var(--sp-4); padding-right: var(--sp-4); gap: var(--sp-4); }
    .cards { grid-template-columns: minmax(0, 1fr); }
    .quick :global(kbd) { display: none; }
  }
</style>
