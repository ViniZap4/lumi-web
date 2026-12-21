<script lang="ts">
  // An app view in a pane (calendar redesign 2026-12-03): the Calendário
  // or the Agenda opens in the active pane like any note (`Space d c`,
  // `Space d a`, :calendario, :agenda; uppercase / :v… beside it in a
  // split). No modal: splits, zoom and pane keys work as for notes. `q`
  // gives the pane its note back (or the book's home). Lazy chunk.
  //
  // The calendar's filters (tipo, tag, pessoa) are chips under the bar;
  // the view mode (mês / semana / dia) is remembered per device.
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { notes } from '../lib/notes.svelte.ts';
  import { foreignNotes } from '../lib/foreign-notes.svelte.ts';
  import { setPaneNotes } from '../lib/pane-notes.ts';
  import { taskStatuses } from '../lib/task-statuses.svelte.ts';
  import { books } from '../lib/books.svelte.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { loadNote } from '../lib/note-content.ts';
  import { AgendaStore, readAgenda, runItemOp, linkedNoteID, openDaily, quickAdd, rescheduleItem, setTime, toggleItem, type AgendaItem } from '../lib/dates/agenda.svelte.ts';
  import { addDays, monthGrid, todayLocal, weekStart } from '../lib/dates/when.ts';
  import { legendWhileFocused } from '../lib/view-legend.svelte.ts';
  import { calKeys, agendaKeys, calendarFilter, type CalFilter } from '../lib/dates/calendar-keys.ts';
  import type { PaneApp } from '../lib/pane-tree.ts';
  import { useWorkspace } from '../views/vault/context.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { readBooks, tagItems, bookHue, type BookRef, type CalItem } from '../lib/dates/all-books.ts';
  import AgendaView from './dates/AgendaView.svelte';
  import CalendarView from './dates/CalendarView.svelte';
  import type { CalMode } from '../lib/dates/calendar-layout.ts';
  import ItemMenu from './dates/ItemMenu.svelte';
  import td from '../lib/i18n/catalog/dates.ts';
  import { fmt } from '../lib/i18n/core.svelte.ts';
  import { VerbHistory, type UndoFn } from '../lib/verb-history.ts';

  interface Props {
    app: PaneApp;
    vaultID: string;
    leaf: string;
    active: boolean;
    /** A secondary pane: draw the pane header (close, zoom). */
    framed?: boolean;
    onfocus?: () => void;
    zoomed?: boolean;
    onzoom?: () => void;
    onclosepane?: () => void;
    /** A cross-book pane (SPEC-PARTE2 §3.1): the name of its book, shown
     *  as a chip in the header. null = the open book. */
    bookName?: string | null;
  }
  const { app, vaultID, leaf, active, framed = false, onfocus, zoomed = false, onzoom, onclosepane, bookName = null }: Props = $props();
  const ws = useWorkspace();
  const readOnly = $derived(books.isReadOnly(vaultID));

  // The pane's book (a cross-book leaf shows ITS calendar / agenda; the
  // shell keys this component by book, so the vault never changes here).
  const crossBook = untrack(() => vaultID !== notes.vaultID);
  const bookNotes = (): readonly import('../lib/types.ts').NoteSummary[] => foreignNotes.list(vaultID);
  setPaneNotes(bookNotes);
  if (crossBook) void taskStatuses.load(untrack(() => vaultID));

  let root = $state<HTMLElement | null>(null);

  // ---- NotePaneHandle (the shell drives secondary panes through it) ----
  export function focus(): void {
    (root?.querySelector<HTMLElement>('[data-testid=calendar-view], [data-testid=agenda-view]') ?? root)?.focus({ preventScroll: true });
  }
  export function scroll(): void {}
  export async function enterEdit(): Promise<void> {}
  export function exitEdit(): void {}
  export function isEditing(): boolean {
    return false;
  }
  export function element(): HTMLElement | null {
    return root;
  }
  export function notePath(): string {
    return '';
  }

  function flash(text: string, tone: 'info' | 'warn' | 'error' = 'info'): void {
    toasts.push(text, tone);
  }
  function open(id: string, split: boolean): void {
    ws.openIn(id, split ? 'vsplit' : 'current', leaf, crossBook ? { vault: vaultID } : {});
  }
  function switchApp(a: PaneApp): void {
    ws.panes.setLeafApp(leaf, a);
    void tick().then(focus);
  }

  // ---- calendar state ----------------------------------------------------------
  const MODE_KEY = 'lumi.calendar.mode';
  function readMode(): CalMode {
    try {
      const m = localStorage.getItem(MODE_KEY);
      return m === 'week' || m === 'day' ? m : 'month';
    } catch {
      return 'month';
    }
  }
  let mode = $state<CalMode>(readMode());
  $effect(() => {
    const m = mode;
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* storage unavailable */
    }
  });
  let anchor = $state(todayLocal());
  const range = $derived(mode === 'month' ? monthGrid(anchor) : mode === 'week' ? [weekStart(anchor), addDays(weekStart(anchor), 6)] : [anchor, anchor]);
  const from = $derived(range[0]);
  const to = $derived(range[range.length - 1]);
  let filter = $state<CalFilter>({ kinds: new Set(['task', 'card', 'canvas', 'note']), tag: '', person: '' });
  let filtersOpen = $state(false);

  const cal = new AgendaStore(untrack(() => vaultID), () => ({ from, to, done: true, overdue: false }));
  let loadedKey = '';
  $effect(() => {
    if (app !== 'calendar') return;
    const key = from + to;
    if (key === loadedKey) return;
    loadedKey = key;
    void cal.load();
  });
  // Feed changes (a collaborator, another pane): reload, debounced; the
  // items that changed flash gently.
  let t: ReturnType<typeof setTimeout> | null = null;
  let seen = false;
  $effect(() => {
    void bookNotes().map((n) => n.updated_at).join('|');
    if (!untrack(() => seen)) {
      seen = true;
      return;
    }
    if (untrack(() => app) !== 'calendar') return;
    if (t) clearTimeout(t);
    t = setTimeout(() => void cal.load(), 400);
  });
  onDestroy(() => {
    if (t) clearTimeout(t);
    cal.destroy();
  });

  // ---- "todos os livros": every book of this device, like Início's Hoje ----
  const ALL_KEY = 'lumi.calendar.allBooks';
  let allBooks = $state(((): boolean => {
    try {
      return localStorage.getItem(ALL_KEY) === '1';
    } catch {
      return false;
    }
  })());
  $effect(() => {
    const on = allBooks;
    try {
      localStorage.setItem(ALL_KEY, on ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  });
  let others = $state.raw<CalItem[]>([]);
  let othersFailed = $state<string[]>([]);
  const otherBooks = $derived<BookRef[]>(
    books.list
      .filter((b) => b.vault_id !== vaultID)
      .map((b) => ({ vault: b.vault_id, name: b.name, readable: !books.revoked[b.id] && sync.statusOf(b).state !== 'needs_login' && !sync.isOffline(b) })),
  );
  $effect(() => {
    if (app !== 'calendar' || !allBooks) {
      others = [];
      return;
    }
    const args = { from, to, done: true, overdue: false };
    const list = otherBooks;
    const ctl = new AbortController();
    void readBooks(list, args, (v, a, sig) => readAgenda(v, a, sig), ctl.signal).then((r) => {
      if (ctl.signal.aborted) return;
      others = r.items;
      othersFailed = r.failed;
    });
    return () => ctl.abort();
  });
  const thisBook = $derived(books.list.find((b) => b.vault_id === vaultID)?.name ?? td.pane.thisBook);
  // Timed notes: their end time from the frontmatter (`end: …THH:MM` on
  // the same day; agenda.read carries `end` as a date). Read once per note.
  let ends = $state<Record<string, string>>({});
  const endAsked = new Set<string>();
  $effect(() => {
    if (app !== 'calendar') return;
    for (const it of cal.items) {
      if (it.kind !== 'note' || !it.time || !it.date) continue;
      const id = it.note_id ?? bookNotes().find((n) => n.path === it.note)?.id;
      if (!id || endAsked.has(id + it.date)) continue;
      endAsked.add(id + it.date);
      const day = it.date;
      void loadNote(vaultID, id).then((r) => {
        const e = (r.content.frontmatter as Record<string, unknown> | null)?.end;
        const m = typeof e === 'string' ? /^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2})/.exec(e.trim()) : null;
        if (m && m[1] === day) ends = { ...ends, [it.note]: m[2].padStart(5, '0') };
      }, () => {});
    }
  });
  const withEnds = $derived(cal.items.map((it) => (it.kind === 'note' && ends[it.note] ? { ...it, endTime: ends[it.note] } : it)));
  async function resize(it: CalItem, end: string): Promise<void> {
    if (readOnly) return flash(td.err.readOnly, 'warn');
    if (!it.date) return;
    ends = { ...ends, [it.note]: end };
    const r = await runItemOp(vaultOf(it), it, 'date.set', { target: { note: true }, field: 'end', value: `${it.date}T${end}` }, fmt(td.done.endsAt, { time: end }), () => {
      endAsked.clear();
      void cal.load();
    });
    if (!r.ok) flash(r.error, 'warn');
    else history.record(r.undo);
    void cal.load();
  }
  const merged = $derived<CalItem[]>(allBooks ? [...tagItems(withEnds, { vault: vaultID, name: thisBook }), ...others] : withEnds);
  const shown = $derived(calendarFilter(merged, filter));
  const allTags = $derived([...new Set(merged.flatMap((i) => i.tags ?? []))].sort());
  const allPeople = $derived([...new Set(merged.flatMap((i) => i.assignees ?? []))].sort());
  const bookOptions = $derived(allBooks ? [{ vault: vaultID, name: thisBook }, ...otherBooks.map((b) => ({ vault: b.vault, name: b.name }))] : []);
  const filtering = $derived(filter.kinds.size < 4 || !!filter.tag || !!filter.person || !!filter.book);
  /** Items of other books: their book's hue on the 3 px bar. */
  const bookTint = (it: CalItem): string | null => (allBooks && it.vault && it.vault !== vaultID ? `oklch(0.7 0.13 ${bookHue(it.vault)})` : null);
  const vaultOf = (it: CalItem): string => it.vault ?? vaultID;

  // Day view: the daily note's text for its preview.
  let dailyBody = $state<string | null>(null);
  $effect(() => {
    if (app !== 'calendar' || mode !== 'day') return;
    const d = anchor;
    const it = cal.items.find((i) => i.kind === 'daily' && i.date === d);
    const id = it?.note_id ?? (it ? bookNotes().find((n) => n.path === it.note)?.id : null);
    dailyBody = null;
    if (!id) return;
    let live = true;
    void loadNote(vaultID, id).then(
      (r) => { if (live) dailyBody = (r.content.body ?? '').replace(/^#[^\n]*\n+/, ''); },
      () => {},
    );
    return () => { live = false; };
  });

  async function day(date: string, split = false): Promise<void> {
    if (readOnly) return flash(td.err.readOnlyNoNotes, 'warn');
    const r = await openDaily(vaultID, date);
    if ('error' in r) return flash(r.error, 'warn');
    if (r.created) flash(td.done.dailyCreated);
    open(r.id, split);
  }
  // `u` in the calendar: the writes made from it, newest first (a
  // changeset revert, or the live session's undo step). `.` lives in
  // CalendarView (it replays its own verb on the focused item).
  const history = new VerbHistory<never>();
  async function undo(): Promise<void> {
    const err = await history.undo();
    if (err) flash(err, 'warn');
    void cal.load();
  }
  async function move(it: AgendaItem, date: string, time?: string): Promise<void> {
    if (readOnly) return flash(td.err.readOnly, 'warn');
    cal.patch(it, { date, due: it.due ? date : it.due, ...(time ? { time } : {}) });
    const undos: UndoFn[] = [];
    if (date !== it.date) {
      const r = await rescheduleItem(vaultOf(it), it, date, () => void cal.load());
      if (!r.ok) flash(r.error, 'warn');
      else if (r.undo) undos.push(r.undo);
    }
    if (time && time !== it.time && it.kind !== 'note') {
      const r2 = await setTime(vaultOf(it), { ...it, date, due: it.due ? date : it.due }, time);
      if (!r2.ok) flash(r2.error, 'warn');
      else if (r2.undo) undos.push(r2.undo);
    }
    // A move that changed the day and the time is ONE `u` (newest first).
    if (undos.length) history.record(async () => {
      let ok = true;
      for (const u of undos.reverse()) ok = (await u()) && ok;
      return ok;
    });
    void cal.load();
  }
  async function toggle(it: AgendaItem): Promise<void> {
    cal.patch(it, { done: !it.done });
    const r = await toggleItem(vaultOf(it), it, () => void cal.load());
    if (!r.ok) flash(r.error, 'warn');
    else history.record(r.undo);
    void cal.load();
  }
  async function add(date: string, title: string, time?: string): Promise<string | null> {
    const r = await quickAdd(vaultID, date, title, time, () => void cal.load());
    if (!r.ok) return r.error;
    history.record(r.undo);
    void cal.load();
    return null;
  }
  function openItem(it: CalItem, split: boolean): void {
    const v = vaultOf(it);
    if (v !== vaultID && v === notes.vaultID) {
      // The open book's item seen from a cross-book calendar: it opens
      // here (or beside) as an ordinary pane of the open book.
      if (it.note_id) ws.openIn(it.note_id, split ? 'vsplit' : 'current', leaf, { vault: v });
      return;
    }
    if (v !== vaultID) {
      const b = books.bookForVault(v);
      if (!b || !it.note_id) return flash(td.err.bookGone, 'warn');
      // Beside (o, ⌃v, ⌘-click): a cross-book pane next to this one, and
      // this book stays open (SPEC-PARTE2 §3.1). Enter / O: that book opens.
      if (split) return ws.openIn(it.note_id, 'vsplit', leaf, { vault: v });
      uiState.pendingNote = { vault: v, note: it.note_id };
      books.setActive(b.id);
      return;
    }
    const id = it.note_id ?? bookNotes().find((n) => n.path === it.note)?.id;
    if (id) open(id, split);
  }

  let menu = $state<{ item: AgendaItem; x: number; y: number } | null>(null);
  async function promote(it: AgendaItem): Promise<void> {
    if (readOnly) return flash(td.err.readOnly, 'warn');
    const { promoteItemWithToast } = await import('../lib/templates/templates.ts');
    await promoteItemWithToast(vaultID, it, (id) => open(id, false), () => void cal.load());
  }

  let help = $state(false);
  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, select, textarea')) return;
    if (e.key === 'q' || (e.key === 'Escape' && (help || filtersOpen))) {
      e.preventDefault();
      if (help) help = false;
      else if (filtersOpen && e.key === 'Escape') filtersOpen = false;
      else ws.closeApp(leaf);
      return;
    }
    if (e.key === '?') {
      e.preventDefault();
      help = !help;
    } else if (e.key === 'b' && app === 'calendar') {
      e.preventDefault();
      allBooks = !allBooks;
      toasts.push(allBooks ? td.done.allBooks : fmt(td.done.onlyBook, { book: thisBook }));
    }
  }
  const keys = $derived(app === 'calendar' ? calKeys() : agendaKeys());
  const legend = $derived({ mode: app === 'calendar' ? td.pane.legendCalendar : td.pane.legendAgenda, items: keys });

  onMount(() => {
    if (active) void tick().then(focus);
  });
  $effect(() => {
    // Switching app in this pane: focus the new view.
    void app;
    if (untrack(() => active)) void tick().then(focus);
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section
  data-space-leader
  onkeyupcapture={(e) => { if (e.key === ' ' && (e.target as HTMLElement).matches('button, [role="button"]')) e.preventDefault(); }}
  class="app-pane"
  class:framed
  class:active
  bind:this={root}
  data-leaf={framed ? leaf : undefined}
  data-app={app}
  data-testid="app-pane"
  onkeydown={onkey}
  onfocusin={onfocus}
  onpointerdown={onfocus}
  use:legendWhileFocused={legend}
  aria-label={app === 'calendar' ? td.calendar.label : td.agenda.label}
>
  <header class="ap-bar">
    <svg class="ap-ic" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.75 4.75a1.5 1.5 0 0 1 1.5-1.5h7.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7.5a1.5 1.5 0 0 1-1.5-1.5z M5.5 1.75v2.5 M10.5 1.75v2.5 M2.75 6.5h10.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
    <div class="ui-seg" role="tablist" aria-label={td.pane.dates}>
      <button type="button" role="tab" aria-selected={app === 'agenda'} class:active={app === 'agenda'} onclick={() => switchApp('agenda')} title={td.pane.agendaKey}>{td.agenda.label}</button>
      <button type="button" role="tab" aria-selected={app === 'calendar'} class:active={app === 'calendar'} onclick={() => switchApp('calendar')} title={td.pane.calendarKey}>{td.calendar.label}</button>
    </div>
    {#if app === 'calendar'}
      <button type="button" class="ui-btn ghost sm ap-filter" class:on={filtering || filtersOpen} onclick={() => (filtersOpen = !filtersOpen)} aria-expanded={filtersOpen} title={td.pane.filtersKey}>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2.5 3.5h11l-4.25 5v4l-2.5 1v-5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" /></svg>
        {td.pane.filters}{#if filtering}<span class="ap-badge"></span>{/if}
      </button>
    {/if}
    {#if app === 'calendar'}
      <button type="button" class="ui-btn ghost sm ap-all" class:on={allBooks} aria-pressed={allBooks} onclick={() => (allBooks = !allBooks)} title={td.pane.allBooksTitle} data-testid="calendar-all-books">{td.pane.allBooks}</button>
    {/if}
    <span class="ap-spacer"></span>
    {#if cal.loading && app === 'calendar'}<span class="ap-sync" aria-label={td.pane.loading}></span>{/if}
    <button type="button" class="ui-btn ghost sm" onclick={() => void day(todayLocal())} disabled={readOnly} title={td.pane.todayKey}>{td.pane.today}</button>
    {#if bookName}
      <span class="ap-book" data-testid="pane-book-chip" title={fmt(td.pane.bookOther, { book: bookName })}>
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2v-9Zm0 9a2 2 0 0 1 2-2h7.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
        <span class="ap-book-name">{bookName}</span>
        {#if books.otherAccountOf(vaultID)}<span class="ap-book-acct" data-testid="pane-account">· {books.otherAccountOf(vaultID)}</span>{/if}
      </span>
    {/if}
    {#if framed}
      {#if zoomed}<span class="zoom-badge">{td.pane.zoomed}</span>{/if}
      {#if onzoom}<button class="ui-btn ghost sm icon" type="button" onclick={onzoom} aria-pressed={zoomed} aria-label={zoomed ? td.pane.unzoom : td.pane.zoom} title={td.pane.zoomKey}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5 7 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>{/if}
      {#if onclosepane}<button class="ui-btn ghost sm icon" type="button" onclick={onclosepane} aria-label={td.pane.closePane} title={td.pane.closePaneKey}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>{/if}
    {:else}
      <button type="button" class="ui-btn ghost sm icon" onclick={() => ws.closeApp(leaf)} aria-label={td.pane.close} title={td.pane.closeKey}><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button>
    {/if}
  </header>
  {#if app === 'calendar' && filtersOpen}
    <div class="ap-chips" role="group" aria-label={td.pane.calFilters} data-testid="calendar-filters">
      {#each [['task', td.kinds.tasks], ['card', td.kinds.cards], ['canvas', td.kinds.canvas], ['note', td.kinds.notes]] as [k, label] (k)}
        <button type="button" class="chip" class:on={filter.kinds.has(k)} aria-pressed={filter.kinds.has(k)} onclick={() => { const s = new Set(filter.kinds); if (s.has(k)) s.delete(k); else s.add(k); filter = { ...filter, kinds: s }; }}>{label}</button>
      {/each}
      {#if allTags.length}
        <select class="chip-sel" aria-label={td.agenda.tag} value={filter.tag} onchange={(e) => (filter = { ...filter, tag: (e.currentTarget as HTMLSelectElement).value })}>
          <option value="">#tag</option>
          {#each allTags as tg (tg)}<option value={tg}>#{tg}</option>{/each}
        </select>
      {/if}
      {#if allPeople.length}
        <select class="chip-sel" aria-label={td.agenda.person} value={filter.person} onchange={(e) => (filter = { ...filter, person: (e.currentTarget as HTMLSelectElement).value })}>
          <option value="">{td.pane.personPh}</option>
          {#each allPeople as pp (pp)}<option value={pp}>@{pp}</option>{/each}
        </select>
      {/if}
      {#if bookOptions.length}
        <select class="chip-sel" aria-label={td.pane.book} value={filter.book ?? ''} onchange={(e) => (filter = { ...filter, book: (e.currentTarget as HTMLSelectElement).value })} data-testid="calendar-book-filter">
          <option value="">{td.pane.allBooks}</option>
          {#each bookOptions as b (b.vault)}<option value={b.vault}>{b.name}</option>{/each}
        </select>
      {/if}
      {#if othersFailed.length}<span class="ap-fail">{fmt(td.pane.noAnswer, { books: othersFailed.join(', ') })}</span>{/if}
      {#if filtering}<button type="button" class="chip clear" onclick={() => (filter = { kinds: new Set(['task', 'card', 'canvas', 'note']), tag: '', person: '', book: '' })}>{td.pane.clear}</button>{/if}
    </div>
  {/if}
  <div class="ap-body">
    {#if app === 'agenda'}
      <AgendaView {vaultID} {readOnly} onopen={open} onflash={flash} />
    {:else}
      {#if cal.error}<p class="ap-err" role="alert">{cal.error}</p>{/if}
      <CalendarView
        items={shown}
        {bookTint}
        onresize={(it, end) => void resize(it, end)}
        today={cal.today}
        {anchor}
        {mode}
        {readOnly}
        {dailyBody}
        onanchor={(d) => (anchor = d)}
        onmode={(m) => (mode = m)}
        onday={(d, split) => void day(d, split)}
        onmove={(it, d, tm) => void move(it, d, tm)}
        onopen={openItem}
        onmenu={(it, x, y) => (menu = { item: it, x, y })}
        onadd={add}
        ontoggle={(it) => void toggle(it)}
        onundo={() => void undo()}
        onfilter={() => (filtersOpen = !filtersOpen)}
      />
      {#if menu}
        {@const it = menu.item}
        <ItemMenu
          x={menu.x}
          y={menu.y}
          actions={[
            { id: 'open', label: td.menu.open, keys: '⏎', disabled: !it.note_id, run: () => openItem(it, false) },
            { id: 'split', label: td.menu.openBeside, keys: 'o', disabled: !it.note_id, run: () => openItem(it, true) },
            ...(it.linked_note ? [{ id: 'linked', label: td.menu.openNote, disabled: !linkedNoteID(it, bookNotes()), run: () => { const id = linkedNoteID(it, bookNotes()); if (id) open(id, false); } }] : []),
            { id: 'tomorrow', label: td.menu.tomorrow, keys: '>', disabled: readOnly || it.kind === 'daily', run: () => void move(it, addDays(it.date ?? cal.today, 1), it.time) },
            { id: 'done', label: it.done ? td.menu.reopen : td.menu.complete, keys: 'x', disabled: readOnly || !(it.kind === 'task' || it.kind === 'card' || it.kind === 'note'), run: () => void toggle(it) },
            { id: 'promote', label: td.menu.promote, disabled: readOnly || !((it.kind === 'task' || it.kind === 'card') && it.addr), run: () => void promote(it) },
          ]}
          onclose={() => (menu = null)}
        />
      {/if}
    {/if}
    {#if help}
      <div class="ap-help" role="note" data-testid="calendar-help">
        <h4>{fmt(td.pane.keysTitle, { view: app === 'calendar' ? td.calendar.label : td.agenda.label })}</h4>
        <dl>{#each keys as k (k.keys)}<dt><kbd>{k.keys}</kbd></dt><dd>{k.label}</dd>{/each}</dl>
        <p class="ap-help-foot">{td.pane.helpFoot}</p>
      </div>
    {/if}
  </div>
</section>

<style>
  .app-pane { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; background: var(--surface-0); position: relative; outline: none; }
  .app-pane.framed { border-radius: 0; }
  .ap-bar { display: flex; align-items: center; gap: var(--sp-2); min-height: 36px; padding: 3px 8px 3px 12px; box-sizing: border-box; border-bottom: 1px solid var(--hairline); }
  .ap-ic { color: var(--accent); flex: none; }
  .ap-spacer { flex: 1; }
  .ap-filter { display: inline-flex; align-items: center; gap: 5px; position: relative; }
  .ap-filter.on { color: var(--accent-ink, var(--accent)); }
  .ap-all.on { color: var(--accent-ink, var(--accent)); background: var(--accent-wash); }
  .ap-fail { font-size: var(--text-xs); color: var(--color-warning); }
  .ap-badge { width: 6px; height: 6px; border-radius: 50%; background: var(--accent); }
  .ap-sync { width: 10px; height: 10px; border-radius: 50%; border: 1.5px solid var(--hairline); border-top-color: var(--accent); animation: ap-spin 0.8s linear infinite; }
  @keyframes ap-spin { to { transform: rotate(360deg); } }
  .ap-chips { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 6px 12px; border-bottom: 1px solid var(--hairline-soft); animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; }
  .chip { all: unset; cursor: pointer; font-size: var(--text-xs); padding: 2px 10px; border-radius: 999px; border: 1px solid var(--hairline); color: var(--ink-2); transition: background var(--dur-1) var(--ease), color var(--dur-1) var(--ease); }
  .chip.on { background: var(--accent-wash); border-color: var(--accent-line); color: var(--accent-ink, var(--accent)); }
  .chip:focus-visible { box-shadow: var(--focus-ring); }
  .chip.clear { border-style: dashed; }
  .chip-sel { font: inherit; font-size: var(--text-xs); color: var(--ink-2); background: transparent; border: 1px solid var(--hairline); border-radius: 999px; padding: 2px 8px; }
  .ap-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; position: relative; }
  .ap-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-2) var(--sp-4) 0; }
  .ap-book {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 24em;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--color-primary) 40%, transparent);
    background: color-mix(in srgb, var(--color-primary) 10%, transparent);
    color: var(--ink-2);
    font-size: var(--text-xs);
    line-height: 1.5;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .ap-book-acct { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--ink-3); }
  .ap-book-name { overflow: hidden; text-overflow: ellipsis; }
  .zoom-badge { font-size: 10px; color: var(--accent-ink, var(--accent)); text-transform: uppercase; letter-spacing: 0.06em; }
  .ap-help {
    position: absolute; right: var(--sp-3); top: var(--sp-3); z-index: 30;
    width: min(340px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto;
    padding: var(--sp-3) var(--sp-4);
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-3);
    animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both;
  }
  .ap-help h4 { margin: 0 0 var(--sp-2); font-size: var(--text-sm); }
  .ap-help dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0; font-size: var(--text-xs); }
  .ap-help dd { margin: 0; color: var(--ink-2); }
  .ap-help kbd { font-family: var(--font-mono); font-size: 11px; padding: 1px 5px; border-radius: 4px; background: var(--surface-2); border: 1px solid var(--hairline); }
  .ap-help-foot { margin: var(--sp-2) 0 0; color: var(--ink-3); font-size: var(--text-xs); }
</style>
