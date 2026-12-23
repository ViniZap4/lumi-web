<script lang="ts">
  // The one settings screen (SPEC-SETTINGS §7, wave S2): the ten sections of
  // the taxonomy in registry order, one row per registry setting (label and
  // help from the registry), `/` search (§7.1), deep links (§7.8), instant
  // apply through the live stores, `u`/`Ctrl-r` undo and redo, `R` reset per
  // row and per section (inline confirm), the non-default marker, a source
  // badge and the one-line legend. Keys: the `settings` keymap context
  // (SPEC-KEYMAP §4.7, settings-keymap.ts). Rows that are lists or long
  // strings open their rich editor (a detail panel); nothing is mouse-only.
  //
  // The list has three groups (SPEC-SETTINGS §2.1, LUMI-362): this device,
  // the accounts, the books. A book's page is lazy and reads the stores of
  // the active book, so another book opens first (lib/settings/visit). The
  // screen is a view below the top bar, over the shell it leaves mounted,
  // so Esc returns to the same note.
  import { flushSync, onDestroy, tick, untrack } from 'svelte';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { books } from '../lib/books.svelte.ts';
  import type { Book } from '../lib/books-model.ts';
  import { accounts } from '../lib/accounts.svelte.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { SERVER_LOCKED } from '../lib/fixed-server.ts';
  import { bookShell } from '../lib/settings/shell.ts';
  import { bookVisit } from '../lib/settings/visit.svelte.ts';
  import { notes } from '../lib/notes.svelte.ts';
  import { vaults } from '../lib/vaults.svelte.ts';
  import { isHeld } from '../lib/held-key.ts';
  import { keepFocus } from '../components/vault-settings/focus.ts';
  import { holdForDialog } from '../lib/dialog-focus.svelte.ts';
  import { captureFocus, newChord, rovingKey, trapTab } from '../lib/list-keys.ts';
  import { coverView } from '../lib/settings/frame.ts';
  import { openCmdline, openLeader } from '../lib/cmdline.ts';
  import { theme } from '../lib/theme.svelte.ts';
  import type { PackedTheme, ThemeSlot } from '../lib/themes.ts';
  import { locale, fmt, plural } from '../lib/i18n/core.svelte.ts';
  import { scrollBehavior, motionAllowed } from '../lib/motion.ts';
  import t from '../lib/i18n/catalog/settings.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { effectiveSettings } from '../lib/vim-config.ts';
  import { equalValues } from '../lib/settings/core.ts';
  import { findBuiltin, textOf } from '../lib/themes/catalogue.ts';
  import { ownThemes } from '../lib/themes/own.svelte.ts';
  import { writeValue } from '../lib/settings/live.svelte.ts';
  import { SettingsKeymap, pressesWithSpace, type SettingsAction } from '../lib/settings/settings-keymap.ts';
  import { BOOK_TAB, DETAIL_OF, REG, WEB_ROWS, bridgeOf, cycle, kindOf, matchRange, rowsOf, runAction, stepInfo, stepValue, valueLabel, type RowKind } from '../lib/settings/screen-model.ts';
  import { SECTION_LABELS, fold, resolveLink, search, type Lang, type Link, type UIRow } from '../lib/settings/ui.ts';
  import { MAX_PLACES, type Place } from '../lib/settings/places.ts';
  import { SETTINGS_INDEX as INDEX } from './settings/search-index.ts';
  import AppearanceSection from './settings/AppearanceSection.svelte';
  import EditorSection from './settings/EditorSection.svelte';
  import KeysSection from './settings/KeysSection.svelte';
  import StorageSection from './settings/StorageSection.svelte';
  import AccountSection from './settings/AccountSection.svelte';
  import { lazyComponent } from './vault/lazy.svelte.ts';
  import { DeviceStorage } from './settings/storage.svelte.ts';
  // IA e agentes loads on first view (SPEC-AI §11: AI unused, nothing loads).
  const AISection = lazyComponent(() => import('./settings/AISection.svelte'));
  const VimSection = lazyComponent(() => import('./settings/VimSection.svelte'));
  const EntryPage = lazyComponent(() => import('./settings/EntryPage.svelte'));
  // What `/` finds beyond the registry, with its copy: loads with the first search.
  const Places = lazyComponent(() => import('./settings/Places.svelte').then((m) => ({ default: m })));
  const BookPage = lazyComponent(() => import('../components/vault-settings/BookSettingsPage.svelte'));

  const Help = lazyComponent(() => import('../components/HelpOverlay.svelte'));
  let helping = $state(false);
  // Its chunk may be late or not come at all: the keyboard comes back.
  holdForDialog(() => helping, Help, () => (helping = false));

  const lang = $derived<Lang>(locale() === 'en' ? 'en' : 'pt-BR');
  const sectionLabel = (id: string): string => SECTION_LABELS[id]?.[lang] ?? id;
  const sc = $derived(t.screen);

  // ---- what each section shows ------------------------------------------------
  // Rich editors that are not one scalar value, hosted by their section.
  // `asks`: it reads from a server when it shows, so the search only points to it.
  interface Detail { key: string; section: string; rows: string[]; idx: string[]; asks?: boolean }
  const DETAILS: Detail[] = [
    { key: 'themes', section: 'appearance', rows: ['appearance.theme-dark', 'appearance.theme-light'], idx: ['themes'] },
    { key: 'vim', section: 'editor', rows: ['editor.escape-sequences', 'editor.mappings', 'editor.vimrc'], idx: ['escape', 'mappings', 'vimrc'] },
    { key: 'readable', section: 'editor', rows: [], idx: ['readable'] },
    { key: 'keymap', section: 'keyboard', rows: [], idx: ['keymap'] },
    { key: 'storage', section: 'sync', rows: [], idx: ['storage', 'conflicts'] },
    { key: 'accounts', section: 'accounts', rows: ['accounts.add', 'accounts.sign-out'], idx: ['accounts'], asks: true },
    { key: 'ai', section: 'ai', rows: ['ai.accounts', 'ai.token.create'], idx: ['aiTokens', 'aiConsents'], asks: true },
  ];
  const SHOW: Record<string, readonly string[]> = {
    themes: ['themes'],
    vim: ['escape', 'mappings', 'vimrc'],
    readable: ['readable'],
    keymap: ['keymap'],
    storage: ['storage', 'conflicts'],
    accounts: ['accounts'],
    ai: ['aiTokens', 'aiConsents'],
  };
  const showFor = (key: string) => (id: string): boolean => SHOW[key]!.includes(id);

  // Every taxonomy section shows: the ones without a scalar row on the web
  // host a panel (Sync, About) or a note (Privacy).
  const SECTIONS = REG.sections;

  // ---- state --------------------------------------------------------------------
  /** The entry of the list on the page: a section, `acct:<key>` or
   *  `book:<id>`. */
  let entry = $state('general');
  const section = $derived(SECTIONS.includes(entry) ? entry : '');
  let entryPage = $state<ReturnType<typeof import('./settings/EntryPage.svelte').default> | null>(null);
  let bookRequest = $state.raw<{ tab: string | null }>({ tab: null });
  let bookPage = $state<ReturnType<typeof import('../components/vault-settings/BookSettingsPage.svelte').default> | null>(null);
  /** Narrow screens show the list or the page, one at a time. */
  let atList = $state(false);
  /** The search started on the page: clearing it goes back there. */
  let fromPage = false;
  let focus = $state<'sections' | 'options'>('sections');
  let cursor = $state(0);
  let query = $state('');
  let stepper = $state(false);
  let confirm = $state<{ kind: 'row'; id: string } | { kind: 'section'; section: string } | { kind: 'drop'; what: 'edits' | 'token'; go: () => void } | null>(null);
  let dropNo = $state<HTMLElement | null>(null);
  let notice = $state('');
  let flashId = $state('');
  let ver = $state(0); // bumps on every write: store-only rows are not reactive
  let searchEl = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLElement | null>(null);
  let rootEl = $state<HTMLElement | null>(null);
  let navEl = $state<HTMLElement | null>(null);
  const cursorRow = (): HTMLElement | null | undefined => listEl?.querySelector<HTMLElement>('.srow.cursor');
  const km = new SettingsKeymap();
  const storage = new DeviceStorage();
  void storage.load();

  type Group = { items: { id: string; before: unknown; after: unknown }[] };
  let undoStack = $state<Group[]>([]);
  let redoStack = $state<Group[]>([]);

  const ROW = new Map(WEB_ROWS.map((r) => [r.id, r]));
  const q = $derived(fold(query));
  const matchIds = $derived(q ? new Set(search(REG, query, lang, 'web').filter((id) => ROW.has(id))) : null);

  /** The book under the screen: none on Início or in the books overview. */
  const openBook = $derived(books.homeOpen || books.pickerOpen || !vaults.selectedID ? null : books.active);
  const backLabel = $derived(
    bookVisit.origin?.title ?? (openBook ? fmt(sc.backTo, { name: notes.selected?.title || openBook.name }) : books.homeOpen ? sc.backHome : t.view.close),
  );
  /** The book one came from: open under the screen, or left for another
   *  book's settings. */
  const here = $derived.by<Book | null>(() => {
    const o = bookVisit.origin;
    if (!o) return openBook;
    return o.home || o.picker ? null : (books.list.find((b) => b.id === o.bookID) ?? null);
  });
  const nowKey = $derived(here ? books.accountKeyOf(here) : books.activeAccountKey());
  const bookList = $derived([...books.ordered].sort((a, b) => Number(b.id === here?.id) - Number(a.id === here?.id)));
  const DEVICE = SECTIONS.filter((s) => s !== 'accounts' && s !== 'books');
  /** The list on the left, in order. */
  const entries = $derived<string[]>([...DEVICE, 'accounts', ...accounts.list.map((a) => 'acct:' + a.key), 'books', ...bookList.map((b) => 'book:' + b.id)]);
  const shownBook = $derived(entry.startsWith('book:') ? (books.list.find((b) => 'book:' + b.id === entry) ?? null) : null);
  const shownAccount = $derived(accounts.list.find((a) => a.key === (shownBook ? books.accountKeyOf(shownBook) : entry.slice(5))) ?? null);
  /** Its tabs can show: it is the active book and its account is signed in. */
  const onBook = $derived(!!shownBook && openBook?.id === shownBook.id && shownAccount?.status !== 'needs_login');
  const onEntry = $derived(!section && !onBook);
  // An entry that left the list (signed out, book gone): its section.
  $effect(() => {
    if (!entries.includes(entry)) entry = entry.startsWith('acct:') ? 'accounts' : 'books';
  });

  /** Rows in display order: the open section, or the search matches by section. */
  const groups = $derived.by(() => {
    if (!matchIds) return section ? [{ section, rows: rowsOf(section) }] : [];
    const out: { section: string; rows: UIRow[] }[] = [];
    for (const id of search(REG, query, lang, 'web')) {
      const r = ROW.get(id);
      if (!r) continue;
      const g = out.at(-1);
      if (g && g.section === r.section) g.rows.push(r);
      else out.push({ section: r.section, rows: [r] });
    }
    return out;
  });
  function detailVisible(d: Detail): boolean {
    if (!matchIds) return section === d.section;
    if (d.rows.some((id) => matchIds.has(id))) return true;
    const words = q.split(' ');
    return d.idx.some((i) => words.every((w) => fold(INDEX[i]?.[1] ?? '').includes(w)));
  }
  const visibleDetails = $derived(DETAILS.filter(detailVisible));
  const detailKeys = $derived(new Set(visibleDetails.map((d) => d.key)));

  const flat = $derived(groups.flatMap((g) => g.rows));
  /** Then the panels it points to, the accounts, books and book tabs. */
  const found = $derived<Place[]>(
    matchIds ? [...visibleDetails.filter((d) => d.asks).map((d) => ({ entry: d.section, tab: null })), ...(Places.current?.find(query, bookList) ?? [])] : [],
  );
  const places = $derived(found.slice(0, MAX_PLACES));
  const placed = $derived(new Set(found.map((h) => h.entry)));
  const last = $derived(Math.max(0, flat.length + places.length - 1));
  const cur = $derived(flat[Math.min(cursor, last)] ?? null);
  const place = $derived(cur ? null : (places[Math.min(cursor, last) - flat.length] ?? null));
  /** Enter on a result: the account's page, or the book on that tab. */
  function goPlace(h: Place): void {
    const b = books.list.find((x) => 'book:' + x.id === h.entry);
    if (b) showBook(b, h.tab);
    else if (!stops(() => goPlace(h))) {
      pick(h.entry);
      const d = DETAILS.find((x) => x.asks && x.section === h.entry);
      if (d) gotoDetail(d.key);
    }
  }

  // A setting the .vimrc overrides while vim is on shows ".vimrc" (as before S2).
  const vimrcOver = $derived(effectiveSettings(editorSettings.value).overridden as string[]);
  const overriddenByVimrc = (r: UIRow): boolean => {
    const w = r.row.web;
    return !!w && w.startsWith('lumi.v2.editor#') && vimrcOver.includes(w.slice('lumi.v2.editor#'.length));
  };

  // ---- values -------------------------------------------------------------------
  function valueOf(r: UIRow): unknown {
    void ver;
    return bridgeOf(r)?.get();
  }
  /** What a row that opens an editor is set to now, for its button. */
  function pointed(r: UIRow): string {
    const s = editorSettings.value;
    switch (r.id) {
      case 'appearance.theme-dark':
      case 'appearance.theme-light': {
        const id = theme.settings[r.id.endsWith('dark') ? 'darkName' : 'lightName'];
        const x = ownThemes.choices.find((o) => o.id === id) ?? findBuiltin(id);
        return x ? textOf(x.name) : id;
      }
      case 'editor.escape-sequences':
        return s.escapeSequences.slice(0, 3).join(', ') + (s.escapeSequences.length > 3 ? '…' : '');
      case 'editor.mappings':
        return s.mappings.length ? plural(sc.mappings, s.mappings.length) : '';
    }
    return '';
  }
  /** The verb on the button of an action. */
  const verb = (r: UIRow): string => (sc.verbs as Record<string, string>)[r.id] ?? sc.openEditor;
  function isNonDefault(r: UIRow): boolean {
    const b = bridgeOf(r);
    if (!b) return false;
    void ver;
    return b.clear ? b.get() !== undefined : !equalValues(b.get(), r.row.default);
  }
  const countIn = (sec: string): number => rowsOf(sec).filter(isNonDefault).length;
  const counts = $derived(Object.fromEntries(SECTIONS.map((s) => [s, countIn(s)])) as Record<string, number>);

  function say(msg: string): void {
    notice = msg;
  }
  function flash(id: string): void {
    flashId = id;
    setTimeout(() => {
      if (flashId === id) flashId = '';
    }, 700);
  }

  /** Writes `v` through the live store; false when the store refused it. */
  function write(r: UIRow, v: unknown, record = true): boolean {
    const b = bridgeOf(r);
    if (!b) return false;
    const before = b.get();
    const after = writeValue(r.row, b, v);
    ver++;
    if (equalValues(before, after)) {
      if (!equalValues(v, after)) say(fmt(sc.rejected, { label: r.label[lang] }));
      return false;
    }
    if (record) {
      undoStack = [...undoStack, { items: [{ id: r.id, before, after }] }];
      redoStack = [];
    }
    flash(r.id);
    notice = '';
    return true;
  }

  /** The items of a step that still start from what is set. A theme can also
   *  be picked outside this screen: the others would replace that newer pick. */
  const current = (g: Group, from: 'before' | 'after'): Group['items'] =>
    g.items.filter((it) => {
      const b = ROW.has(it.id) ? bridgeOf(ROW.get(it.id)!) : null;
      return !b?.clear || equalValues(b.get(), it[from]);
    });

  function pickTheme(slot: ThemeSlot, x: PackedTheme): void {
    const before = theme.choice(slot);
    theme.choose(slot, x);
    const after = theme.choice(slot);
    ver++;
    if (before === after) return;
    undoStack = [...undoStack, { items: [{ id: `appearance.theme-${slot}`, before, after }] }];
    redoStack = [];
  }

  const labelOf = (items: Group['items']): string => (items.length === 1 ? ROW.get(items[0]!.id)?.label[lang] ?? '' : String(items.length));

  function undo(): void {
    const g = undoStack.at(-1);
    if (!g) return say(sc.nothingToUndo);
    undoStack = undoStack.slice(0, -1);
    const items = current(g, 'after');
    if (!items.length && g.items.length) return undo();
    for (const it of [...items].reverse()) {
      const r = ROW.get(it.id);
      if (r) write(r, it.before, false);
    }
    redoStack = [...redoStack, { items }];
    say(fmt(sc.undone, { label: labelOf(items) }));
  }
  function redo(): void {
    const g = redoStack.at(-1);
    if (!g) return say(sc.nothingToRedo);
    redoStack = redoStack.slice(0, -1);
    const items = current(g, 'before');
    if (!items.length && g.items.length) return redo();
    for (const it of items) {
      const r = ROW.get(it.id);
      if (r) write(r, it.after, false);
    }
    undoStack = [...undoStack, { items }];
    say(fmt(sc.redone, { label: labelOf(items) }));
  }

  function resetRows(rows: UIRow[]): void {
    const items: Group['items'] = [];
    for (const r of rows) {
      const b = bridgeOf(r);
      if (!b || !isNonDefault(r)) continue;
      const before = b.get();
      const after = writeValue(r.row, b, b.clear ? undefined : r.row.default);
      if (!equalValues(before, after)) items.push({ id: r.id, before, after });
    }
    ver++;
    if (items.length) {
      undoStack = [...undoStack, { items }];
      redoStack = [];
      for (const it of items) flash(it.id);
      notice = '';
    } else say(sc.nothingToReset);
  }

  // ---- links ----------------------------------------------------------------------
  const ALIAS: Record<string, string> = { vim: 'editor.vim', keys: 'keyboard', storage: 'sync', account: 'accounts' };
  function linkOf(arg: string): Link {
    const input = arg.startsWith('#') || arg.startsWith(':') ? arg : `:settings ${ALIAS[arg] ?? arg}`;
    return resolveLink(REG, input, 'web');
  }
  function applyLink(arg: string): void {
    const landing = arg === 'landing';
    const m = landing ? [] : /^book(?::([a-z]+))?(?:@(.+))?$/.exec(arg);
    if (m) {
      const b = (m[2] && books.bookForVault(m[2])) || here;
      if (b) return showBook(b, m[1] ?? null);
    }
    if (stops(() => applyLink(arg))) return;
    if (landing) arg = 'general';
    const l = linkOf(arg);
    if (l.target === 'invalid') {
      uiState.closeSettings();
      return;
    }
    query = '';
    stepper = false;
    confirm = null;
    notice = l.notice ? sc.unknown : '';
    entry = l.section ?? 'general';
    atList = landing || !l.section;
    const i = l.id ? rowsOf(entry).findIndex((r) => r.id === l.id) : -1;
    if (i >= 0) {
      cursor = i;
      focus = 'options';
      flash(l.id!);
    } else {
      cursor = 0;
      focus = 'sections';
    }
    void tick().then(() => (i >= 0 ? cursorRow() : listEl)?.scrollIntoView?.({ block: 'nearest' }));
    focusHere();
  }

  /** A book's page, on `tab` or the tab used there last. A book that is
   *  not the open one opens first; one that needs a sign-in asks for it. */
  function showBook(b: Book, tab: string | null): void {
    if (stops(() => showBook(b, tab), b.id === shownBook?.id ? tab : undefined)) return;
    if (accounts.get(books.accountKeyOf(b))?.status !== 'needs_login') bookVisit.go(b.id, backLabel);
    query = '';
    stepper = false;
    confirm = null;
    notice = '';
    bookRequest = { tab };
    entry = 'book:' + b.id;
    atList = false;
    focus = 'options';
    focusHere();
  }

  /** The keyboard goes where the cursor is: the entry of the list, the
   *  book's page or the rows. */
  function focusHere(): void {
    void tick().then(() => {
      const el = focus === 'sections' && !matchIds ? navEl?.querySelector<HTMLElement>('.sec.active') : !section && !matchIds ? null : listEl;
      if (el) el.focus({ preventScroll: el === listEl });
      else if (bookPage && onBook && !matchIds) bookPage.focusTab();
      else if (entryPage && onEntry && !matchIds) entryPage.focusFirst();
      else rootEl?.focus({ preventScroll: true });
    });
  }
  $effect(() => {
    const arg = uiState.settings;
    if (arg) untrack(() => applyLink(arg));
  });

  // ---- actions --------------------------------------------------------------------
  /** Asks before `go` takes away edits not saved, or something shown only
   *  once, in the book's page. `to`: it only changes tab there. True when
   *  it asked. */
  function asks(go: () => void, to?: string | null): boolean {
    const what = onBook ? bookPage?.held(to) : null;
    if (!what) return false;
    const back = document.activeElement as HTMLElement | null;
    confirm = { kind: 'drop', what, go };
    void tick().then(() => dropNo?.focus());
    dropFrom = back;
    return true;
  }
  let dropFrom: HTMLElement | null = null;
  function dropAnswer(yes: boolean): void {
    if (confirm?.kind !== 'drop') return;
    const { go } = confirm;
    confirm = null;
    if (yes) {
      dropping = true;
      go();
      dropping = false;
    } else if (dropFrom?.isConnected && rootEl?.contains(dropFrom) && !dropFrom.matches('[role="tab"][aria-selected="false"]')) dropFrom.focus();
    else focusHere();
  }
  /** The answer was yes: the action goes on without asking again. */
  let dropping = false;
  const stops = (go: () => void, to?: string | null): boolean => !dropping && asks(go, to);
  const leaveTab = (go: () => void): boolean => stops(go, '');

  /** False when it stopped to ask. */
  function close(): boolean {
    if (stops(() => void close())) return false;
    bookVisit.back();
    uiState.closeSettings();
    return true;
  }
  /** The view underneath takes over: no way back to keep. */
  function leave(): boolean {
    if (stops(() => void leave())) return false;
    bookVisit.stay();
    uiState.closeSettings();
    return true;
  }
  function switchTo(key: string): void {
    if (!leave()) return;
    void import('../lib/account-switch.ts').then((m) => m.goToAccount(key));
  }

  /** `at`: the control in it that takes the focus, else its first. */
  function gotoDetail(key: string, at?: string): void {
    const d = DETAILS.find((x) => x.key === key);
    if (matchIds && d?.asks) {
      if (stops(() => gotoDetail(key, at))) return;
      pick(d.section);
    }
    void tick().then(() => {
      const el = listEl?.querySelector<HTMLElement>(`[data-detail="${key}"]`);
      if (!el) return;
      el.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
      (el.querySelector<HTMLElement>(at || ':not(*)') ?? el.querySelector<HTMLElement>('button, input, textarea, [contenteditable="true"], .cm-content'))?.focus();
    });
  }

  /** "Tema escuro" goes to the theme in use, not to the top of the list. */
  const THEME_AT: Record<string, string> = { 'appearance.theme-dark': '[data-slot="dark"] .swatch[tabindex="0"]', 'appearance.theme-light': '[data-slot="light"] .swatch[tabindex="0"]' };

  function change(r: UIRow | null): void {
    if (!r) return;
    const kind: RowKind = kindOf(r);
    const b = bridgeOf(r);
    if (kind === 'bool' && b) write(r, !b.get());
    else if (kind === 'enum' && b) write(r, cycle(r, b.get()));
    else if (kind === 'number') stepper = !stepper;
    else if (kind === 'action') runAction(r.id, () => !stops(() => change(r)) && close(), () => gotoDetail(DETAIL_OF[r.id] ?? ''));
    else if (BOOK_TAB[r.id]) openBookSettings(BOOK_TAB[r.id]!);
    else if (DETAIL_OF[r.id]) {
      focus = 'options';
      gotoDetail(DETAIL_OF[r.id]!, THEME_AT[r.id]);
    }
  }
  function openBookSettings(tab: string): void {
    if (!here) return say(sc.noBookOpen);
    showBook(here, tab);
  }

  function setEnum(r: UIRow, v: unknown): void {
    write(r, v);
    pointerDone();
  }
  function stepBy(r: UIRow, n: number): void {
    const b = bridgeOf(r);
    if (!b) return;
    // The live store may take only some values (tab size: 2, 4, 8): keep
    // going in the same direction until it accepts one.
    const from = b.get();
    for (let k = 1; k <= 8; k++) {
      const next = stepValue(r, from, n * k);
      if (next === null || next === from) return;
      if (write(r, next)) return;
    }
  }
  /** After a mouse gesture the keyboard goes back to the list. */
  function pointerDone(): void {
    focusHere();
  }

  function move(n: number): void {
    if (focus === 'sections') {
      if (matchIds) return;
      show(entries[Math.max(0, Math.min(entries.length - 1, entries.indexOf(entry) + n))]!);
      return;
    }
    if (inBook()) return bookPage?.move(n);
    if (inEntry()) return entryPage?.move(n);
    cursor = Math.max(0, Math.min(last, cursor + n));
    stepper = false;
    offControl();
  }
  /** The cursor left the control that had the focus: Enter is the cursor's again. */
  function offControl(): void {
    if (document.activeElement !== listEl) listEl?.focus({ preventScroll: true });
  }
  function jump(end: 'top' | 'bottom'): void {
    if (focus === 'sections') {
      if (!matchIds) show(end === 'top' ? entries[0]! : entries.at(-1)!);
    } else if (inBook()) return bookPage?.move(end === 'top' ? -Infinity : Infinity);
    else if (inEntry()) return entryPage?.move(end === 'top' ? -Infinity : Infinity);
    else {
      cursor = end === 'top' ? 0 : last;
      offControl();
    }
    stepper = false;
  }

  /** The keyboard is in the book's page (its rows, its tabs). */
  const inBook = (): boolean => onBook && !matchIds && focus === 'options';
  /** … or in an account's page, or that of a book not open yet. */
  const inEntry = (): boolean => onEntry && !matchIds && focus === 'options';
  // The page changed under the keyboard (signed in, session over).
  let wasReady = false;
  $effect(() => {
    if (onBook !== wasReady && wants()) focusHere();
    wasReady = onBook;
  });

  /** A page that loads late takes the keyboard, unless one is searching. */
  const wants = (): boolean => focus === 'options' && !matchIds && document.activeElement !== searchEl;

  /** An entry of the list becomes the page on the right; the list keeps the keyboard. */
  function show(id: string): void {
    if (id !== entry && stops(() => show(id))) return;
    entry = id;
    bookRequest = { tab: null };
    cursor = 0;
    stepper = false;
    focusHere();
  }
  /** A click on an account or a book: its page, with the keyboard in it. */
  function pick(id: string): void {
    const b = id.startsWith('book:') ? books.list.find((x) => 'book:' + x.id === id) : null;
    if (b) return showBook(b, null);
    if (stops(() => pick(id))) return;
    query = '';
    focus = 'options';
    atList = false;
    show(id);
  }
  function inThePage(e: Event): void {
    if ((onBook || onEntry) && !(e.target as HTMLElement).closest('.to-list')) focus = 'options';
  }
  function openSection(sec: string): void {
    if (sec !== entry && stops(() => openSection(sec))) return;
    query = '';
    focus = 'sections';
    atList = false;
    show(sec);
  }
  function toList(): void {
    focus = 'sections';
    atList = true;
    focusHere();
  }

  function run(a: SettingsAction): void {
    switch (a.kind) {
      case 'pending': return;
      case 'move': return move(a.n);
      case 'top': return jump('top');
      case 'bottom': return jump('bottom');
      case 'half': return move(a.dir * 5);
      case 'sections':
        if (stepper) return;
        query = '';
        toList();
        return;
      case 'tab': return bookPage?.goTab(a.n);
      case 'tabStep': return bookPage?.stepTab(a.dir);
      case 'change':
        if (stepper) {
          stepper = false;
          return;
        }
        if (focus === 'sections') {
          if (matchIds) query = '';
          if (shownBook) return showBook(shownBook, null);
          focus = 'options';
          atList = false;
          cursor = 0;
          focusHere();
          return;
        }
        if (inBook()) return bookPage?.enter();
        if (inEntry()) return entryPage?.enter();
        return place ? goPlace(place) : change(cur);
      case 'step':
        if (stepper && cur) stepBy(cur, a.n);
        return;
      case 'filter':
        toSearch();
        return;
      case 'next': return move(1);
      case 'prev': return move(-1);
      case 'undo': return undo();
      case 'redo': return redo();
      case 'reset':
        if (focus === 'sections') {
          const rows = rowsOf(section).filter(isNonDefault);
          if (!rows.length) return say(sc.nothingToReset);
          askReset({ kind: 'section', section });
        } else if (cur && bridgeOf(cur)) {
          if (!isNonDefault(cur)) return say(sc.nothingToReset);
          askReset({ kind: 'row', id: cur.id });
        }
        return;
      case 'scope':
        say(sc.scopeDevice);
        return;
      case 'back':
        if (stepper) stepper = false;
        else if (confirm) dropConfirm();
        else if (inBook() && bookPage?.dismiss()) return;
        else if (query) clearSearch();
        else close();
        return;
      case 'palette':
        if (stops(() => run(a))) return;
        close();
        void tick().then(() => openLeader(''));
        return;
      case 'cmdline':
        if (stops(() => run(a))) return;
        close();
        void tick().then(() => openCmdline());
        return;
      case 'help':
        helping = true; // over the screen: what is half filled stays
        void Help.preload().catch(() => (helping = false));
        return;
    }
  }

  /** The box is in the list, which a narrow screen may be hiding. */
  function toSearch(): void {
    if (document.activeElement !== searchEl) fromPage = !atList;
    flushSync(() => (atList = true));
    searchEl?.focus();
    searchEl?.select();
  }
  function clearSearch(): void {
    if (fromPage) atList = fromPage = false;
    query = '';
    cursor = 0;
    focusHere();
  }

  /** What had the focus when the reset question came: Enter there is "yes". */
  let askedAt: Element | null = null;
  function askReset(c: NonNullable<typeof confirm>): void {
    askedAt = document.activeElement;
    confirm = c;
  }
  /** The question goes away; its focused button does not take the focus along. */
  function dropConfirm(): void {
    const inside = !!document.activeElement?.closest('.confirm');
    confirm = null;
    if (inside) focusHere();
  }
  function doConfirm(): void {
    const c = confirm;
    dropConfirm();
    if (!c || c.kind === 'drop') return;
    if (c.kind === 'row') {
      const r = ROW.get(c.id);
      if (r) resetRows([r]);
    } else resetRows(rowsOf(c.section));
  }

  /** Text fields own their keys; switches, buttons and ranges do not. */
  function isTextTarget(el: HTMLElement | null): boolean {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
    if (el.tagName === 'INPUT') return !['checkbox', 'radio', 'range', 'button'].includes((el as HTMLInputElement).type);
    return !!el.closest?.('[contenteditable]:not([contenteditable="false"])');
  }

  /** Keys pressed inside a book's tab reach the tab first: the window
   *  listener lets them through, and this takes what the tab left. */
  function afterTab(e: KeyboardEvent): void {
    if (letThrough !== e) return;
    letThrough = null;
    if (e.defaultPrevented) e.stopPropagation();
    else onKey(e, true);
  }
  let letThrough: KeyboardEvent | null = null;
  const themeChord = newChord();

  function onKey(e: KeyboardEvent, offered = false): void {
    // Held down, Enter and Space do what the first press did, once.
    if (isHeld(e)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // A dialog, the help or the hints over the screen have the keyboard.
    if (helping && !Help.current && e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      helping = false;
      return;
    }
    if (helping || uiState.accountModal || uiState.accountSwitcher || uiState.themePickerOpen || document.querySelector('[data-testid="hint-overlay"]')) return;
    const tgt = e.target as HTMLElement | null;
    if (e.key === 'Escape' && tgt?.closest?.('.vimrc-host')) return; // Esc belongs to vim there
    if (tgt === searchEl) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        clearSearch();
      } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        searchEl?.blur();
        focus = 'options';
        atList = false;
        cursor = 0;
        pointerDone();
      } else e.stopPropagation();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'f') {
      e.preventDefault();
      e.stopPropagation();
      toSearch();
      return;
    }
    const inPage = !confirm && inBook() && (tgt === document.body || tgt === rootEl || !!tgt?.closest?.('[data-book-page]'));
    if (inPage && !offered && tgt?.closest?.('[role="tabpanel"]')) {
      letThrough = e;
      return;
    }
    if (inPage && bookPage?.confirmKey(e)) return e.stopPropagation();
    if (inPage && bookPage?.tabKey(e)) return e.stopPropagation();
    if (tgt?.closest?.('.detail') || isTextTarget(tgt)) {
      // A rich editor is focused: its keys are its own; Esc hands the keyboard back.
      const ownList = tgt?.closest<HTMLElement>('.own-list');
      if (ownList && rovingKey(e, ownList, '.own-act, summary', null, { chord: themeChord, halfPage: 8 })) return e.stopPropagation();
      const themes = tgt?.closest<HTMLElement>('.themes');
      if (themes && rovingKey(e, themes, '.swatch', null, { chord: themeChord, halfPage: 8 })) return e.stopPropagation();
      if (themes && isTextTarget(tgt) && (e.key === 'ArrowDown' || e.key === 'Enter')) {
        e.preventDefault();
        e.stopPropagation();
        themes.querySelector<HTMLElement>('.swatch')?.focus();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (inPage) {
          if (!bookPage?.dismiss()) bookPage?.leaveField();
          return;
        }
        tgt?.blur?.();
        pointerDone();
      } else e.stopPropagation();
      return;
    }
    e.stopPropagation();
    if (inPage) {
      // Enter and Space press the focused control; the arrows walk the tabs.
      if ((e.key === 'Enter' && tgt?.matches?.('button:not([role="tab"]), a[href], summary, input')) || (e.key === ' ' && !km.pending && (pressesWithSpace(tgt) || tgt?.matches?.('input')))) return;
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && tgt?.matches?.('[role="tab"]')) {
        e.preventDefault();
        bookPage?.stepTab(e.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (e.key === 'Tab') return km.clear();
    }
    if (confirm?.kind === 'drop') {
      // The focused button is pressed as any button; `y` / `n` answer too.
      if ((e.key === 'Enter' || e.key === ' ') && tgt?.closest?.('.drop')) return;
      if (e.key === 'Tab') return void trapTab(e, dropNo?.parentElement ?? null);
      e.preventDefault();
      if (e.key === 'y') dropAnswer(true);
      else if (e.key === 'n' || e.key === 'Escape') dropAnswer(false);
      return;
    }
    if (confirm) {
      if ((e.key === 'Enter' || e.key === ' ') && tgt?.closest?.('.confirm')) return;
      if (e.key === 'Tab') return void trapTab(e, listEl?.querySelector<HTMLElement>('.confirm') ?? null);
      e.preventDefault();
      // Enter on some other control is not an answer to this question.
      if (e.key === 'y' || (e.key === 'Enter' && (tgt === askedAt || tgt === document.body))) doConfirm();
      else if (e.key === 'n' || e.key === 'Escape') dropConfirm();
      return;
    }
    // This device is the only scope there is: Tab moves the focus, as anywhere.
    if (e.key === 'Tab') return km.clear();
    // A control reached with Tab is pressed by Enter and Space, not the cursor's row.
    if ((e.key === 'Enter' || e.key === ' ') && !(stepper && tgt?.closest?.('.srow.cursor')) && !km.pending && tgt?.matches?.('button:not(.sec.active):not([role="tab"]), a[href], summary, input')) return;
    const a = km.feed(e, { stepper, book: inPage });
    if (a === null) {
      // Unbound keys never fall through to the book under the screen.
      if (e.key.length === 1 || e.key === 'Tab') e.preventDefault();
      return;
    }
    e.preventDefault();
    run(a);
  }

  $effect(() => {
    const restoreFocus = captureFocus();
    const uncover = rootEl ? coverView(rootEl, leave) : () => {};
    bookShell.asks = stops;
    const keys = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', keys, true);
    const letGo = rootEl ? keepFocus(rootEl, '.detail') : () => {};
    focusHere();
    return () => {
      window.removeEventListener('keydown', keys, true);
      letGo();
      bookShell.asks = null;
      uncover();
      restoreFocus();
      bookVisit.stay(); // unless it went back
    };
  });
  onDestroy(() => km.clear());

  // The cursor row stays in view.
  $effect(() => {
    void cursor;
    void focus;
    void flat;
    void places;
    void tick().then(() => cursorRow()?.scrollIntoView?.({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' }));
  });

  const legend = $derived(confirm ? sc.legend.confirm : stepper ? sc.legend.stepper : place ? sc.legend.place : focus === 'sections' ? (section && rowsOf(section).length ? sc.legend.sections : sc.legend.entries) : onBook && !matchIds ? sc.legend.book : onEntry && !matchIds ? sc.legend.entry : sc.legend.options);

  function parts(text: string): [string, string, string] {
    // The whole query, else the first of its words that is in the text.
    let m: [number, number] | null = null;
    for (const w of q ? [q, ...q.split(' ')] : []) if ((m = matchRange(text, w))) break;
    return m ? [text.slice(0, m[0]), text.slice(m[0], m[1]), text.slice(m[1])] : [text, '', ''];
  }
  const confirmCount = (s: string): number => rowsOf(s).filter(isNonDefault).length;
  // Sobre: the version the active account's server says it is.
  let about = $state.raw({ at: '', version: '' });
  $effect(() => {
    const a = accounts.list.find((x) => x.key === nowKey);
    if (section !== 'about' || !a) return;
    const at = SERVER_LOCKED ? '' : serverLabel(a.server_url);
    about = { at, version: '' };
    accounts.anonymous(a.server_url).info().then(
      (i) => { if (about.at === at) about = { at, version: i?.version ?? '' }; },
      () => {},
    );
  });
</script>

{#snippet sectionEntry(sec: string)}
  <button
    type="button"
    class="sec"
    class:active={!matchIds && entry === sec}
    class:focus={focus === 'sections' && !matchIds && entry === sec}
    class:dim={matchIds != null && !groups.some((g) => g.section === sec) && !DETAILS.some((d) => d.section === sec && detailVisible(d))}
    aria-current={!matchIds && entry === sec ? 'page' : undefined}
    data-section={sec}
    onclick={() => openSection(sec)}
  >
    <span class="sec-label">{sectionLabel(sec)}</span>
    {#if counts[sec]}<span class="sec-count" title={sc.nonDefault}>{counts[sec]}</span>{/if}
  </button>
{/snippet}
{#snippet item(id: string, label: string, sub: string, mark: string, warn = false)}
  <button
    type="button"
    class="sec two"
    class:active={!matchIds && entry === id}
    class:focus={focus === 'sections' && !matchIds && entry === id}
    class:dim={matchIds != null && !placed.has(id)}
    aria-current={!matchIds && entry === id ? 'page' : undefined}
    data-entry={id}
    onclick={() => pick(id)}
  >
    <span class="sec-label">{label}{#if sub}<small>{sub}</small>{/if}</span>
    {#if mark}<span class="mark" class:warn>{mark}</span>{/if}
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="settings" class:at-list={atList} class:finding={!!matchIds} role="region" aria-label={t.view.title} data-testid="settings-view" bind:this={rootEl} tabindex="-1" onkeydown={afterTab}>
  <aside class="nav chrome">
    <div class="nav-head">
      <button class="ui-btn ghost sm back" type="button" onclick={close} data-testid="settings-back">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <span class="back-to">{backLabel}</span>
      </button>
      <kbd class="esc">Esc</kbd>
    </div>
    <div class="search">
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
      <input
        bind:this={searchEl}
        class="search-input"
        type="search"
        placeholder={t.view.search}
        aria-label={t.view.search}
        data-testid="settings-search"
        bind:value={query}
        onfocus={() => void Places.preload().catch(() => {})}
        oninput={() => { cursor = 0; stepper = false; }}
      />
      <kbd>/</kbd>
    </div>
    <nav class="sections" aria-label={t.view.sectionsNav} bind:this={navEl}>
      <h2 class="sec-h">{sc.device}</h2>
      {#each DEVICE as sec (sec)}{@render sectionEntry(sec)}{/each}
      <h2 class="sec-h">{sc.accounts}</h2>
      {@render sectionEntry('accounts')}
      {#each accounts.list as a (a.key)}
        {@render item('acct:' + a.key, '@' + a.username, SERVER_LOCKED ? '' : serverLabel(a.server_url), a.status === 'needs_login' ? sc.expired : a.key === nowKey ? sc.current : '', a.status === 'needs_login')}
      {/each}
      <h2 class="sec-h">{sc.books}</h2>
      {@render sectionEntry('books')}
      {#each bookList as b (b.id)}
        {@render item('book:' + b.id, b.name, books.accountKeyOf(b) === nowKey ? '' : fmt(sc.at, { user: b.account, server: serverLabel(b.server_url) }), b.id === here?.id ? sc.open : '')}
      {/each}
    </nav>
  </aside>

  <!-- A click or Tab into the page takes the keys there. -->
  <main class="page" onpointerdown={inThePage} onfocusin={inThePage}>
    <button class="ui-btn ghost sm to-list" type="button" onclick={toList} data-testid="settings-to-list">‹ {t.view.title}</button>
    {#if onBook && BookPage.current}
      <div class="book-host" hidden={!!matchIds}>
        {#key vaults.selectedID}<BookPage.current bind:this={bookPage} request={bookRequest} autofocus={wants()} onleavetab={leaveTab} />{/key}
      </div>
    {:else if onEntry && !matchIds && EntryPage.current}
      {#key entry}<EntryPage.current autofocus={wants()} bind:this={entryPage} account={shownAccount} book={shownBook} now={nowKey} onbook={(b) => showBook(b, null)} onswitch={switchTo} />{/key}
    {/if}
    {#if section || matchIds}
    <div class="body chrome">
    <div class="inner" bind:this={listEl} tabindex="-1" role="group" aria-label={section ? sectionLabel(section) : t.view.title} aria-activedescendant={cur && (focus === 'options' || matchIds) ? `set-${cur.id}` : undefined} data-testid="settings-list">
      {#if matchIds && flat.length === 0 && !places.length && visibleDetails.length === 0}
        <p class="empty">{fmt(t.view.noResults, { query })}</p>
      {/if}

      {#each groups as g (g.section)}
        {#if g.rows.length || !matchIds}
          <section class="group" aria-labelledby={`sec-${g.section}`} data-section-block={g.section}>
            <h2 id={`sec-${g.section}`}>
              {counts[g.section] ? fmt(sc.sectionCount, { label: sectionLabel(g.section), n: counts[g.section]! }) : sectionLabel(g.section)}
            </h2>
            {#if confirm?.kind === 'section' && confirm.section === g.section}
              <div class="confirm" role="alert" data-testid="settings-confirm">
                <span>{plural(sc.confirmSection, confirmCount(g.section), { section: sectionLabel(g.section) })}</span>
                <span class="row-ctl">
                  <button class="ui-btn sm" type="button" onclick={doConfirm}>{sc.yes}</button>
                  <button class="ui-btn ghost sm" type="button" onclick={dropConfirm}>{sc.no}</button>
                  <kbd>{sc.confirmKeys}</kbd>
                </span>
              </div>
            {/if}
            {#if g.section === 'privacy'}<p class="row-desc note">{sc.privacy.note}</p><p class="row-desc note">{sc.privacy.voices}</p>{/if}
            {#if g.section === 'about'}
              <div class="row">
                <div class="row-text"><span class="row-title">{sc.about.server}</span>{#if about.at}<span class="row-desc">{about.at}</span>{/if}</div>
                <span class="value" data-testid="about-server">{about.version || sc.about.unknown}</span>
              </div>
              <div class="row">
                <div class="row-text"><span class="row-title">{sc.about.themes}</span><span class="row-desc">{sc.about.themesDesc}</span></div>
                <span class="value"><a href="/theme-credits.txt" target="_blank" rel="noopener">{sc.about.credits}</a> · <a href="/theme-licenses.txt" target="_blank" rel="noopener">{sc.about.licenses}</a></span>
              </div>
            {/if}
            {#each g.rows as r (r.id)}
              {@const kind = kindOf(r)}
              {@const isCur = cur?.id === r.id && (focus === 'options' || !!matchIds)}
              {@const val = valueOf(r)}
              {@const nd = isNonDefault(r)}
              {@const [pre, hit, post] = parts(r.label[lang])}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
              <div
                class="srow"
                class:cursor={isCur}
                class:flash={flashId === r.id}
                class:nd
                data-row={r.id}
                data-kind={kind}
                role="group"
                aria-label={r.label[lang]}
                id={`set-${r.id}`}
                onfocusin={() => { if (cursor !== flat.indexOf(r)) stepper = false; cursor = flat.indexOf(r); focus = 'options'; }}
                onclick={(e) => { cursor = flat.indexOf(r); focus = 'options'; if (!(e.target as HTMLElement).closest('button, input, label')) change(r); }}
              >
                <span class="dot" class:on={nd} role={nd ? 'img' : undefined} aria-label={nd ? sc.nonDefault : undefined} title={nd ? sc.nonDefault : undefined}></span>
                <div class="row-text">
                  <span class="row-title">
                    <span>{pre}{#if hit}<mark>{hit}</mark>{/if}{post}</span>
                    {#if overriddenByVimrc(r)}<span class="badge" title={t.vim.overridden}>.vimrc</span>{/if}
                    {#if bridgeOf(r) || kind === 'pointer'}
                      <span class="badge src" title={fmt(sc.sourceTitle, { source: nd ? sc.source.device : sc.source.default })}>{BOOK_TAB[r.id] ? sc.source.book : nd ? sc.source.device : sc.source.default}</span>
                    {/if}
                  </span>
                  <span class="row-desc">{r.help[lang]}</span>
                  {#if confirm?.kind === 'row' && confirm.id === r.id}
                    <span class="confirm inline" role="alert" data-testid="settings-confirm">
                      <span>{fmt(sc.confirmRow, { label: r.label[lang] })}</span>
                      <button class="ui-btn sm" type="button" onclick={doConfirm}>{sc.yes}</button>
                      <button class="ui-btn ghost sm" type="button" onclick={dropConfirm}>{sc.no}</button>
                    </span>
                  {/if}
                </div>
                <div class="row-ctl">
                  {#if kind === 'bool'}
                    <label class="sw"><input type="checkbox" class="ui-switch" checked={val === true} aria-label={r.label[lang]} onchange={(e) => { write(r, (e.currentTarget as HTMLInputElement).checked); pointerDone(); }} /></label>
                  {:else if kind === 'enum'}
                    <div class="ui-seg">
                      {#each (r.row.values as unknown[]) as v (v)}
                        <button type="button" aria-pressed={val === v} onclick={() => setEnum(r, v)}>{valueLabel(r, v)}</button>
                      {/each}
                    </div>
                  {:else if kind === 'number'}
                    {@const info = stepInfo(r)}
                    <span class="stepper" class:open={isCur && stepper}>
                      <button type="button" class="ui-btn ghost sm" aria-label="−" onclick={() => { stepBy(r, -1); pointerDone(); }} disabled={typeof val === 'number' && val <= info.min}>−</button>
                      <span class="value" data-testid="stepper-value">{String(val)}</span>
                      <button type="button" class="ui-btn ghost sm" aria-label="+" onclick={() => { stepBy(r, 1); pointerDone(); }} disabled={typeof val === 'number' && val >= info.max}>+</button>
                    </span>
                  {:else if kind === 'action'}
                    <button type="button" class="ui-btn sm" aria-label={`${r.label[lang]}: ${verb(r)}`} onclick={() => change(r)}>{verb(r)}</button>
                  {:else}
                    {@const now = pointed(r) || (BOOK_TAB[r.id] ? sc.bookRow : sc.openEditor)}
                    <button type="button" class="ui-btn sm go" aria-label={`${r.label[lang]}: ${now}`} onclick={() => change(r)}><span>{now}</span> <span aria-hidden="true">›</span></button>
                  {/if}
                  {#if nd}
                    <button type="button" class="ui-btn ghost sm reset" aria-label={sc.resetRow} title={sc.resetRow} onclick={() => { cursor = flat.indexOf(r); confirm = { kind: 'row', id: r.id }; askedAt = listEl; pointerDone(); }}>↺</button>
                  {/if}
                </div>
              </div>
            {/each}
          </section>
        {/if}
      {/each}

      {#if places.length && Places.current}
        <Places.current.default hits={places} more={found.length - places.length} cursor={place ? places.indexOf(place) : -1} now={nowKey} here={here?.id ?? null} {parts} onpoint={(i) => { cursor = flat.length + i; focus = 'options'; stepper = false; }} ongo={goPlace} />
      {/if}

      <!-- Rich editors that are not a single value (themes, vim, keys, offline, accounts, AI). -->
      {#each visibleDetails.filter((d) => !matchIds || !d.asks) as d (d.key)}
        <div class="detail" data-detail={d.key} data-testid={`detail-${d.key}`}>
          {#if d.key === 'themes'}<AppearanceSection show={showFor('themes')} onpick={pickTheme} />
          {:else if d.key === 'vim' && VimSection.current}<VimSection.current show={showFor('vim')} />
          {:else if d.key === 'readable'}<EditorSection show={showFor('readable')} />
          {:else if d.key === 'keymap'}<KeysSection show={showFor('keymap')} />
          {:else if d.key === 'storage'}<StorageSection show={showFor('storage')} {storage} />
          {:else if d.key === 'accounts'}<AccountSection show={showFor('accounts')} />
          {:else if d.key === 'ai' && AISection.current}<AISection.current show={showFor('ai')} />
          {/if}
        </div>
      {/each}
    </div>
    </div>
    {/if}
  </main>
  <footer class="foot">
    {#if confirm?.kind === 'drop'}
      <span class="drop" role="alertdialog" aria-label={sc.drop[confirm.what]} data-testid="settings-drop">
        <span>{sc.drop[confirm.what]}</span>
        <button class="ui-btn sm" type="button" onclick={() => dropAnswer(true)}>{sc.drop.yes}</button>
        <button class="ui-btn ghost sm" type="button" bind:this={dropNo} onclick={() => dropAnswer(false)}>{sc.no}</button>
      </span>
    {/if}
    <span class="legend" data-testid="settings-legend">{legend}</span>
    <span class="msg" aria-live="polite" data-testid="settings-notice">{notice}</span>
  </footer>
  {#if helping && Help.current}<Help.current leader={effectiveSettings(editorSettings.value).leader} first="settings" onclose={() => (helping = false)} />{/if}
</div>

<style>
  .settings {
    outline: none;
    position: fixed;
    inset: 0;
    z-index: 150;
    display: grid;
    grid-template: minmax(0, 1fr) auto / 264px minmax(0, 1fr);
    background: var(--color-background);
    color: var(--color-text);
    animation: ui-fade 120ms var(--ease);
  }
  .body { flex: 1; display: flex; flex-direction: column; min-height: 0; }
  .page { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .book-host { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .book-host[hidden] { display: none; }
  .to-list { display: none; }
  .foot {
    grid-column: 1 / -1;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--sp-4);
    padding: var(--sp-2) var(--sp-5);
    border-top: 1px solid var(--hairline);
    font-size: var(--text-xs);
    color: var(--color-text-dim);
    font-family: var(--font-mono);
  }
  .drop { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); color: var(--color-text); font-family: var(--font-sans, inherit); font-size: var(--text-sm); }
  .msg { color: var(--color-text); text-align: right; }
  .nav {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: var(--sp-3);
    border-right: 1px solid var(--hairline);
    background: color-mix(in srgb, var(--color-overlay-bg) 40%, var(--color-background));
    min-height: 0;
    overflow-y: auto;
  }
  /* Narrow: the list, then the page. */
  @media (max-width: 720px) {
    .settings { grid-template-columns: minmax(0, 1fr); }
    .foot { grid-column: 1; padding: var(--sp-2) var(--sp-4); }
    .settings.at-list .page { display: none; }
    .settings:not(.at-list) .nav { display: none; }
    .nav { border-right: none; }
    /* Searching: the box, with the results under it. */
    .settings.finding { grid-template-rows: auto minmax(0, 1fr) auto; }
    .settings.finding .page, .settings.finding .nav { display: flex; }
    .settings.finding .sections, .settings.finding .to-list { display: none; }
    .to-list { display: inline-flex; align-self: flex-start; margin: var(--sp-2) var(--sp-2) 0; min-height: 36px; }
  }

  /* The list and the sections, their components included. The book's page
     has its own styles: these stay out of it. */
  .chrome :global {
    .nav-head { display: flex; align-items: center; justify-content: space-between; }
    .back { min-width: 0; height: auto; min-height: 26px; justify-content: flex-start; color: var(--color-text); gap: 6px; padding: 3px 6px 3px 4px; text-align: left; white-space: normal; }
    .sec-h { margin: var(--sp-3) 0 2px; padding: 0 var(--sp-2); font-size: var(--text-xs); font-weight: 500; color: var(--color-text-dim); }
    .sec-h:first-child { margin-top: 0; }
    .sec-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .esc { opacity: 0.7; }
    .search {
      display: flex;
      align-items: center;
      gap: var(--sp-2);
      height: 32px;
      padding: 0 var(--sp-2);
      border-radius: var(--radius-sm);
      border: 1px solid var(--hairline);
      background: var(--color-background);
      color: var(--color-text-dim);
    }
    .search:focus-within { border-color: var(--color-primary); box-shadow: 0 0 0 3px var(--tint-primary); }
    .search-input {
      flex: 1;
      min-width: 0;
      border: none;
      outline: none;
      background: transparent;
      font-size: var(--text-sm);
      color: var(--color-text);
    }
    .sections { display: flex; flex-direction: column; gap: 1px; }
    .sec {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex: none;
      height: 30px;
      padding: 0 var(--sp-2);
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--ink-2);
      font-size: var(--text-sm);
      text-align: left;
      cursor: pointer;
    }
    .sec.two { height: auto; min-height: 30px; padding-block: 5px; gap: var(--sp-2); }
    .sec small { display: block; overflow: hidden; text-overflow: ellipsis; font-size: var(--text-xs); font-weight: 400; color: var(--ink-3); }
    .mark { flex: none; font-size: var(--text-xs); font-weight: 400; color: var(--ink-3); }
    .mark.warn { color: var(--color-warning); }
    .sec:hover { background: var(--tint-hover); color: var(--color-text); }
    .sec.active { background: var(--tint-active); color: var(--color-text); font-weight: 550; }
    .sec.dim { opacity: 0.4; }
    .sec-key { font-family: var(--font-mono); font-size: var(--text-2xs); opacity: 0.6; }

    .inner {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      width: 100%;
      max-width: 780px;
      margin: 0 auto;
      outline: none;
      padding: var(--sp-6) var(--sp-5) 20vh;
      display: flex;
      flex-direction: column;
      gap: var(--sp-6);
    }
    .empty { color: var(--color-text-dim); }
    .group h2 {
      font-size: var(--text-lg);
      font-weight: 650;
      letter-spacing: -0.01em;
      margin-bottom: var(--sp-2);
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-5);
      padding: var(--sp-3) 0;
      border-bottom: 1px solid var(--hairline);
    }
    label.row { cursor: pointer; }
    .row.stack { flex-direction: column; align-items: stretch; gap: var(--sp-3); }
    .row-text { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .row-title { font-size: var(--text-md); font-weight: 500; display: inline-flex; align-items: center; gap: var(--sp-2); }
    .row-desc { font-size: var(--text-xs); color: var(--color-text-dim); line-height: 1.55; }
    .row-desc code, .row-desc kbd { font-size: 10.5px; }
    code {
      font-family: var(--font-mono);
      font-size: 0.92em;
      padding: 0 3px;
      border-radius: 3px;
      background: var(--tint-hover);
    }
    .row-ctl { display: inline-flex; gap: var(--sp-2); align-items: center; flex: none; }
    .badge {
      font-family: var(--font-mono);
      font-size: 10px;
      font-weight: 500;
      padding: 1px 5px;
      border-radius: 4px;
      color: var(--ink-2);
      background: var(--tint-hover);
    }
    .range { display: inline-flex; align-items: center; gap: var(--sp-3); flex: none; }
    .range input { width: 160px; accent-color: var(--color-primary); }
    .value { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--color-text-dim); min-width: 3.5em; text-align: right; white-space: nowrap; }
    .value.ok { color: var(--color-primary); }
    .mono { font-family: var(--font-mono); }
    .err { color: var(--color-error); font-size: var(--text-xs); }

    .chips { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 28px;
      padding: 0 var(--sp-3);
      border-radius: 999px;
      border: 1px solid var(--hairline);
      background: transparent;
      font-size: var(--text-sm);
      color: var(--color-text-dim);
      cursor: pointer;
    }
    .chip.on {
      background: var(--tint-active);
      border-color: color-mix(in srgb, var(--color-primary) 45%, transparent);
      color: var(--color-text);
      cursor: default;
      font-weight: 600;
    }
    .chip.on button { border: none; background: none; color: var(--color-text-dim); cursor: pointer; font-size: 15px; line-height: 1; }
    .chip.on button:hover { color: var(--color-error); }
    .chip.add:hover { color: var(--color-text); border-color: var(--color-primary); }
    .chip.add:disabled { opacity: 0.4; cursor: not-allowed; }
    .chip-input { width: 96px; height: 28px; border-radius: 999px; font-size: var(--text-sm); }

    .vimrc-host { min-height: 220px; }
    .vimrc-fallback { height: 260px; padding: var(--sp-2); resize: vertical; font-size: 12.5px; line-height: 1.6; }
    .vimrc-bar { display: flex; justify-content: space-between; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
    .vimrc-stats { font-size: var(--text-xs); color: var(--color-text-dim); }
    .vimrc-stats .e { color: var(--color-error); }
    .vimrc-stats .w { color: var(--color-warning); }
    .vimrc-stats .bytes { opacity: 0.7; }
    .vimrc-actions { display: inline-flex; gap: var(--sp-2); }
    kbd.on-primary { background: transparent; color: inherit; border-color: color-mix(in srgb, var(--color-background) 40%, transparent); }
    .diags { list-style: none; display: flex; flex-direction: column; gap: 2px; font-size: var(--text-xs); }
    .diag { display: flex; gap: var(--sp-2); }
    .diag .line { font-family: var(--font-mono); font-size: var(--text-2xs); min-width: 4.5em; text-align: left; }
    .diag.error span { color: var(--color-error); }
    .diag.warning span { color: var(--color-warning); }
    .diag.info span { color: var(--color-text-dim); }
    .effective summary { cursor: pointer; font-size: var(--text-xs); color: var(--color-text-dim); }
    .effective table { margin-top: var(--sp-2); font-size: var(--text-xs); border-collapse: collapse; }
    .effective td { padding: 2px var(--sp-3) 2px 0; }
    .mode { color: var(--color-text-dim); font-family: var(--font-mono); font-size: var(--text-2xs); }
    .arrow { color: var(--color-text-dim); }

    .maps { list-style: none; display: flex; flex-direction: column; gap: 2px; }
    .maps li { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--text-sm); }
    .maps li .ui-btn { margin-left: auto; }
    .map-form { display: grid; grid-template-columns: 110px 1fr 1fr auto auto; gap: var(--sp-2); align-items: center; }
    .map-form .ui-input { height: 30px; font-size: var(--text-sm); }
    .inline { display: inline-flex; min-height: 24px; gap: 6px; align-items: center; font-size: var(--text-xs); color: var(--color-text-dim); }

    .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: var(--sp-2); }
    .swatch {
      display: flex;
      flex-direction: column;
      align-items: stretch; /* Chromium gives buttons flex-start */
      gap: 6px;
      padding: 6px;
      border-radius: var(--radius);
      border: 1px solid var(--hairline);
      background: transparent;
      cursor: pointer;
      text-align: left;
    }
    .swatch:hover { border-color: var(--color-text-dim); }
    .swatch.on { border-color: var(--color-primary); box-shadow: 0 0 0 2px var(--tint-primary); }
    .sw-preview {
      height: 46px;
      border-radius: 5px;
      background: var(--sw-bg);
      border: 1px solid var(--sw-line);
      padding: 7px 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      position: relative;
    }
    .sw-bar { height: 4px; width: 70%; border-radius: 2px; background: var(--sw-fg); opacity: 0.85; }
    .sw-bar.short { width: 45%; opacity: 0.45; }
    .sw-dots { position: absolute; right: 7px; bottom: 7px; display: flex; gap: 3px; }
    .sw-dots i { width: 7px; height: 7px; border-radius: 50%; }
    .sw-family { grid-column: 1 / -1; margin-top: var(--sp-2); font-size: var(--text-xs); font-weight: 500; color: var(--ink-3); }
    .sw-name { font-size: var(--text-xs); color: var(--color-text-dim); padding: 0 2px; }
    .swatch.on .sw-name { color: var(--color-text); }

    .keymap { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--sp-5); margin-top: var(--sp-3); }
    .km-sec h3 { margin-bottom: var(--sp-2); font-weight: 500; }
    .km-sec dl { display: grid; grid-template-columns: max-content 1fr; gap: 5px var(--sp-4); font-size: var(--text-sm); }
    .km-sec dt { color: var(--color-text); font-size: var(--text-xs); white-space: nowrap; }
    .km-sec dd { color: var(--color-text-dim); }

    .accounts { list-style: none; display: flex; flex-direction: column; }
    .accounts li { display: flex; align-items: center; gap: var(--sp-3); padding: var(--sp-3) 0; border-bottom: 1px solid var(--hairline); }
    .avatar {
      width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; flex: none;
      font-weight: 600; font-size: var(--text-sm);
      color: var(--color-secondary); background: color-mix(in srgb, var(--color-secondary) 12%, transparent);
    }
    .acct-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .acct-name { font-weight: 550; }

    /* S2 rows: cursor, non-default marker, source badge, stepper, confirm. */
    .srow {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--sp-4);
      padding: var(--sp-3) var(--sp-2);
      margin: 0 calc(var(--sp-2) * -1);
      border-bottom: 1px solid var(--hairline);
      border-radius: var(--radius-sm);
      position: relative;
    }
    .srow .dot { width: 6px; height: 6px; border-radius: 50%; flex: none; background: transparent; margin-left: -2px; }
    .srow .dot.on { background: var(--color-primary); box-shadow: 0 0 0 2px var(--tint-primary); }
    .srow { scroll-margin-block: var(--sp-5); }
    .srow .row-text { flex: 1; }
    .srow.cursor { background: var(--tint-hover); box-shadow: inset 2px 0 0 var(--color-primary); }
    .srow.flash { animation: srow-flash 700ms var(--ease); }
    @keyframes srow-flash {
      0% { background: var(--tint-primary); }
      100% { background: transparent; }
    }
    :global([data-motion='reduce']) .srow.flash, :global([data-motion='reduce']) .settings { animation: none; }
    @media (prefers-reduced-motion: reduce) {
      .srow.flash { animation: none; }
    }
    .badge.src { color: var(--ink-3, var(--color-text-dim)); background: var(--tint-hover); text-transform: lowercase; }
    .row-title mark { background: color-mix(in srgb, var(--color-primary) 28%, transparent); color: inherit; border-radius: 2px; }
    .sec-count { font-family: var(--font-mono); font-size: var(--text-2xs); padding: 0 5px; border-radius: 999px; background: var(--tint-primary); color: var(--color-primary); }
    .sec.focus { outline: 1px solid var(--color-primary); outline-offset: -1px; }
    /* A finger's height around the switch; the row stays as high as it was. */
    .sw { display: inline-flex; align-items: center; min-height: 40px; margin: -10px -8px -10px 0; padding: 0 8px; cursor: pointer; }
    .stepper { display: inline-flex; align-items: center; gap: var(--sp-2); }
    .stepper.open { outline: 1px solid var(--color-primary); border-radius: var(--radius-sm); padding: 0 var(--sp-1); }
    .reset { padding: 0 6px; }
    .go { max-width: 280px; }
    .go span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
    .confirm {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: var(--sp-3);
      padding: var(--sp-2) var(--sp-3);
      margin: var(--sp-2) 0;
      border: 1px solid color-mix(in srgb, var(--color-warning) 55%, transparent);
      border-radius: var(--radius-sm);
      font-size: var(--text-sm);
    }
    .confirm.inline { border: none; padding: 0; margin: var(--sp-1) 0 0; justify-content: flex-start; font-size: var(--text-xs); }
    .note { margin: 0 0 var(--sp-2); }
    .detail { margin-top: var(--sp-2); }
    .detail :global(.group > h2) { display: none; }
    @media (max-width: 720px) {
      .sec { height: 40px; }
      .sec.two { min-height: 40px; }
      .inner { padding: var(--sp-5) var(--sp-4) 20vh; }
      .row { gap: var(--sp-3); }
      .map-form { grid-template-columns: 1fr 1fr; }
      .range input { width: 110px; }
    }
    /* No room for both side by side: the control goes under the text. A
       switch or a number is small enough to stay beside it. */
    @media (max-width: 640px) {
      .srow:not([data-kind='bool'], [data-kind='number']) { flex-wrap: wrap; row-gap: var(--sp-2); }
      .srow:not([data-kind='bool'], [data-kind='number']) .row-text { flex-basis: calc(100% - 6px - var(--sp-4)); }
      .srow:not([data-kind='bool'], [data-kind='number']) .row-ctl { flex: 1 1 100%; padding-left: calc(4px + var(--sp-4)); }
      .srow .ui-seg { flex: 1; min-width: 0; overflow-x: auto; }
      .srow .ui-seg button { flex: 1 0 auto; padding-inline: var(--sp-2); }
      .go { flex: 1; max-width: none; justify-content: space-between; }
      .row:not(.stack) { flex-wrap: wrap; }
      .row > .value { min-width: 0; text-align: left; white-space: normal; overflow-wrap: anywhere; }
    }
    @media (pointer: coarse) {
      .ui-btn, .chip, .value a { position: relative; }
      /* The finger's area, not the drawing. */
      .ui-btn::after, .chip::after, .value a::after { content: ''; position: absolute; inset: -8px 0; }
      .ui-seg button { min-height: 40px; }
      .ui-input { min-height: 40px; }
    }
  }
</style>
