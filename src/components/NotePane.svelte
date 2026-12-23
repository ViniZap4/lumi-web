<script lang="ts">
  // A secondary pane of the split note area (SPEC-PARTE2 §3): one note,
  // its own reader / editor, independent of the main pane. The live
  // session comes from the shared pool, so two panes on one note edit
  // one Y.Doc. The main pane (the note the explorer previews) is still
  // rendered by the view; this component is every other leaf.
  import ReadOnlySeal from './books/ReadOnlySeal.svelte';
  import { kinds } from '../lib/kind-index.svelte.ts';
  import { lazyComponent as lazyNav } from '../views/vault/lazy.svelte.ts';
  const NavButtons = lazyNav(() => import('./NavButtons.svelte'));
  import { taskStatuses } from '../lib/task-statuses.svelte.ts';
  import { onDestroy, tick, untrack } from 'svelte';
  import type { PaneLeaf, SplitDir } from '../lib/pane-tree.ts';
  import { notes } from '../lib/notes.svelte.ts';
  import { offline } from '../lib/offline.svelte.ts';
  import { noteAccess } from '../lib/note-access.svelte.ts';
  import tS from '../lib/i18n/catalog/shell.ts';
  import { foreignNotes } from '../lib/foreign-notes.svelte.ts';
  import { setPaneNotes } from '../lib/pane-notes.ts';
  import { setTranscludeHost } from '../lib/transclusion/host.svelte.ts';
  import { crossBookTranscludeHost } from '../lib/transclusion/cross-book-host.ts';
  import { onFilesChanged } from '../lib/attachments/host.ts';
  import { books } from '../lib/books.svelte.ts';
  import { forgetNote, loadNote, peekNote } from '../lib/note-content.ts';
  import { renderBlocks, startsWithTitle, createDocRenderCache } from '../lib/markdown.ts';
  import { applyChanges, statusToast, taskStatusChanges, type StatusChange } from '../lib/task-status-edit.ts';
  import { dirOf } from '../lib/notetree.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { acquireEditorSession, bindingOf, editorPool, sessionOver, toggleTaskHeadless, editTableHeadless, editHeadless } from '../lib/editor-boot.ts';
  import { offerUndo } from '../lib/headless-undo.ts';
  import { applyTextEdits } from '../lib/text-diff.ts';
  import type { TableEditRequest } from '../lib/table-reader.ts';
  import { planEmbedPatch, type ParamPatch } from '../lib/embed-edit.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { focusPane } from '../lib/view-focus.ts';
  import { keyLabel } from '../lib/platform.ts';
  import { fmt } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/notes.ts';
  import te from '../lib/i18n/catalog/editorShell.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { resolveView, viewsFor, MARKDOWN_VIEW } from '../lib/note-views.ts';
  import type { TaskPlace } from '../lib/markdown.ts';
  import type { EditorSession } from '../lib/editor-session.svelte.ts';
  import type { ReaderLive } from '../lib/reader-live.svelte.ts';
  import { bookReaderLive } from '../lib/reader-live-book.ts';
  import type { PaneDir, WinCmd } from '../lib/pane-nav.ts';
  import type { LinkAt, OpenWhere } from '../lib/link-open.ts';
  import type { NoteContent } from '../lib/types.ts';
  import NoteLoadError from './NoteLoadError.svelte';
  import MarkdownView from './MarkdownView.svelte';
  import ConversationLine from './note/ConversationLine.svelte';
  import NoteMetaProps from './note/NoteMetaPropsLazy.svelte';
  import { hideCommentSection } from '../lib/comment-section.ts';
  import NoteViewHost from './NoteViewHost.svelte';
  import NoteIcon from './NoteIcon.svelte';
  import { noteIconKind } from '../lib/note-icons.ts';

  type NoteEditorComp = typeof import('./NoteEditor.svelte').default;

  interface Props {
    leaf: PaneLeaf;
    vaultID: string;
    /** A cross-book pane (SPEC-PARTE2 §3.1): the name of the note's book,
     *  shown as a chip in the pane header. null = the open book. */
    bookName?: string | null;
    active: boolean;
    /** Several panes on screen (closing returns to the others). */
    onfocus: () => void;
    onclose: () => void;
    /** Follow a link found in this note. */
    onfollow: (href: string, where: OpenWhere, fromPath: string, wiki?: boolean) => void;
    /** Link clicked in the rendered note (routing by modifiers). */
    onlink: (href: string, e: MouseEvent, fromPath: string) => void;
    onhover: (link: LinkAt, rect: { left: number; top: number; bottom: number }, fromPath: string) => void;
    onexplore: () => void;
    /** `:links convert [book]` from this pane's editor. */
    onlinks?: (arg: string) => void;
    onwin: (cmd: WinCmd, o: { link: LinkAt | null; arg?: string }) => void;
    onpane: (dir: PaneDir) => boolean;
    onpanepending: (p: boolean) => void;
    onvimstate: (s: { mode: string; pending: string | null; sub?: string | null }) => void;
    /** Reader / editor state for the legend and status bar. */
    onstate: (s: { editing: boolean; title: string }) => void;
    onview: (view: string | null) => void;
    /** The note view's tab changed (a project's Roadmap, …). */
    ontab?: (tab: string) => void;
    /** Open a book note here or in a split (project rows, issue cards). */
    onopennote?: (noteID: string, split: boolean, from?: HTMLElement | null) => void;
    onsplit?: (dir: SplitDir) => void;
    /** This pane fills the note area (tmux zoom). */
    zoomed?: boolean;
    /** Toggle zoom (button, double-click on the header). */
    onzoom?: () => void;
  }
  const p: Props = $props();

  let content = $state<NoteContent | null>(null);
  let stale = $state(false);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let scroller = $state<HTMLElement | null>(null);
  let root = $state<HTMLElement | null>(null);

  let session = $state<EditorSession | null>(null);
  let editing = $state(false);
  let editError = $state<string | null>(null);
  let NoteEditor = $state<NoteEditorComp | null>(null);
  let editorRef = $state<{ focus(): void; gotoLine(n: number): void; linkUnderCursor(): LinkAt | null } | null>(null);

  // The pane's book's notes: the open book's, or (cross-book pane) the
  // other book's list — links, titles and transclusions resolve there.
  const bookNotes = (): readonly import('../lib/types.ts').NoteSummary[] => (p.vaultID === notes.vaultID ? notes.list : foreignNotes.list(p.vaultID));
  setPaneNotes(bookNotes);
  // A cross-book pane renders with its book's task statuses (§3.1).
  // The header's kind icon and tone (SPEC-CORES-TIPOS §6).
  const paneKind = $derived.by(() => {
    void kinds.rev;
    return kinds.noteStyle(p.vaultID, { path, kind: meta?.kind }, content?.frontmatter);
  });
  const crossBook = untrack(() => p.vaultID !== notes.vaultID);
  const paneStatuses = crossBook ? () => taskStatuses.forRender(p.vaultID) : undefined;
  if (crossBook) {
    // A cross-book pane is keyed by its leaf AND book (NoteStage), so its
    // vault never changes under this component.
    const vid = untrack(() => p.vaultID);
    void taskStatuses.load(vid);
    const host = crossBookTranscludeHost(vid);
    setTranscludeHost(host);
    // That book's list or files changed: transclusions and missing file
    // chips re-run (the open book's host does this for its own panes).
    $effect(() => {
      void foreignNotes.list(vid).map((n) => n.id + (n.updated_at ?? '')).join('|');
      untrack(() => host.bump());
    });
    const offFiles = onFilesChanged((v) => {
      if (v === vid) host.bump();
    });
    onDestroy(() => {
      offFiles();
      host.dispose();
    });
  }
  const meta = $derived(bookNotes().find((n) => n.id === p.leaf.note) ?? null);
  // Hidden by a folder rule: no path and no title (the id may be title-derived).
  /** The server refuses it and nothing says why: not shown from here either. */
  const withheld = $derived(!meta && offline.withheldNotes(p.vaultID).includes(p.leaf.note));
  const lost = $derived(withheld || (!meta && noteAccess.isLost(p.vaultID, p.leaf.note)));
  const path = $derived(lost ? '' : (meta?.path ?? content?.path ?? ''));
  const title = $derived(lost ? t.pane.noAccess : (meta?.title ?? content?.id ?? p.leaf.note));
  const folder = $derived(path ? dirOf(path) : '');
  // Reading is live per keystroke (lib/reader-live.svelte.ts): the
  // note's Y.Text once synced, else the REST body. The editor brings
  // its own session, so the reader's ends while editing.
  let live = $state<ReaderLive<EditorSession> | null>(null);
  const isCanvas = $derived((content?.kind ?? meta?.kind) === 'canvas');
  const bound = $derived(bindingOf(p.vaultID));
  $effect(() => {
    const v = p.vaultID;
    const n = p.leaf.note;
    void bound; // a reader follows the book's account too
    if (editing || isCanvas || lost) return; // back in the list: a new one
    const l = untrack(() => bookReaderLive(v, n));
    live = l;
    return () => {
      l.dispose();
      if (live === l) live = null;
    };
  });
  const body = $derived((live && !editing && live.noteID === content?.id ? live.text : null) ?? content?.body ?? '');
  const docCache = createDocRenderCache();
  // The comments section shows as the conversation line (SPEC-QUADRO-VIVO §10.5).
  const shown = $derived(hideCommentSection(body, taskStatuses.heading(p.vaultID)));
  const me = $derived(books.usernameFor(p.vaultID));
  const blocks = $derived(content && taskStatuses.rev >= 0 ? renderBlocks(shown, paneStatuses ? { cache: docCache, taskStatuses: paneStatuses() } : { cache: docCache }) : []);
  const titleInBody = $derived(!!content && startsWithTitle(body, title));
  const match = $derived({ path, kind: content?.kind ?? meta?.kind ?? null, frontmatter: content?.frontmatter ?? null, body });
  const views = $derived(viewsFor(match));
  const view = $derived(resolveView(match, p.leaf.view));

  // Load (and reload when the note changes on the server).
  let seq = 0;
  $effect(() => {
    const id = p.leaf.note;
    const vid = p.vaultID;
    void meta?.updated_at;
    untrack(() => void load(vid, id));
  });

  async function load(vid: string, id: string): Promise<void> {
    const my = ++seq;
    const hit = peekNote(vid, id);
    if (hit) {
      content = hit.content;
      stale = hit.stale;
    } else if (content?.id !== id) {
      content = null;
    }
    loading = !content;
    error = null;
    try {
      const r = await loadNote(vid, id);
      if (my !== seq) return;
      content = r.content;
      stale = r.stale;
    } catch (e) {
      if (my !== seq) return;
      error = (e as Error).message;
    } finally {
      if (my === seq) loading = false;
    }
  }

  // Switching the pane's note leaves the editor of the old one.
  let lastNote = untrack(() => p.leaf.note);
  $effect(() => {
    const id = p.leaf.note;
    untrack(() => {
      if (id === lastNote) return;
      lastNote = id;
      // Also while the editor is still loading: `editing` alone (no
      // session yet) used to survive the switch, and every later
      // enterEdit() returned early — the pane was stuck out of edit.
      if (session || editing) exitEdit();
      scroller?.scrollTo?.({ top: 0 });
    });
  });

  $effect(() => {
    const st = { editing: editing && !!session, title };
    untrack(() => p.onstate(st));
  });

  onDestroy(() => {
    editSeq++;
    if (session) editorPool.release(session, { defer: true });
    session = null;
  });

  /** Line to put the cursor on when the Source editor mounts (canvas
   *  "Abrir Source" at a JSON error). */
  let sourceLine = $state<number | null>(null);
  function openSource(line?: number): void {
    sourceLine = line ?? null;
    p.onview(MARKDOWN_VIEW);
    void enterEdit().then(() => {
      if (line != null) editorRef?.gotoLine(line);
    });
  }

  // A read-only view whose note the server rebuilt (1012 mirror_rebuild),
  // a lineage conflict, or another account behind the book: rejoin with a
  // NEW empty session.
  $effect(() => {
    const s = session;
    if (!s || !sessionOver(s)) return;
    untrack(() => {
      exitEdit();
      if (bindingOf(s.vaultID)) void enterEdit();
    });
  });

  // Access lost under the editor, and the note is listed again: back to
  // reading. The list may still hold the row when the socket closes, so it
  // must have left first.
  let away = false;
  // What was read before goes, so coming back always asks the server.
  $effect(() => {
    if (!session?.accessLost) return;
    untrack(() => {
      seq++; // a read on its way is not kept either
      loading = false;
      content = null;
      forgetNote(p.vaultID, p.leaf.note);
    });
  });
  $effect(() => {
    const listed = !!meta;
    if (!session?.accessLost) away = false;
    else if (!listed) away = true;
    else if (away) untrack(() => leaveEdit(!!root?.contains(document.activeElement)));
  });

  /** Generation of the editor load: exitEdit / a note switch / unmount
   *  make a load in flight stale (its session is released, never kept). */
  let editSeq = 0;

  export async function enterEdit(): Promise<void> {
    if (session || editing) return;
    const my = ++editSeq;
    const note = p.leaf.note;
    editing = true;
    editError = null;
    try {
      const [mod, s] = await Promise.all([
        NoteEditor ? Promise.resolve(null) : import('./NoteEditor.svelte'),
        acquireEditorSession(p.vaultID, note),
      ]);
      if (mod) NoteEditor = mod.default;
      if (my !== editSeq || note !== p.leaf.note) {
        if (typeof s !== 'string') editorPool.release(s);
        return;
      }
      if (typeof s === 'string') {
        editError = s;
        editing = false;
        return;
      }
      session = s;
      await tick();
      editorRef?.focus();
    } catch (e) {
      if (my !== editSeq) return;
      editError = fmt(t.pane.editorLoadFailed, { error: (e as Error).message });
      editing = false;
    }
  }

  export function exitEdit(): void {
    leaveEdit(true);
  }

  /** `focus`: the reader takes it (never from another pane). */
  function leaveEdit(focus: boolean): void {
    editSeq++;
    sourceLine = null;
    const s = session;
    if (s && (s.editable || s.frozen) && !s.isDestroyed && !sessionOver(s) && content && content.id === s.noteID) {
      content = { ...content, body: s.ytext.toString() };
    }
    session = null;
    editing = false;
    editError = null;
    if (s) editorPool.release(s);
    if (s?.accessLost && !content && !loading) void load(p.vaultID, p.leaf.note);
    if (focus) void tick().then(() => scroller?.focus({ preventScroll: true }));
  }

  /** The live session this pane edits (promotion hand-off). */
  export function liveSession(): EditorSession | null {
    return session;
  }

  export function isEditing(): boolean {
    return editing;
  }

  export function element(): HTMLElement | null {
    return root;
  }

  export function focus(): void {
    if (editing && session && editorRef) editorRef.focus();
    else if (view !== MARKDOWN_VIEW) focusPane(root);
    else scroller?.focus({ preventScroll: true });
  }

  /** Scroll the reader (shell reader keys). */
  export function scroll(by: number | 'top' | 'bottom' | 'half' | '-half' | 'page' | '-page'): void {
    const el = scroller;
    if (!el) return;
    const h = el.clientHeight;
    const to = (top: number) => {
      if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: motionAllowed() ? 'smooth' : 'auto' });
      else el.scrollTop = top;
    };
    if (by === 'top') to(0);
    else if (by === 'bottom') to(el.scrollHeight);
    else if (by === 'half') to(el.scrollTop + h / 2);
    else if (by === '-half') to(el.scrollTop - h / 2);
    else if (by === 'page') to(el.scrollTop + h * 0.9);
    else if (by === '-page') to(el.scrollTop - h * 0.9);
    else el.scrollTop += by;
  }

  export function notePath(): string {
    return path;
  }

  /** `task.toggle` from the reading pane (SPEC-OPS §11): the executor,
   *  or a live session another pane holds; executor writes offer
   *  "Desfazer". */
  /** `Space t r` on a focused marker (SPEC-QUADRO-VIVO §9.3). */
  function recurTask(at: TaskPlace, box: HTMLElement): void {
    if (!content || books.isReadOnly(p.vaultID)) return;
    const before = body;
    const note = p.leaf.note;
    void import('../lib/task-actions.ts').then((A) =>
      A.readerRecurrence(p.vaultID, note, at, before, box, (text) => {
        if (content && content.id === note) content = { ...content, body: text };
      }, () => {
        if (content && content.id === note) content = { ...content, body: before };
      }),
    );
  }

  async function toggleTask(at: TaskPlace, change: StatusChange = { cycle: true }): Promise<void> {
    if (!content || books.isReadOnly(p.vaultID)) return;
    const before = body;
    const local = taskStatusChanges(before, at, change, taskStatuses.set(p.vaultID));
    if (!local) return void toasts.push(te.headless.taskGone, 'warn');
    if (!local.changes.length) return;
    const note = p.leaf.note;
    const vault = p.vaultID;
    const flipped = applyChanges(before, local.changes);
    const after = flipped[local.marker.box];
    content = { ...content, body: flipped };
    const r = await toggleTaskHeadless(vault, note, at, before, change);
    if (!content || content.id !== note) return;
    content = { ...content, body: 'error' in r ? before : r.text };
    if ('error' in r) return void toasts.push(r.error, 'warn');
    offerUndo(vault, r.changesetID, statusToast(after, taskStatuses.set(vault)), () => {
      if (content && content.id === note && content.body === r.text) content = { ...content, body: before };
    });
  }

  /** Grid edits from the reader (see NoteReader.editTableFromReader). */
  let tableWrites = 0;
  function editTable(req: TableEditRequest): void {
    if (!content || books.isReadOnly(p.vaultID)) return;
    const before = body;
    const note = p.leaf.note;
    content = { ...content, body: applyTextEdits(before, req.edits) };
    tableWrites++;
    void editTableHeadless(p.vaultID, note, req).then((r) => {
      tableWrites--;
      if (!content || content.id !== note || tableWrites > 0) return;
      content = { ...content, body: 'error' in r ? before : r.text };
    });
  }

  /** Embed size / alignment from this pane's reader (LFM 1.1 §3.14). */
  async function editEmbed(raw: string, occurrence: number, patch: ParamPatch): Promise<void> {
    if (!content || books.isReadOnly(p.vaultID)) return;
    const before = body;
    const ch = planEmbedPatch(before, raw, occurrence, patch);
    if (!ch) return;
    content = { ...content, body: before.slice(0, ch.from) + ch.insert + before.slice(ch.to) };
    const r = await editHeadless(p.vaultID, p.leaf.note, (text) => planEmbedPatch(text, raw, occurrence, patch), t.pane.mediaMissing);
    if (!content || content.id !== p.leaf.note) return;
    content = { ...content, body: 'error' in r ? before : r.text };
  }

  function setMode(m: 'live' | 'source'): void {
    editorSettings.update({ editMode: m });
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
  class="note-pane settle-soft"
  class:active={p.active}
  data-leaf={p.leaf.id}
  data-note-path={path}
  data-lumi-vault={crossBook ? p.vaultID : undefined}
  data-testid="note-pane"
  bind:this={root}
  onfocusin={p.onfocus}
  onpointerdown={p.onfocus}
  aria-label={fmt(t.pane.label, { title })}
>
  {#snippet paneBadges()}
    {#if p.bookName}
      <span class="book-chip" data-testid="pane-book-chip" title={fmt(t.pane.otherBook, { book: p.bookName })}>
        <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2v-9Zm0 9a2 2 0 0 1 2-2h7.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
        <span class="book-chip-name">{p.bookName}</span>
        {#if books.otherAccountOf(p.vaultID)}<span class="book-chip-acct" data-testid="pane-account">· {books.otherAccountOf(p.vaultID)}</span>{/if}
        <ReadOnlySeal vaultID={p.vaultID} size={10} />
      </span>
    {/if}
    {#if stale}<span class="pane-stale">{t.pane.offlineCopy}</span>{/if}
    {#if p.zoomed}<span class="zoom-badge" data-testid="zoom-badge">{t.pane.zoomed}</span>{/if}
  {/snippet}
  {#snippet paneTail()}
    <NavButtons.current leaf={p.leaf.id} />
    {#if p.onzoom}
      <button class="ui-btn ghost sm icon pane-zoom" class:on={p.zoomed} type="button" onclick={p.onzoom} aria-pressed={!!p.zoomed} aria-label={p.zoomed ? t.pane.unzoomPane : t.pane.zoomPane} title={fmt(t.pane.zoomTitle, { action: p.zoomed ? t.pane.unzoom : t.pane.zoom })} data-testid="pane-zoom">
        {#if p.zoomed}<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6.5 2.5v4h-4M9.5 13.5v-4h4M2.5 2.5l4 4M13.5 13.5l-4-4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>{:else}<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5 7 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>{/if}
      </button>
    {/if}
    <button class="ui-btn ghost sm icon pane-close" type="button" onclick={p.onclose} aria-label={t.pane.close} title={t.pane.closeTitle}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </button>
  {/snippet}
  <!-- Structured views (board, canvas) have their own header bar: in a
       pane it doubles as the pane header (badges, zoom, close at its
       end), so a split pane keeps ONE header row like the single-pane
       layout. -->
  {#snippet paneControls()}
    {@render paneBadges()}
    {@render paneTail()}
  {/snippet}
  {#if view === MARKDOWN_VIEW || !content}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="pane-bar" ondblclick={(e) => { if (!(e.target as Element).closest('button, input')) p.onzoom?.(); }}>
    {#if editing && session}
      <span class="conn-dot conn-{session.status}" title={fmt(t.pane.liveSync, { status: session.status })}></span>
    {/if}
    <span class="pane-title" title={path}>
      {#if folder}<span class="pane-folder">{folder} /</span>{/if}
      <span class="pane-kind"><NoteIcon kind={paneKind.icon} tone={paneKind.tone} dash={!!paneKind.unregistered} size={12} /></span>
      <span class="pane-name">{title}</span>
    </span>
    {@render paneBadges()}
    <span class="pane-actions">
      {#if views.length > 1 && view === MARKDOWN_VIEW}
        <span class="ui-seg pane-seg" role="group" aria-label={t.pane.view}>
          {#each views as v (v.id)}
            <button type="button" class:active={view === v.id} aria-pressed={view === v.id} onclick={() => { if (v.id !== MARKDOWN_VIEW && editing) exitEdit(); p.onview(v.id === views[0].id ? null : v.id); }}>{v.label}</button>
          {/each}
        </span>
      {/if}
      {#if view === MARKDOWN_VIEW}
        {#if editing && session}
          <span class="ui-seg pane-seg" role="group" aria-label={t.pane.editMode}>
            <button type="button" class:active={editorSettings.value.editMode === 'live'} aria-pressed={editorSettings.value.editMode === 'live'} onclick={() => setMode('live')}>{t.pane.live}</button>
            <button type="button" class:active={editorSettings.value.editMode === 'source'} aria-pressed={editorSettings.value.editMode === 'source'} onclick={() => setMode('source')}>{t.pane.source}</button>
          </span>
          {#if session.readOnly}<span class="ro-chip" data-testid="read-only-live" title={t.pane.readOnlyTitle}>{t.pane.readOnly}</span>{/if}
          <button class="ui-btn sm pane-btn" type="button" onclick={exitEdit} title={fmt(t.pane.doneTitle, { key: keyLabel('⌘E') })}>{t.pane.done}</button>
        {:else}
          <button class="ui-btn sm pane-btn" type="button" onclick={() => void enterEdit()} disabled={!content} title={books.isReadOnly(p.vaultID) ? t.pane.watchLiveTitle : t.pane.editTitle}>{books.isReadOnly(p.vaultID) ? t.pane.watchLive : t.pane.edit}</button>
        {/if}
      {/if}
      {@render paneTail()}
    </span>
  </header>
  {/if}

  {#if editError}<div class="pane-error" role="alert">{editError}</div>{/if}
  {#if editing && session?.lastError}<div class="pane-error" role="alert" data-testid="session-error">{session.lastError}</div>{/if}

  {#if view !== MARKDOWN_VIEW && content}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="pane-view" ondblclick={(e) => { const t = e.target as Element; if (t.closest('.cv-bar, .kb-bar') && !t.closest('button, input, textarea')) p.onzoom?.(); }}>
      <NoteViewHost
        {view}
        vaultID={p.vaultID}
        noteID={p.leaf.note}
        notePath={path}
        {body}
        active={p.active}
        openLink={(href, where) => p.onfollow(href, where, path)}
        acquireSession={() => acquireEditorSession(p.vaultID, p.leaf.note)}
        releaseSession={(s) => editorPool.release(s)}
        {title}
        onsource={(o) => openSource(o?.line)}
        onlink={(href, e) => p.onlink(href, e, path)}
        {paneControls}
        tab={p.leaf.tab ?? null}
        ontab={p.ontab}
        opennote={p.onopennote}
      />
    </div>
  {:else if editing && session && NoteEditor && (session.editable || session.frozen) && !(session.emptyAtSync && body !== '')}
    {#if content && editorSettings.value.editMode === 'live'}<div class="pane-props">{@render noteMeta()}</div>{/if}
    <div class="pane-editor">
      <NoteEditor
        bind:this={editorRef}
        {session}
        initialLine={sourceLine}
        settings={editorSettings.value}
        onexit={exitEdit}
        onquit={p.onclose}
        onopensettings={() => {}}
        ontogglemode={() => editorSettings.toggleEditMode()}
        notes={bookNotes}
        taskStatuses={paneStatuses}
        notePath={() => path}
        onfollow={(l, where) => p.onfollow(l.href, where, path, l.wiki)}
        onhover={(l, r) => p.onhover(l, r, path)}
        onexplore={p.onexplore}
        onlinks={p.onlinks}
        onwin={p.onwin}
        onvimstate={p.onvimstate}
        onpane={p.onpane}
        onpanepending={p.onpanepending}
        onfocus={p.onfocus}
      />
    </div>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="pane-scroll" bind:this={scroller} tabindex="0" data-pane-reader>
      {#if editing}
        <div class="pane-note">{session?.stopped ? t.pane.liveUnavailable : t.pane.connecting}</div>
      {/if}
      {#if loading && !content}
        <div class="pane-skel" aria-busy="true" aria-label={t.pane.loading}><span class="skeleton t"></span><span class="skeleton"></span><span class="skeleton"></span><span class="skeleton short"></span></div>
      {:else if error}
        <NoteLoadError detail={error} retry={() => { scroller?.focus(); void load(p.vaultID, p.leaf.note); }} />
      {:else if session?.accessLost}
        <div class="pane-error" role="alert">{session.lastError}</div>
      {:else if lost}
        <!-- A folder rule hid the note (SPEC-ENTERPRISE §8.8): no text, no title. -->
        <div class="pane-error" role="alert" data-testid="pane-access-lost">{withheld ? te.headless.withheld : tS.toast.noteHidden}</div>
      {:else if content}
        <article class="rendered lumi-prose" data-prose={editorSettings.value.proseFont}>
          {#if !titleInBody}<h1 class="rendered-title">{title}</h1>{/if}
          {@render noteMeta()}
          <MarkdownView {blocks} statusSet={crossBook ? taskStatuses.set(p.vaultID) : null} onlink={(href, e) => p.onlink(href, e, path)} ontoggletask={editing || books.isReadOnly(p.vaultID) ? undefined : (at, c) => void toggleTask(at, c)} ontaskrecurrence={editing || books.isReadOnly(p.vaultID) ? undefined : recurTask} source={shown} ontableedit={editing || books.isReadOnly(p.vaultID) ? undefined : editTable} onembededit={editing || books.isReadOnly(p.vaultID) ? undefined : (raw, occ, patch) => void editEmbed(raw, occ, patch)} />
        </article>
      {/if}
    </div>
  {/if}
  {#if view === MARKDOWN_VIEW && content && !isCanvas}
    {#key p.leaf.note}
      <ConversationLine vaultID={p.vaultID} noteID={p.leaf.note} {body} ytext={editing ? (session?.ytext ?? null) : null} {me} readOnly={books.isReadOnly(p.vaultID)} scroller={editing ? null : scroller} onlink={(href, e) => p.onlink(href, e, path)} onchanged={() => void load(p.vaultID, p.leaf.note)} />
    {/key}
  {/if}
</section>

{#snippet noteMeta()}
  {#key p.leaf.note}
    <NoteMetaProps vaultID={p.vaultID} noteID={p.leaf.note} frontmatter={content?.frontmatter} readOnly={books.isReadOnly(p.vaultID)} notePaths={bookNotes().map((n) => n.path)} onchanged={() => void load(p.vaultID, p.leaf.note)} />
  {/key}
{/snippet}

<style>
  .book-chip {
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
  .book-chip-acct { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--ink-3); }
  .book-chip-name { overflow: hidden; text-overflow: ellipsis; }
  .note-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    position: relative;
    background: var(--color-background);
  }
  .pane-bar {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    height: 32px;
    padding: 0 var(--sp-1) 0 var(--sp-3);
    border-bottom: 1px solid var(--hairline-soft);
    background: color-mix(in oklch, var(--surface-1) 40%, var(--surface-0));
    font-size: var(--text-xs);
    color: var(--ink-3);
    user-select: none;
  }
  .zoom-badge {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 18px;
    padding: 0 7px;
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    animation: badge-in var(--spring-bouncy-ms) var(--spring-bouncy) both;
  }
  .zoom-badge::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: currentColor; box-shadow: 0 0 6px currentColor; }
  @keyframes badge-in { from { opacity: 0; transform: scale(0.7); } }
  .pane-zoom { color: var(--ink-3); }
  .pane-zoom:hover { color: var(--color-text); }
  /* The editing pane's mode edge (same as the primary pane's). */
  .pane-props { padding: 6px 16px 0; flex: none; }
  .pane-editor { position: relative; }
  .note-pane.active .pane-editor::after {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 2px;
    background-color: var(--mode, var(--color-primary));
    -webkit-mask-image: linear-gradient(to bottom, black, transparent 75%);
    mask-image: linear-gradient(to bottom, black, transparent 75%);
    opacity: 0.85;
    pointer-events: none;
    transition: background-color var(--dur-fade) var(--ease);
  }
  .pane-title { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pane-folder { margin-right: 4px; color: var(--ink-4); }
  .pane-name { color: var(--color-text); font-weight: 600; font-size: var(--text-sm); }
  .note-pane:not(.active) .pane-name { font-weight: 550; color: var(--ink-2); }
  .pane-name { transition: color var(--dur-fade) var(--ease); }
  .pane-stale { color: var(--color-warning); }
  .pane-actions { flex: none; display: inline-flex; align-items: center; gap: 4px; }
  .pane-seg button { height: 20px; padding: 0 8px; }
  .pane-btn { height: 22px; }
  .pane-close { color: var(--ink-3); }
  .pane-close:hover { color: var(--color-text); }
  .pane-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: var(--sp-3) clamp(14px, 3%, 32px) var(--sp-7);
    outline: none;
  }
  .pane-editor, .pane-view { flex: 1; min-height: 0; display: flex; overflow: hidden; }
  .pane-view > :global(*) { flex: 1; min-width: 0; }
  .rendered { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; padding-bottom: 12vh; }
  .rendered-title {
    margin: 0 0 0.6em;
    font-size: 1.85em;
    line-height: 1.12;
    font-weight: 720;
    letter-spacing: -0.028em;
    color: var(--md-heading);
    text-wrap: balance;
  }
  .pane-skel { display: flex; flex-direction: column; gap: 12px; max-width: var(--md-measure); margin: var(--sp-6) auto; padding: 0 var(--sp-4); }
  .pane-skel .skeleton { height: 11px; }
  .pane-skel .skeleton.t { height: 22px; width: 55%; margin-bottom: 8px; }
  .pane-skel .skeleton.short { width: 62%; }
  .pane-note, .pane-error {
    display: flex;
    gap: var(--sp-2);
    align-items: center;
    justify-content: center;
    padding: var(--sp-3) var(--sp-4);
    font-size: var(--text-sm);
    color: var(--color-text-dim);
  }
  .pane-error { color: var(--color-error); }
  .conn-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--color-text-dim); }
  .conn-connected { background: var(--color-accent); box-shadow: 0 0 8px color-mix(in oklch, var(--color-accent) 50%, transparent); }
  .conn-connecting { background: var(--color-warning); }
  .conn-disconnected { background: var(--color-error); }
  .spinner {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid var(--hairline);
    border-top-color: var(--color-primary);
    animation: np-spin 0.7s linear infinite;
  }
  @keyframes np-spin { to { transform: rotate(360deg); } }
</style>
