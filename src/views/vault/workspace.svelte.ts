// The book workspace: the state and behaviour behind VaultHomeView,
// split into controllers (Svelte 5 runes in plain classes):
//
//   Workspace          the open book: home vs note, opening notes and
//                      links, the book-open plan, deep links, the URL
//   EditingController  the live editor session (edit.svelte.ts)
//   PanesController    splits, zoom, pane focus, drag-to-split
//   HoverController    the hover link card
//   ExplorerController the floating explorer and its file operations
//   CommandController  keys, palette, legend, context menu
//
// One Workspace exists per mounted VaultHomeView; components below the
// shell reach it through `useWorkspace()` (context.ts). Effects are
// installed by `install()`, which the shell calls during its own init.

import { onFilesChanged, setFileHost } from '../../lib/attachments/host.ts';
import { clearFavicons, linkFollowed, setLinkFavicons, watchFollowed } from '../../lib/favicons.ts';
import { tick, untrack } from 'svelte';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { sync } from '../../lib/sync.svelte.ts';
import { offline } from '../../lib/offline.svelte.ts';
import { flushPending, editorPool } from '../../lib/editor-boot.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { toasts } from '../../lib/toasts.svelte.ts';
import tS from '../../lib/i18n/catalog/shell.ts';
import { noteAccess } from '../../lib/note-access.svelte.ts';
import tn from '../../lib/i18n/catalog/nav.ts';
import { fmt } from '../../lib/i18n/core.svelte.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { selectorOrder } from '../../lib/books-model.ts';
import { rememberLastNote, lastNote, planBookOpen, NoteHistory, rememberScroll, scrollOf } from '../../lib/book-home.ts';
import { accounts } from '../../lib/accounts.svelte.ts';
import { noteViewKind } from '../../lib/note-kind.ts';
import { peekNote, loadNote } from '../../lib/note-content.ts';
import { BookTranscludeHost } from '../../lib/transclusion/host.svelte.ts';
import { kinds } from '../../lib/kind-index.svelte.ts';
import { revealInRendered, subpathLine } from '../../lib/transclusion/reveal.ts';
import { classifyLink, findNoteByWiki, wikiDetail, whereFromClick, type OpenWhere, type LinkAt } from '../../lib/link-open.ts';
import { formatDeepLink } from '../../lib/deeplink.ts';
import { resolveView, viewsFor } from '../../lib/note-views.ts';
import { dirOf, normalizePath, type NoteEntry } from '../../lib/notetree.ts';
import { MAC } from '../../lib/platform.ts';
import { focusPane } from '../../lib/view-focus.ts';
import { withViewTransition, sharedTransition, scrollBehavior, motionAllowed, animate } from '../../lib/motion.ts';
import { armRise } from '../../lib/motion-actions.ts';
import { findLeaf, type PaneApp } from '../../lib/pane-tree.ts';
import { foreignNotes } from '../../lib/foreign-notes.svelte.ts';
import { isSecondaryWindow, newWindowUrl, openWindow } from '../../lib/nav/window.ts';
import { EmptyBookGuard, type EmptyBookReason, type EmptyBookSnapshot } from '../../lib/empty-book.ts';
import type { NoteSummary } from '../../lib/types.ts';
import type { NavController } from './nav.svelte.ts';
import { EditingController } from './edit.svelte.ts';
import { PanesController } from './panes.svelte.ts';
import { HoverController } from './hover.svelte.ts';
import { LinksController } from './links.svelte.ts';
import { TemplatesController } from './templates.svelte.ts';
import { ExplorerController } from './explorer.svelte.ts';
import { bookShell } from '../../lib/settings/shell.ts';
import { CommandController } from './commands.svelte.ts';

export type ScrollBy = number | 'top' | 'bottom' | 'half' | '-half' | 'page' | '-page';

export type OpenOpts = {
  /** The explorer row's name: it morphs into the note title. */
  from?: HTMLElement | null;
  /** false for H / L (walking the history itself). */
  history?: boolean;
  /** Close the floating explorer as part of the transition. */
  closeFx?: boolean;
  /** The note view's tab to show (a project's `roadmap`, …). */
  tab?: string | null;
  /** The note's book when it is not the open one (a cross-book pane,
   *  SPEC-PARTE2 §3.1). Omitted / null = the open book. */
  vault?: string | null;
};

/** The views of the project sheet (SPEC-PROJECTS §4). */
export type ProjectView = 'home' | 'backlog' | 'sprint' | 'roadmap' | 'issues' | 'reports';
/** The tabs `Space P …` can open: v1's plus the model-2 views. */
export type ProjectOpenView = ProjectView | 'list' | 'board' | 'tree' | 'cycle';
/** A create flow the sheet opens with. */
export type ProjectCreate = 'project' | 'sprint' | 'milestone' | 'epic' | 'issue';

export class Workspace {
  /** 'home' = the book's calm empty home; 'note' = a note (reader,
   *  editor or a split layout) fills the stage. */
  pane = $state<'home' | 'note'>('home');
  rootEl = $state<HTMLElement | null>(null);
  /** The stage (the primary pane's scroller while there is one pane). */
  previewEl = $state<HTMLElement | null>(null);
  homeEl = $state<HTMLElement | null>(null);
  /** The book whose opening (last note / home) was decided. */
  plannedFor = $state<string | null>(null);
  /** The app view (calendar, agenda) of the primary pane while there is
   *  one pane; with splits it lives on the leaf (PaneLeaf.app). */
  soloApp = $state<PaneApp | null>(null);
  /** The primary note view's tab while there is one pane (PaneLeaf.tab). */
  soloTab = $state<string | null>(null);
  /** A project create flow (Space n p/s/m/e/i): a small dialog over the
   *  stage for the project at `path` (null = the current / only one). */
  creating = $state<{ kind: ProjectCreate; path: string | null } | null>(null);
  /** Several projects and no current one: the quick picker, then `then`. */
  projectPick = $state<{ projects: { path: string; title: string; key?: string }[]; then: (path: string) => void } | null>(null);

  readonly noteHistory = new NoteHistory();
  /** Pane-local back / forward (SPEC-NAVEGACAO §1): a lazy chunk, null
   *  until it loads (then it records every pane's navigation). */
  nav = $state.raw<NavController | null>(null);
  private destroyed = false;

  readonly edit: EditingController;
  readonly panes: PanesController;
  readonly hover: HoverController;
  readonly links: LinksController;
  readonly templates: TemplatesController;
  readonly explorer: ExplorerController;
  readonly cmd: CommandController;

  readonly structuralOffline = $derived(sync.isOffline(books.active));
  /** The book was revoked (vault.revoked / gone from the list). */
  readonly activeRevoked = $derived(books.active ? (books.revoked[books.active.id] ?? null) : null);
  readonly activeStatus = $derived(books.active ? sync.statusOf(books.active) : null);
  /** LGPD: the page says that the account must sign in, or that the book is
   *  gone. Nothing over it shows the book's titles or text either. */
  readonly locked = $derived(this.lockedBook(books.active));
  /** Viewer / mirror book: "Edit" opens a read-only live view. */
  readonly readOnlyBook = $derived(!!vaults.selectedID && books.isReadOnly(vaults.selectedID));
  readonly noteConflicts = $derived(offline.conflicts.filter((c) => c.noteID === notes.selectedID));
  /** Copies of notes that no longer exist cannot be reached through a
   *  note: listed at the book level. */
  readonly orphanConflicts = $derived(
    notes.stale || notes.loadingList ? [] : offline.conflicts.filter((c) => !notes.list.some((n) => n.id === c.noteID)),
  );
  readonly noteFolder = $derived(notes.selected ? dirOf(notes.selected.path) : '');
  readonly noteCrumbs = $derived(this.noteFolder ? this.noteFolder.split('/') : []);
  readonly primaryMatch = $derived({
    path: notes.selected?.path ?? notes.content?.path ?? '',
    kind: notes.content?.kind ?? notes.selected?.kind ?? null,
    frontmatter: notes.content?.frontmatter ?? null,
    body: notes.content?.body ?? '',
  });
  readonly primaryViews = $derived(viewsFor(this.primaryMatch));
  readonly primaryLeafState = $derived.by(() => (this.panes.state ? findLeaf(this.panes.state.root, this.panes.primaryLeaf) : null));
  /** The app (calendar / agenda) the primary pane shows, if any. */
  readonly primaryApp = $derived.by(() => (this.panes.state ? (this.primaryLeafState?.app ?? null) : this.soloApp));
  readonly primaryTab = $derived.by(() => (this.panes.state ? (this.primaryLeafState?.tab ?? null) : this.soloTab));
  readonly primaryView = $derived.by(() =>
    resolveView(this.primaryMatch, this.panes.state ? (findLeaf(this.panes.state.root, this.panes.primaryLeaf)?.view ?? null) : null),
  );

  /** Transclusion host of the open book (SPEC-LFM 1.2 §3.16). */
  readonly tx = new BookTranscludeHost({
    notes: () => notes.list,
    vault: () => vaults.selectedID,
    find: (target, fromPath) => findNoteByWiki(notes.list, target, fromPath ?? ''),
    copyLink: async (note, heading, embed) => (await import('../../lib/link-format.ts')).copyLinkText(editorSettings.value.linkFormat, notes.list, note, heading, embed),
    candidates: (target, fromPath) => wikiDetail(notes.list, target, fromPath).ambiguous?.length ?? 1,
    live: (id) => {
      const vid = vaults.selectedID;
      const s = vid ? editorPool.peek(vid, id) : null;
      return s && s.synced && s.protocolState !== 'closed' ? s.ytext : null;
    },
    fetch: async (id) => {
      const vid = vaults.selectedID;
      if (!vid) throw new Error('no book');
      return (await loadNote(vid, id)).content.body ?? '';
    },
  });

  /** "No dead ends" (SPEC-PARTE2 §2): one guard brings the explorer up
   *  whenever the open book arrives at showing nothing. */
  readonly emptyGuard = new EmptyBookGuard();
  /** A note / surface is on its way into the primary pane (a view
   *  transition or an async open in flight): the stage is not empty. */
  private filling = $state(0);
  /** The primary note last on screen: closing it opens the explorer on
   *  its row (its folder when it is gone). */
  private lastShown: { id: string; path: string } | null = null;

  /** A focus request made while the stage was not mounted yet. */
  private focusWanted = false;
  private lastSelectedID: string | null = null;
  private lastBook: string | null = null;
  private offFiles: (() => void) | null = null;

  constructor() {
    this.edit = new EditingController(this);
    this.panes = new PanesController(this);
    this.hover = new HoverController(this);
    this.links = new LinksController(this);
    this.templates = new TemplatesController(this);
    this.explorer = new ExplorerController(this);
    this.cmd = new CommandController(this);
  }

  /** Today's daily note (`Space d h`, `Space n d`, :hoje): daily.open
   *  through the executor, created from the book template on demand. */
  /** Opens the book's project note at `view` (Space P …, the palette, the
   *  ex commands): the project of the note in the active pane, else the
   *  only one, else a quick picker. `split` opens it beside the pane. */
  async openProject(view: ProjectOpenView, o: { path?: string | null; plan?: boolean; split?: boolean; scope?: 'all' } = {}): Promise<void> {
    const vid = vaults.selectedID;
    if (!vid) return;
    // The book's model decides what the tab means (SPEC-NAVEGACAO-PROJETOS §2, lib/projects2/nav/leader.ts).
    const route = await (await import('../../lib/projects2/p2open.ts')).routeProject(vid, view, o);
    if ('error' in route) return this.flash(route.error, 'warn');
    view = route.view as ProjectOpenView;
    o = { ...o, path: route.path ?? o.path, plan: route.plan };
    const { pickProject } = await import('../../lib/projects/open.ts');
    const r = await pickProject(vid, o.path ?? null, this.leafPath(), notes.list);
    if ('error' in r) return this.flash(r.error, 'warn');
    const go = (path: string) => {
      const n = notes.list.find((x) => x.path === path);
      if (!n) return this.flash(tS.toast.projectNotFound, 'warn');
      try {
        localStorage.setItem('lumi.project.last:' + vid, path);
      } catch {
        /* storage unavailable */
      }
      // Planejar (Space P l): the project view switches its Backlog to plan mode.
      if (o.plan) {
        try {
          sessionStorage.setItem('lumi.project.plan', path);
        } catch {
          /* storage unavailable */
        }
        window.dispatchEvent(new CustomEvent('lumi-project-plan', { detail: path }));
      }
      if (o.split) {
        void this.panes.splitWith('row', n.id).then(() => this.panes.setLeafTab(this.panes.activeLeafId, view));
        return;
      }
      this.openIn(n.id, 'current', this.panes.activeLeafId, { tab: view });
    };
    if ('path' in r) go(r.path);
    else this.projectPick = { projects: r.choices, then: go };
  }

  /** A project create flow (Space n p/s/m/e/i): a small dialog. */
  async createInProject(kind: ProjectCreate): Promise<void> {
    const vid = vaults.selectedID;
    if (!vid) return;
    if (this.readOnlyBook) return this.flash(tS.toast.readOnlyNoNotes, 'warn');
    if (kind === 'project') {
      this.creating = { kind, path: null };
      return;
    }
    const { pickProject } = await import('../../lib/projects/open.ts');
    const r = await pickProject(vid, null, this.leafPath(), notes.list);
    if ('error' in r) {
      this.creating = { kind: 'project', path: null };
      return this.flash(tS.toast.createProjectFirst, 'info');
    }
    if ('path' in r) this.creating = { kind, path: r.path };
    else this.projectPick = { projects: r.choices, then: (path) => (this.creating = { kind, path }) };
  }

  /** Shows the calendar or the agenda in the active pane (Space d c /
   *  Space d a, :calendario, :agenda), or beside it (`split`). */
  openApp(app: PaneApp, o: { split?: boolean } = {}): void {
    const pn = this.panes;
    if (o.split && this.pane === 'note' && notes.selectedID) {
      void pn.splitWith('row', null).then(() => pn.setLeafApp(pn.activeLeafId, app));
      return;
    }
    if (this.edit.mode && (!pn.multi || pn.activeLeafId === pn.primaryLeaf)) this.edit.exit();
    this.nav?.settle();
    pn.setLeafApp(pn.multi ? pn.activeLeafId : pn.primaryLeaf, app);
    if (this.pane !== 'note') {
      void this.fill(withViewTransition(async () => {
        this.pane = 'note';
        this.explorer.fx = null;
        await tick();
      }));
    }
    void tick().then(() => pn.focusLeaf(pn.multi ? pn.activeLeafId : pn.primaryLeaf));
  }

  /** `q` in an app pane: its note comes back (or the book's home). */
  closeApp(leaf: string = this.panes.activeLeafId): void {
    const pn = this.panes;
    pn.setLeafApp(leaf, null);
    if (!pn.multi && !notes.selectedID) this.closeNote();
    else void tick().then(() => pn.focusLeaf(leaf));
  }

  async openToday(date?: string): Promise<void> {
    const vid = vaults.selectedID;
    if (!vid) return;
    if (this.readOnlyBook) return this.flash(tS.toast.readOnlyNoNotes, 'warn');
    const { openDaily } = await import('../../lib/dates/agenda.svelte.ts');
    const { todayLocal } = await import('../../lib/dates/when.ts');
    const r = await openDaily(vid, date ?? todayLocal());
    if ('error' in r) return this.flash(r.error, 'warn');
    if (r.created) this.flash(tS.toast.dailyCreated);
    this.openNote(r.id);
  }

  /** Bring the reader back to where it was (content lands async: retry
   *  a few frames until the page is tall enough, then stop). */
  restoreScroll(vid: string, id: string): void {
    const top = scrollOf(vid, id);
    if (top <= 0 || typeof requestAnimationFrame !== 'function') return;
    let tries = 0;
    const step = () => {
      const el = this.readerEl();
      if (vaults.selectedID !== vid || notes.selectedID !== id) return;
      if (el && el.scrollHeight - el.clientHeight >= top) {
        el.scrollTop = top;
        return;
      }
      if (++tries < 90) requestAnimationFrame(step);
      else if (el) el.scrollTop = top;
    };
    requestAnimationFrame(step);
  }

  /** Short notices slide in as stacked toasts (lib/toasts). */
  flash(text: string, tone: 'info' | 'warn' | 'error' = 'info'): void {
    toasts.push(text, tone);
  }

  // ---- lifecycle ------------------------------------------------------------

  /** Install every effect; call once during the shell's init. */
  install(): void {
    // Book attachments (ATTACHMENTS.md): rendered files resolve against
    // the open book; a files change re-runs the passes (missing chips retry).
    setFileHost({ vaultID: () => vaults.selectedID, notePath: () => this.leafPath(this.panes.primaryLeaf) });
    this.offFiles = onFilesChanged((v) => {
      // Chips retry and changed files (state reset by filesChanged) reload;
      // other loaded files keep their blob URLs.
      if (v === vaults.selectedID && document.querySelector('.md-file-missing, [data-lumi-src]:not([data-lumi-state])')) this.tx.bump();
    });
    // Site icons before external links (favicons.ts): follow the setting.
    $effect(() => setLinkFavicons(editorSettings.value.linkFavicons));
    $effect(watchFollowed);
    // The open note's frontmatter feeds the kind index (SPEC-CORES-TIPOS §3.1).
    $effect(() => {
      const c = notes.content;
      if (c && notes.vaultID) kinds.learn(notes.vaultID, c.path, c.frontmatter);
    });
    this.installBookEffects();
    $effect(() => {
      bookShell.ws = this;
      return () => {
        if (bookShell.ws === this) bookShell.ws = null;
      };
    });
    this.installEmptyBook();
    this.edit.install();
    this.panes.install();
    this.cmd.install();
    this.templates.install();
    this.hover.install();
    setTimeout(() => {
      if (this.destroyed) return;
      void import('./nav.svelte.ts').then((m) => {
        if (this.destroyed) return;
        const n = new m.NavController(this);
        n.install();
        this.nav = n;
      });
    }, 0);
  }

  /** The shell unmounts (e.g. logout while an editor is open). */
  destroy(): void {
    this.destroyed = true;
    this.nav?.destroy();
    if (notes.onSelectedGone === this.onSelectedGone) notes.onSelectedGone = null;
    this.offFiles?.();
    setFileHost(null);
    clearFavicons();
    // Revoke the blob: URLs of book files (sign-out, book closed).
    void import('../../lib/attachments/store.ts').then((m) => m.fileStore().clear());
    this.explorer.destroy();
    this.cmd.destroy();
    this.hover.intent.cancel();
    void offline.watchConflicts(null);
    // Tear the editor session down (socket + Y.Doc).
    const s = this.edit.session;
    if (s) {
      sync.setEditor(s.vaultID, null);
      editorPool.release(s);
      this.edit.session = null;
    }
    // Drop the per-vault cache so the next vault load starts clean.
    void notes.openVault(null);
  }

  private installBookEffects(): void {
    // Conflict copies (lineage mismatch / deleted note) of this book.
    $effect(() => {
      const vid = vaults.selectedID;
      untrack(() => void offline.watchConflicts(vid));
    });

    // Push replicas that still hold unsent edits (closed notes edited
    // offline) once the network is back: this book's first, then the other
    // books', each as the account it is bound to (LUMI-363: edits left
    // behind by an account switch go out without going back). After "Trocar
    // servidor" the previous account's edits still go out as that account.
    $effect(() => {
      const vid = vaults.selectedID;
      const open = this.edit.session?.noteID ?? null;
      const due = books.list
        .filter((b) => offline.pendingNotes(b.vault_id, b.vault_id === vid ? open : null).length > 0)
        .filter((b) => !sync.isOffline(b) && accounts.get(books.accountKeyOf(b))?.status === 'ok')
        .map((b) => b.vault_id)
        .sort((a, b) => Number(b === vid) - Number(a === vid));
      const strays = offline.strays().filter((s) => !sync.isAccountOffline(s.account));
      if (due.length + strays.length === 0) return;
      untrack(() => void (async () => {
        for (const v of due) await flushPending(v, v === vid ? open : null);
        for (const s of strays) await flushPending(s.vaultID, null, s.account);
      })());
    });

    // Reset edit state whenever the focused note changes. ONLY
    // notes.selectedID is a dependency: the body runs untracked, because
    // reading the edit state here made the effect re-run when enterEdit
    // flipped editMode — cancelling the edit the instant it started.
    this.lastSelectedID = untrack(() => notes.selectedID);
    $effect(() => {
      const id = notes.selectedID;
      untrack(() => {
        if (id === this.lastSelectedID) return;
        this.lastSelectedID = id;
        // An editor still loading for the note we left goes too (else its
        // skeleton covered the new note until the old load landed).
        const stale = this.edit.session ? this.edit.session.noteID !== id : this.edit.loading && this.edit.loadingNote !== id;
        if (stale) this.edit.exit();
        this.edit.error = null;
      });
    });

    // Hydrate notes whenever the active vault changes. The notes store
    // is idempotent on a no-op vaultID transition so this is safe. The
    // full list fetched here is the book's catch-up baseline (cursor =
    // the head known now; later heads trigger GET /changes).
    $effect(() => {
      const vid = vaults.selectedID;
      untrack(() => {
        if (notes.vaultID !== vid) {
          this.pane = 'home';
          this.explorer.reset();
          this.panes.state = null;
          this.plannedFor = null;
          this.noteHistory.reset();
          this.lastShown = null;
        }
        if (this.edit.session && this.edit.session.vaultID !== vid) this.edit.exit();
        const b = vid ? books.bookForVault(vid) : null;
        if (b && notes.vaultID !== vid) sync.onBookOpened(b);
        void notes.openVault(vid);
      });
    });

    // A revoked book closes the editor (SPEC-LIVROS §3.3).
    $effect(() => {
      if (this.activeRevoked) untrack(() => this.edit.exit());
    });

    // A note that no longer exists (deleted here or elsewhere) returns to
    // the book's home.
    $effect(() => {
      if (this.pane === 'note' && !notes.selectedID && !this.soloApp && !this.panes.state) untrack(() => (this.pane = 'home'));
    });
    // A note selected from elsewhere (just created, a store-level select)
    // opens: the home never sits on top of a selected note.
    $effect(() => {
      if (this.pane === 'home' && notes.selectedID) untrack(() => (this.pane = 'note'));
    });

    // Reader scroll per note ("Última nota, no mesmo estado"): the
    // primary reader's scroll, saved a beat after it settles.
    $effect(() => {
      if (typeof document === 'undefined') return;
      let t: ReturnType<typeof setTimeout> | null = null;
      const onScroll = (e: Event) => {
        if (e.target !== this.readerEl() || this.pane !== 'note' || this.panes.multi) return;
        const vid = vaults.selectedID;
        const id = notes.selectedID;
        const el = e.target as HTMLElement;
        if (t) clearTimeout(t);
        t = setTimeout(() => {
          if (vid && id && vaults.selectedID === vid && notes.selectedID === id && !books.isGone(vid)) rememberScroll(vid, id, el.scrollTop);
        }, 300);
      };
      document.addEventListener('scroll', onScroll, { capture: true, passive: true });
      return () => {
        if (t) clearTimeout(t);
        document.removeEventListener('scroll', onScroll, { capture: true });
      };
    });

    // The last opened note, per book, per device.
    $effect(() => {
      const vid = vaults.selectedID;
      const id = this.pane === 'note' ? notes.selectedID : null;
      if (!vid || !id || this.plannedFor !== vid || books.isGone(vid)) return;
      untrack(() => rememberLastNote(vid, id));
    });

    // Início → Recentes (HOME.md): every note opened here, per device and
    // per account; the kind follows the content once it is in (a board is
    // known from its frontmatter). Written only when something changed.
    let lastRecent = '';
    $effect(() => {
      const vid = vaults.selectedID;
      const n = this.pane === 'note' ? notes.selected : null;
      if (!vid || !n || this.plannedFor !== vid || books.isGone(vid)) return;
      const c = notes.content?.id === n.id ? notes.content : null;
      const kind = noteViewKind({ path: n.path, kind: c?.kind ?? n.kind ?? null, frontmatter: c?.frontmatter ?? null });
      const sig = `${vid}\u0000${n.id}\u0000${n.title}\u0000${kind}`;
      if (sig === lastRecent) return;
      lastRecent = sig;
      untrack(() => {
        const b = books.bookForVault(vid);
        if (!b) return;
        const key = books.accountKeyOf(b);
        void import('../../lib/home/recents.ts').then((m) => {
          const a = accounts.get(key); // it may have signed out meanwhile
          if (a && !books.isGone(vid)) m.recordRecent(key, { vault: vid, note: n.id, title: n.title, kind }, m.recentsStore(a.remember));
        });
      });
    });

    // Início asked this book for its Agenda / Calendário / today's note /
    // a new note (uiState.pendingDates): run it once the book has opened.
    $effect(() => {
      const want = uiState.pendingDates;
      const vid = vaults.selectedID;
      const ready = !!vid && notes.vaultID === vid && !notes.loadingList && this.plannedFor === vid;
      if (!want || !vid || want.vault !== vid || !ready) return;
      untrack(() => {
        uiState.pendingDates = null;
        if (want.what === 'today') void this.fill(this.openToday());
        else if (want.what === 'new') this.explorer.beginCreate();
        else this.openApp(want.what);
      });
    });

    // A book OPENS like a cover (motion v2): switching books swings the
    // new book's page in from its spine (left edge), in perspective.
    $effect(() => {
      const id = books.activeID;
      const prev = untrack(() => this.lastBook);
      this.lastBook = id;
      // Not for a look at another book's settings, nor the way back.
      if (!prev || !id || prev === id || !motionAllowed() || uiState.settings || bookShell.kept) return;
      void tick().then(() => {
        const page = this.rootEl?.querySelector<HTMLElement>('[data-testid="stage"], [data-testid="book-home"]');
        animate(page, [
          { transformOrigin: 'left center', transform: 'perspective(1600px) rotateY(-24deg) translateX(-18px) scale(0.97)', opacity: 0 },
          { transformOrigin: 'left center', transform: 'perspective(1600px) rotateY(3deg)', opacity: 1, offset: 0.7 },
          { transformOrigin: 'left center', transform: 'none', opacity: 1 },
        ], 560, 'cubic-bezier(0.22, 0.8, 0.25, 1)');
      });
    });

    // Opening a book (SPEC-PARTE2 §2): once the book's list is in, its
    // saved split layout, else its last note (per device), else the calm
    // home with the explorer floating.
    $effect(() => {
      const vid = vaults.selectedID;
      const ready = !!vid && notes.vaultID === vid && !notes.loadingList;
      if (!ready || this.plannedFor === vid) return;
      untrack(() => {
        if (uiState.pendingNote?.vault === vid) return; // the deep link decides
        // Back from another book's settings: as it was.
        const { kept, away } = bookShell;
        if (kept?.vault === vid && !away) {
          bookShell.kept = null;
          this.plannedFor = vid;
          kept.restore();
          return;
        }
        const saved = this.panes.savedLayout(vid!);
        // "Ao abrir um livro" (owner 2026-12-03); a launch with "Ao abrir
        // o lumi: Última nota aberta" restores this first book fully.
        // A new window starts calm (SPEC-NAVEGACAO §5.1): the book's home
        // with the explorer, unless this tab already saved a layout.
        const mode = bookShell.away || (isSecondaryWindow() && !saved) ? 'root' : uiState.launchRestore ? 'last_note' : editorSettings.value.onBookOpen;
        uiState.launchRestore = false;
        const plan = planBookOpen({
          notes: notes.list,
          layoutNote: saved ? findLeaf(saved.state.root, saved.primary)!.note : null,
          last: lastNote(vid!),
          mode,
        });
        this.plannedFor = vid;
        if (plan.kind === 'note') {
          if (plan.source === 'layout' && saved) {
            this.panes.primaryLeaf = saved.primary;
            this.panes.state = saved.state;
          }
          this.noteHistory.visit(plan.note);
          this.pane = 'note';
          void notes.select(plan.note);
          void tick().then(() => this.focusReader());
          this.restoreScroll(vid!, plan.note);
        } else {
          // The calm backdrop: the empty-book guard brings the explorer
          // up (where "Ao abrir um livro" says) once nothing else is due.
          this.pane = 'home';
        }
      });
    });

    // Deep links (SPEC-PARTE2 §8): a pending #/b/<vault>/n/<note> opens
    // once the book's notes are in.
    $effect(() => {
      const want = uiState.pendingNote;
      const vid = vaults.selectedID;
      const ready = notes.vaultID === vid && !notes.loadingList;
      if (!want || !vid || want.vault !== vid || !ready) return;
      untrack(() => {
        uiState.pendingNote = null;
        this.plannedFor = vid;
        // Início / the calendar `o` on another book's note (§3.1): this
        // book opens as it would, and that note joins it in a
        // cross-book pane. No note to sit beside: its own book opens.
        if (want.beside) {
          const base = this.splitBase(vid, '');
          const far = want.beside;
          if (!base) {
            const b = books.bookForVault(far.vault);
            if (b) {
              uiState.pendingNote = { vault: far.vault, note: far.note };
              books.setActive(b.id);
            }
            return;
          }
          this.explorer.fx = null;
          this.noteHistory.visit(base);
          this.pane = 'note';
          void notes.select(base);
          void this.panes.splitWith('row', far.note, this.panes.primaryLeaf, false, far.vault);
          return;
        }
        const n = want.note
          ? notes.list.find((x) => x.id === want.note)
          : notes.list.find((x) => normalizePath(x.path) === normalizePath(want.path ?? ''));
        if (!n) {
          // The empty-book guard opens the explorer on the book.
          if (this.activeStatus?.state !== 'needs_login') this.flash(tS.toast.noteNotInBook, 'warn');
          return;
        }
        this.explorer.fx = null;
        // Início `o`: the book opens as it would (layout / last note),
        // and this note joins it in a split on the right.
        const base = want.split ? this.splitBase(vid, n.id) : null;
        if (base) {
          this.noteHistory.visit(base);
          this.pane = 'note';
          void notes.select(base);
          void this.panes.splitWith('row', n.id);
          return;
        }
        this.panes.state = null;
        this.openNote(n.id, { tab: want.view ?? null });
      });
    });

    // The URL follows the book / note (so it can be copied or targeted by
    // `lumi open`); replaceState, so Back is not flooded.
    $effect(() => this.writeAddress());
  }

  /** The open note's address, on the browser's current history entry. */
  writeAddress(): void {
    const vid = vaults.selectedID;
    const id = this.pane === 'note' ? notes.selectedID : null;
    if (!vid || uiState.pendingNote) return;
    const tab = id ? this.primaryTab : null;
    const want = formatDeepLink({ vault: vid, note: id ?? undefined, view: tab ?? undefined });
    try {
      if (window.location.hash !== want) window.history.replaceState(window.history.state, '', want);
    } catch {
      /* sandboxed */
    }
  }

  /** The note a split opened from Início sits beside: the saved
   *  layout's primary note, else the book's last note (never `except`). */
  private splitBase(vid: string, except: string): string | null {
    const saved = this.panes.savedLayout(vid);
    const layoutNote = saved ? (findLeaf(saved.state.root, saved.primary)?.note ?? null) : null;
    const has = (id: string | null): id is string => !!id && id !== except && notes.list.some((x) => x.id === id);
    if (saved && has(layoutNote)) {
      this.panes.primaryLeaf = saved.primary;
      this.panes.state = saved.state;
      return layoutNote;
    }
    this.panes.state = null;
    const last = lastNote(vid);
    return has(last) ? last : null;
  }

  // ---- no dead ends (SPEC-PARTE2 §2) -------------------------------------------

  /** Count `p` as filling the stage until it settles. */
  private fill<T>(p: Promise<T>): Promise<T> {
    this.filling++;
    return p.finally(() => this.filling--);
  }

  /** What the shell shows of the open book now (EmptyBookGuard). */
  emptySnapshot(): EmptyBookSnapshot {
    const vid = vaults.selectedID;
    return {
      bookID: vid,
      inicio: books.homeOpen,
      noteOpen: this.pane === 'note' || this.filling > 0,
      available: !this.activeRevoked && this.activeStatus?.state !== 'needs_login' && !notes.listError,
      loading:
        !vid ||
        notes.vaultID !== vid ||
        notes.loadingList ||
        this.plannedFor !== vid ||
        uiState.pendingNote?.vault === vid ||
        uiState.pendingDates?.vault === vid,
      explorerShown: !!this.explorer.fx,
      modal: this.cmd.modalOpen(),
    };
  }

  private installEmptyBook(): void {
    notes.onSelectedGone = this.onSelectedGone;
    // The primary note on screen (the explorer reopens on its row).
    $effect(() => {
      if (this.pane !== 'note') return;
      const n = notes.selected;
      const app = this.primaryApp;
      untrack(() => {
        if (n) this.lastShown = { id: n.id, path: n.path };
        else if (app) this.lastShown = null;
      });
    });
    $effect(() => {
      const s = this.emptySnapshot();
      untrack(() => {
        const a = this.emptyGuard.step(s);
        if (a.kind === 'explore') this.exploreEmpty(a.reason);
      });
    });
  }

  /** Bring the explorer up on the empty book: where "Ao abrir um livro"
   *  points when the book was entered (last folder with its note
   *  selected, else the root — `last_note` lands here only when its note
   *  could not open), on the closed note's row when one closed. */
  exploreEmpty(reason: EmptyBookReason): void {
    const vid = vaults.selectedID;
    if (!vid) return;
    if (reason === 'closed' && this.lastShown) {
      const c = this.lastShown;
      if (notes.list.some((n) => n.id === c.id)) this.explorer.open({ auto: true, note: c.id });
      else this.explorer.open({ auto: true, dir: dirOf(normalizePath(c.path)) });
      return;
    }
    const mode = editorSettings.value.onBookOpen;
    const plan = planBookOpen({ notes: notes.list, last: lastNote(vid), mode: mode === 'last_folder' ? mode : 'root' });
    this.explorer.open(plan.kind === 'home' && plan.at ? { auto: true, note: plan.at } : { auto: true, root: true });
  }

  /** The open note left the book from elsewhere (notes store hook): it
   *  closes with a toast — the guard then opens the explorer on its
   *  folder — unless it holds edits not yet sent, which keep it open. */
  readonly onSelectedGone = (vaultID: string, id: string, was: NoteSummary | null, rules: boolean): boolean => {
    if (vaultID !== vaults.selectedID) return false;
    // A folder rule hid it (SPEC-ENTERPRISE §8.8): "sem acesso", no name,
    // never kept open (its replica is dropped, no conflict copy).
    if (rules) {
      // Hidden or really deleted: the resync's tombstone lookup says which.
      const name = was?.title || id;
      const shown = this.pane === 'note';
      noteAccess.openGone = { vault: vaultID, id, announce: (lost) => shown && this.flash(lost ? tS.toast.noteHidden : fmt(tS.toast.noteLeft, { name }), 'warn') };
      return false;
    }
    const s = this.edit.session;
    // Withheld or lost: the editor shows why instead of the text.
    if (s?.noteID === id && s.accessLost) return true;
    // Only an open editor keeps it: what is stored of a note the server
    // refuses is not shown (CRDT-CLIENT-PROTOCOL §12.6.1).
    const unsent = !!s && s.noteID === id && (s.pending || s.unsent);
    const name = was?.title || (was ? (normalizePath(was.path).split('/').pop() ?? '').replace(/\.md$/i, '') : '') || id;
    if (unsent) {
      this.flash(fmt(tS.toast.noteLeftPending, { name }), 'warn');
      return true;
    }
    if (was && this.pane === 'note') this.flash(fmt(tS.toast.noteLeft, { name }), 'warn');
    return false;
  };

  // ---- the stage ------------------------------------------------------------

  /** The scrollable reader of the primary pane. */
  readerEl(): HTMLElement | null {
    return this.panes.multi ? this.panes.primaryWrapEl : this.previewEl;
  }

  private lockedBook(b: typeof books.active | undefined): boolean {
    return !!b && (b.id in books.revoked || books.isGone(b.vault_id) || sync.statusOf(b).state === 'needs_login');
  }

  /** The same for a panel or a card, which can show another book's note. */
  lockedIn(vault: string | null | undefined): boolean {
    return this.locked || (!!vault && this.lockedBook(books.bookForVault(vault)));
  }

  /** `locked`: the keyboard on "Entrar de novo" / "Tirar da lista". */
  focusLocked(): void {
    this.rootEl?.querySelector<HTMLElement>('[data-locked] button')?.focus({ preventScroll: true });
  }

  /** Focus the primary pane's reader (or its structured view). When the
   *  stage has not mounted yet, it takes focus as soon as it does. */
  focusReader(): void {
    const el = this.readerEl();
    if (el) {
      this.focusWanted = false;
      focusPane(el);
    } else {
      this.focusWanted = this.pane === 'note';
    }
  }

  /** The stage mounted: honour a focus request made before it existed. */
  stageMounted(): void {
    if (!this.focusWanted) return;
    this.focusWanted = false;
    const a = document.activeElement;
    if (a && a !== document.body && !this.rootEl?.contains(a)) return;
    if (a && a !== document.body && a.closest('.fx, [role="dialog"]')) return;
    focusPane(this.readerEl());
  }

  /** Book-relative path of the note in leaf `id`. */
  leafPath(id: string = this.panes.activeLeafId): string {
    if (id === this.panes.primaryLeaf) return notes.selected?.path ?? notes.content?.path ?? '';
    const t = this.panes.state;
    const l = t ? findLeaf(t.root, id) : null;
    return (l && this.notesFor(this.panes.leafVault(id)).find((n) => n.id === l.note)?.path) ?? this.panes.refs[id]?.notePath() ?? '';
  }

  /** The note list of `vault`: the open book's, or a cross-book pane's. */
  notesFor(vault: string | null | undefined): readonly NoteSummary[] {
    return !vault || vault === notes.vaultID ? notes.list : foreignNotes.list(vault);
  }

  /** The note an action applies to: the open note, if any. */
  noteUnderFocus(): string | null {
    return this.pane === 'note' ? notes.selectedID : null;
  }

  scrollNote(by: ScrollBy): void {
    if (this.panes.activeIsSecondary) return this.panes.refs[this.panes.activeLeafId]?.scroll(by);
    const el = this.readerEl();
    if (!el) return;
    const h = el.clientHeight;
    const smooth = (top: number) => {
      if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: scrollBehavior() });
      else el.scrollTop = top;
    };
    if (by === 'top') smooth(0);
    else if (by === 'bottom') smooth(el.scrollHeight);
    else if (by === 'half') smooth(el.scrollTop + h / 2);
    else if (by === '-half') smooth(el.scrollTop - h / 2);
    else if (by === 'page') smooth(el.scrollTop + h * 0.9);
    else if (by === '-page') smooth(el.scrollTop - h * 0.9);
    else el.scrollTop += by;
  }

  // ---- the book's backdrop (no note open) -------------------------------------

  /** Close the open note: back to the book's home. */
  closeNote(): void {
    if (this.edit.mode) this.edit.exit();
    this.soloApp = null;
    this.soloTab = null;
    const vid = vaults.selectedID;
    if (vid) rememberLastNote(vid, null);
    void withViewTransition(async () => {
      this.pane = 'home';
      this.panes.state = null;
      await tick();
    });
    void notes.select(null);
    // The explorer comes up on the closed note (empty-book guard): it
    // keeps the keyboard; else the backdrop takes it.
    void tick().then(() => {
      if (!this.explorer.fx) this.homeEl?.focus({ preventScroll: true });
    });
  }

  cycleBook(dir: 1 | -1): void {
    const order = selectorOrder(books.list);
    if (order.length < 2) return;
    const i = Math.max(0, order.findIndex((b) => b.id === books.activeID));
    books.setActive(order[(i + dir + order.length) % order.length].id);
  }

  // ---- opening notes and links (SPEC-PARTE2 §3) ----------------------------

  openNote(id: string, o: OpenOpts = {}): void {
    this.openIn(id, 'current', this.panes.primaryLeaf, o);
  }

  /** `Ctrl-w N`, the palette: a new window = a new browser tab on the
   *  book's calm home (SPEC-NAVEGACAO §5.3). */
  newWindow(): void {
    if (!openWindow(newWindowUrl({ vault: vaults.selectedID ?? undefined }))) this.flash(tn.window.blocked, 'warn');
  }

  /** `Ctrl-w T`: the focused pane's note in a new tab (a copy, not a move). */
  openNoteWindow(): void {
    const id = this.leafNoteID(this.panes.activeLeafId);
    const vault = this.panes.leafVault(this.panes.activeLeafId) ?? vaults.selectedID;
    if (!id || !vault) return this.newWindow();
    if (!openWindow(newWindowUrl({ vault, note: id, view: this.panes.leafTab(this.panes.activeLeafId) ?? undefined }))) this.flash(tn.window.blocked, 'warn');
  }

  /** Open note `id` in the current pane, or in a new split. */
  openIn(id: string, where: OpenWhere, leaf: string = this.panes.activeLeafId, o: OpenOpts = {}): void {
    // The layout moves under a still pointer: no card for a moment.
    this.hover.quiet(700);
    if (where === 'current') armRise();
    this.hover.intent.hide();
    const vault = o.vault ?? vaults.selectedID;
    const foreign = this.panes.isForeignVault(vault);
    if (where !== 'current') {
      this.nav?.settle(); // the split copies the history: up to date
      if (o.closeFx) this.explorer.fx = null;
      void this.panes.splitWith(where === 'vsplit' ? 'row' : 'col', id, leaf, false, foreign ? vault : null).then(() => {
        if (o.tab) this.panes.setLeafTab(this.panes.activeLeafId, o.tab);
      });
      return;
    }
    if (this.panes.multi && leaf !== this.panes.primaryLeaf && this.panes.state) {
      if (o.closeFx) this.explorer.fx = null;
      if (o.history !== false) this.nav?.leaving(leaf, vault, id, o.tab);
      this.panes.setLeafNote(leaf, id, foreign ? vault : null);
      if (o.tab) this.panes.setLeafTab(leaf, o.tab);
      return;
    }
    if (foreign) {
      // Another book's note in the primary pane: that book opens (the
      // primary always shows the open book's note).
      const b = vault ? books.bookForVault(vault) : null;
      if (!b) return this.flash(tS.toast.bookGone, 'warn');
      uiState.pendingNote = { vault: vault!, note: id, ...(o.tab ? { view: o.tab } : {}) };
      books.setActive(b.id);
      return;
    }
    if (o.history !== false) this.nav?.leaving(this.panes.primaryLeaf, vault, id, o.tab);
    // The primary pane: an app view (calendar) gives way to the note,
    // and the note view opens on the asked tab (else its default).
    this.panes.showNoteInPrimary(id, o.tab ?? null);
    if (this.edit.mode || this.edit.loading) this.edit.exit();
    if (o.history !== false) this.noteHistory.visit(id);
    if (editorSettings.value.openIn === 'editing') {
      if (o.closeFx) this.explorer.fx = null;
      void this.fill(this.edit.editNote(id));
      return;
    }
    // Never wait for the network inside a transition: a body the
    // explorer preview already fetched paints at once, anything else
    // shows the reader skeleton until it arrives.
    const vid = vaults.selectedID;
    const hit = vid ? peekNote(vid, id) : null;
    const seed = hit && !hit.stale ? hit.content : null;
    const update = async () => {
      // The book left while the transition waited (a sign-out).
      if (vaults.selectedID !== vid) return;
      if (o.closeFx) this.explorer.fx = null;
      void notes.select(id, seed);
      this.pane = 'note';
      await tick();
    };
    // A project card morphs into the issue note's header (data-morph):
    // the title element exists at once (the issue view or the skeleton).
    const run = this.fill(o.from && (seed || o.from.dataset.morph) ? sharedTransition('note-title', o.from, update) : withViewTransition(update));
    // A canvas / board that already took focus on mount keeps it, and so does
    // a layer opened while the transition ran (`Space u` right after ⏎).
    void run.then(() => { if (!this.cmd.modalOpen()) this.focusReader(); });
  }

  /** Follow an href found in the note at `fromPath`. */
  followLink(href: string, where: OpenWhere, fromPath: string, wiki = false, leaf: string = this.panes.activeLeafId): void {
    // A cross-book pane resolves its links in its own book.
    const t = classifyLink(this.notesFor(this.panes.leafVault(leaf)), fromPath, href, wiki);
    switch (t.kind) {
      case 'note':
        if (t.anchor && where === 'current' && t.note.id === this.leafNoteID(leaf)) {
          this.revealAnchor(t.note.id, t.anchor, leaf);
          return;
        }
        this.openIn(t.note.id, where, leaf, { vault: this.panes.leafVault(leaf) });
        if (t.anchor) this.revealAnchor(t.note.id, t.anchor, where === 'current' ? leaf : null);
        return;
      case 'external':
        linkFollowed(t.url, this.panes.leafVault(leaf));
        window.open(t.url, '_blank', 'noopener,noreferrer');
        return;
      case 'missing': this.offerCreate(t.path, fromPath, wiki, where, leaf); return;
      case 'unsafe': this.flash(tS.toast.unsafeLink, 'warn'); return;
      case 'anchor': return;
    }
  }

  /** A link to a missing note: the toast offers "Criar nota" — note.create
   *  on the executor, so the folder's rule names and fills it
   *  (SPEC-TEMPLATES §3). A bare wikilink name lands beside the note it
   *  was written in. */
  private offerCreate(target: string, fromPath: string, wiki: boolean, where: OpenWhere, leaf: string): void {
    const vid = this.panes.leafVault(leaf);
    const home = vid === vaults.selectedID;
    let p = target.split('|')[0].split('#')[0].trim().replace(/^\/+/, '').replace(/\.md$/i, '');
    if (!vid || !p || books.isReadOnly(vid) || /(^|\/)\.\.?(\/|$)/.test(p)) {
      this.flash(fmt(tS.toast.noNoteAt, { path: target }), 'warn');
      return;
    }
    if (wiki && !p.includes('/')) {
      const dir = dirOf(normalizePath(fromPath));
      if (dir) p = dir + '/' + p;
    }
    const path = p;
    toasts.push(fmt(tS.toast.noNoteAt, { path }), 'warn', 6000, {
      label: tS.toast.createNote,
      run: () =>
        void (async () => {
          const L = await import('../../lib/templates/templates.ts');
          try {
            const c = await L.createNote(vid, { path });
            if (home) await notes.refresh();
            else await foreignNotes.refresh(vid);
            const id = c.id ?? this.notesFor(vid).find((x) => x.path === c.path)?.id;
            if (id && (home ? vaults.selectedID === vid : this.panes.leafVault(leaf) === vid)) this.openIn(id, where, leaf, { vault: vid });
            this.flash(c.rule != null ? fmt(tS.toast.noteCreatedRule, { path: c.path, rule: c.rule || tS.toast.root }) : fmt(tS.toast.noteCreated, { path: c.path }));
          } catch (e) {
            this.flash(L.opMessage(e, tS.toast.createFailed), 'warn');
          }
        })(),
    });
  }

  /** Link clicks in rendered markdown: plain click = this pane,
   *  Cmd/Ctrl-click = vertical split, Shift-Cmd/Ctrl-click = horizontal.
   *  `[[…]]` (MarkdownView's wikilink form) routes as a wikilink. */
  routeClick(href: string, e: MouseEvent, fromPath: string, leaf: string): void {
    if (href.startsWith('#')) return;
    const where = whereFromClick(e, MAC);
    if (!where) return; // middle / Alt-click: the browser's
    e.preventDefault();
    this.hover.intent.hide();
    const wiki = href.startsWith('[[') && href.endsWith(']]');
    this.followLink(wiki ? href.slice(2, -2) : href, where, fromPath, wiki, leaf);
  }

  /** The note shown in pane `leaf`. */
  leafNoteID(leaf: string): string | null {
    if (this.panes.multi && leaf !== this.panes.primaryLeaf && this.panes.state) {
      return findLeaf(this.panes.state.root, leaf)?.note ?? null;
    }
    return notes.selectedID;
  }

  /**
   * Scroll to a heading / block (`Título`, `A#B`, `^id`, a slug) once the
   * note is on screen: the editor's line when it is being edited, else the
   * rendered element (SPEC-PARTE2 §14). Gives up quietly after ~2 s.
   */
  revealAnchor(noteID: string, subpath: string, leaf: string | null): void {
    let frames = 0;
    const tryOnce = () => {
      if (++frames > 120) return;
      if (this.leafNoteID(leaf ?? this.panes.activeLeafId) !== noteID && frames < 120) {
        requestAnimationFrame(tryOnce);
        return;
      }
      const view = this.edit.mode && notes.selectedID === noteID ? this.edit.editorRef?.editorView() : null;
      if (view && !(this.edit.splitOn && this.panes.activePane === 'split')) {
        const line = subpathLine(view.state.doc.toString(), subpath);
        if (line == null) return;
        this.edit.editorRef?.gotoLine(line + 1);
        void import('@codemirror/view').then(({ EditorView }) => {
          view.dispatch({ effects: EditorView.scrollIntoView(view.state.selection.main.head, { y: 'start', yMargin: 24 }) });
        });
        return;
      }
      const root = this.activeReaderRoot();
      const body = root?.querySelector<HTMLElement>('.md-body') ?? root;
      if (!body || !body.querySelector('.md-b')) {
        requestAnimationFrame(tryOnce);
        return;
      }
      revealInRendered(body, subpath);
    };
    requestAnimationFrame(tryOnce);
  }

  /** Open a relative note link from the open note (Live Preview
   *  Mod-click without a pane router). */
  openLinkedNote = (href: string): void => {
    this.followLink(href, 'current', this.leafPath(this.panes.primaryLeaf), false, this.panes.primaryLeaf);
  };

  /** Link clicks inside the primary pane's rendered markdown (reader,
   *  split preview). In-note `#` anchors are handled by MarkdownView. */
  onMdLink = (href: string, e: MouseEvent): void => {
    this.routeClick(href, e, this.leafPath(this.panes.primaryLeaf), this.panes.primaryLeaf);
  };

  /** The reader's link target for gf / K / Ctrl-w f: the focused link,
   *  else the hovered one, else the first link in view. */
  readerLinkTarget(root: HTMLElement | null = this.activeReaderRoot()): LinkAt | null {
    if (!root) return null;
    const a = document.activeElement;
    let el: Element | null = a instanceof HTMLAnchorElement && root.contains(a) ? a : null;
    const hovered = this.hover.lastEl;
    if (!el && hovered && root.contains(hovered)) el = hovered;
    if (!el) {
      const r = root.getBoundingClientRect();
      el = Array.from(root.querySelectorAll('.md-body a[href]')).find((x) => {
        const b = x.getBoundingClientRect();
        return b.bottom > r.top && b.top < r.bottom && (x.hasAttribute('data-wiki-link') || !(x.getAttribute('href') ?? '').startsWith('#'));
      }) ?? null;
    }
    const wl = el?.getAttribute('data-wiki-link');
    if (wl != null) return { href: wl, wiki: true, from: 0, to: 0 };
    const href = el?.getAttribute('href');
    return href ? { href, wiki: false, from: 0, to: 0 } : null;
  }

  activeReaderRoot(): HTMLElement | null {
    if (this.panes.activeIsSecondary) return this.panes.refs[this.panes.activeLeafId]?.element() ?? null;
    if (this.edit.mode && this.panes.activePane === 'split') return this.edit.splitRef?.previewElement() ?? null;
    return this.readerEl();
  }

  // ---- clipboard ------------------------------------------------------------

  async copyText(text: string, sel: string | undefined): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.flash(sel ? tS.toast.copiedSelection : tS.toast.copiedNoteText);
    } catch {
      this.flash(tS.toast.clipboardUnavailable, 'warn');
    }
  }

  async copyNoteText(): Promise<void> {
    const sel = window.getSelection?.()?.toString();
    await this.copyText(sel || notes.content?.body || '', sel);
  }

  async copyPreviewText(): Promise<void> {
    const sel = window.getSelection?.()?.toString();
    await this.copyText(sel || this.edit.session?.ytext.toString() || notes.content?.body || '', sel);
  }

  copyLinkTo(e: NoteEntry, fromPath: string): void {
    void import('../../lib/link-format.ts').then((m) => {
      const link = m.noteLink(editorSettings.value.linkFormat, notes.list, fromPath, { path: e.note.path || e.note.id + '.md', title: e.note.title ?? e.name });
      void navigator.clipboard?.writeText(link).then(() => this.flash(fmt(tS.toast.copied, { text: link })), () => this.flash(tS.toast.clipboardUnavailable, 'warn'));
    });
  }

  copyDeepLink(): void {
    const vid = vaults.selectedID;
    if (!vid) return;
    const url = window.location.origin + window.location.pathname + formatDeepLink({ vault: vid, note: notes.selectedID ?? undefined });
    void navigator.clipboard?.writeText(url).then(() => this.flash(tS.toast.copiedLink), () => this.flash(tS.toast.clipboardUnavailable, 'warn'));
  }

  /** Status-line path of what fills the stage. */
  fmtPath(): string {
    if (this.pane === 'note' && notes.selected) return normalizePath(notes.selected.path);
    return '/';
  }
}
