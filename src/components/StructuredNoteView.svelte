<script lang="ts">
  // Host for the structured note views (kanban board, canvas). A note
  // pane renders this instead of the markdown reader when
  // `noteViewKind(note) !== 'markdown'` (lib/note-kind.ts).
  //
  // Joins the note's live session (same join rules as the editor: empty
  // doc, read-only REST preview until the first SyncStep2, offline
  // replica + lineage gate via editor-boot) and hands the board/canvas a
  // LiveText. In a pane the session comes from the shared pool
  // (`acquireSession` / `releaseSession`, lib/editor-boot.ts), so a board
  // and its Source editor in another pane edit one Y.Doc; standalone it
  // owns one. The Yjs and view chunks are lazy-loaded.
  import { untrack, type Component, type Snippet } from 'svelte';
  import type { NoteViewKind } from '../lib/note-kind.ts';
  import { memoryLiveText, type LiveText } from '../lib/live-text.ts';
  import { bindingOf, editorPool, planSession, startSession, loadEditorSession, sessionOver } from '../lib/editor-boot.ts';
  import type { EditorSession } from '../lib/editor-session.svelte.ts';
  import { sync } from '../lib/sync.svelte.ts';
  import { notes } from '../lib/notes.svelte.ts';
  import { foreignNotes } from '../lib/foreign-notes.svelte.ts';
  import { getNoteContent, ops as runOps } from '../lib/api.ts';
  import { ApiError } from '../lib/types.ts';
  import { normalizePath } from '../lib/notetree.ts';
  import { paced } from '../lib/pace.ts';
  import type { CanvasNoteRef } from '../lib/canvas/canvas.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { noteLink } from '../lib/link-format.ts';
  import { openingStructuredMode, structuredFocus, type StructuredMode } from '../lib/structured-mode.svelte.ts';
  import { projectOfBoard } from '../lib/projects/issue-fields.ts';
  import { fmt, plural, locale } from '../lib/i18n/core.svelte.ts';
  import tn from '../lib/i18n/catalog/notes.ts';

  interface Props {
    vaultID: string;
    noteID: string;
    kind: Exclude<NoteViewKind, 'markdown'>;
    /** REST body (read-only preview until live). */
    body: string;
    title?: string;
    /** No live session (e.g. viewer role): render read-only. */
    readonly?: boolean;
    /** Board ↔ Source / Canvas ↔ Source: open the markdown/JSON editor. */
    onsource?: (o?: { line?: number }) => void;
    /** Open a vault file (canvas file node). `split` asks for a split pane. */
    onopenfile?: (path: string, opts: { split: boolean }) => void;
    onlink?: (href: string, e: MouseEvent) => void;
    /** Shared session pool (panes). Absent → this view owns a session. */
    acquireSession?: () => Promise<EditorSession | string>;
    releaseSession?: (s: EditorSession) => void;
    /** Pane controls rendered at the end of the view's header bar. */
    paneControls?: Snippet;
    /** Open a book note by id here or beside (project boards: issues). */
    onopennote?: (noteID: string, split: boolean, from?: HTMLElement | null) => void;
  }
  let { vaultID, noteID, kind, body, title = '', readonly = false, onsource, onopenfile, onlink, acquireSession, releaseSession, paneControls, onopennote }: Props = $props();

  // The note's book's list: the open book's, or a cross-book pane's
  // (SPEC-PARTE2 §3.1) — boards, canvases and links resolve there.
  const bookList = $derived(foreignNotes.list(vaultID));

  // ---- project boards (projects v2 §2) -------------------------------------
  const boardPath = $derived(bookList.find((x) => x.id === noteID)?.path ?? '');
  const projKey = $derived.by(() => {
    if (kind !== 'kanban' || !boardPath) return '';
    const pi = projectOfBoard(boardPath, bookList);
    return pi ? `${pi.kind}\u0001${pi.project}\u0001${boardPath}` : '';
  });
  let project = $state<import('../lib/projects/board-project.svelte.ts').ProjectBoardModel | null>(null);
  let Bar = $state<Component<any> | null>(null);
  $effect(() => {
    const k = projKey;
    project = null;
    if (!k) return;
    const [pk, pp, bp] = k.split('\u0001');
    let alive = true;
    let m: { destroy(): void } | null = null;
    void Promise.all([import('../lib/projects/board-project.svelte.ts'), import('./projects/ProjectBoardBar.svelte')]).then(([mod, bar]) => {
      if (!alive) return;
      const model = new mod.ProjectBoardModel(untrack(() => vaultID), bp, pp, pk as 'backlog' | 'sprint');
      m = model;
      Bar = bar.default as Component<any>;
      project = model;
      void model.load();
    });
    return () => {
      alive = false;
      m?.destroy();
    };
  });
  // Any note of the book changed (an issue's frontmatter, a collaborator): re-read.
  const reread = paced(() => void project?.load());
  $effect(() => reread.stop);
  $effect(() => {
    void bookList.map((n) => n.updated_at).join('|');
    if (untrack(() => project)) reread.ask();
  });
  function openIssue(path: string, split: boolean, from?: HTMLElement | null): void {
    const id = bookList.find((x) => x.path === path)?.id;
    if (!id) return;
    if (onopennote) onopennote(id, split, from);
    else onopenfile?.(path, { split });
  }
  function openProject(): void {
    const p = project?.projectPath;
    const id = p ? bookList.find((x) => x.path === p)?.id : null;
    if (id && onopennote) onopennote(id, false);
    else if (p) onopenfile?.(p, { split: false });
  }

  // svelte-ignore state_referenced_locally
  const preview = memoryLiveText(body, false);

  // Reading | Edit | Source (SPEC-PARTE2 §5a): opens in Reading unless
  // "open notes in" is set to editing, or the note was just created
  // (explorer `a name.canvas`). Source is `onsource`.
  // svelte-ignore state_referenced_locally
  let mode = $state<StructuredMode>(openingStructuredMode(vaultID, noteID, editorSettings.value.openIn));
  const focusOwner = {};
  function setMode(m: StructuredMode): void {
    mode = m;
    if (hasFocus) claim();
  }
  let hasFocus = false;
  function claim(): void {
    hasFocus = true;
    structuredFocus.claim(focusOwner, { kind, mode, set: setMode, source: onsource });
  }
  function onfocusout(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null;
    if (next && (e.currentTarget as HTMLElement).contains(next)) return;
    hasFocus = false;
    structuredFocus.blur(focusOwner);
  }
  $effect(() => () => structuredFocus.release(focusOwner));
  let live = $state<LiveText | null>(null);
  let session = $state<EditorSession | null>(null);
  let error = $state<string | null>(null);
  let View = $state<Component<any> | null>(null);

  // Keep the read-only preview in step with REST refreshes until live.
  $effect(() => {
    const b = body;
    untrack(() => {
      if (!live && b !== preview.read()) preview.remote([{ from: 0, to: preview.read().length, insert: b }]);
    });
  });

  // Bumped to rejoin with a NEW session (read-only view rebuilt by the
  // server: 1012 mirror_rebuild).
  const bound = $derived(bindingOf(vaultID));
  let generation = $state(0);
  $effect(() => {
    if (session && sessionOver(session)) untrack(() => generation++);
  });

  $effect(() => {
    const v = vaultID;
    const n = noteID;
    const k = kind;
    void generation;
    void bound; // the account behind the book: a new one, or a new sign-in
    let cancelled = false;
    let pooled = false;
    let mine: EditorSession | null = null;
    error = null;
    void (async () => {
      try {
        const viewP = k === 'kanban' ? import('./kanban/KanbanBoard.svelte') : import('./canvas/CanvasView.svelte');
        const [mod] = await Promise.all([viewP]);
        if (cancelled) return;
        View = mod.default as Component<any>;
        if (readonly) return;
        const ymod = await import('../lib/live-text-y.ts');
        if (acquireSession) {
          const got = await acquireSession();
          if (cancelled) {
            if (typeof got !== 'string') releaseSession?.(got);
            return;
          }
          if (typeof got === 'string') {
            error = got;
            return;
          }
          pooled = true;
          mine = got;
          session = mine;
        } else {
          const Ctor = await loadEditorSession();
          const plan = await planSession(v, n);
          if (cancelled) return;
          if (typeof plan === 'string') {
            error = plan;
            return;
          }
          mine = editorPool.adopt(startSession(Ctor, plan));
          session = mine;
          sync.setEditor(v, mine);
        }
        const s = mine;
        live = ymod.yLiveText(s.ytext, { undoManager: s.undoManager, editable: () => s.editable && !s.stopped && !s.lineageConflict && !s.readOnly });
      } catch (e) {
        if (!cancelled) error = fmt(k === 'kanban' ? tn.structured.loadBoardFailed : tn.structured.loadCanvasFailed, { error: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
      if (mine) {
        const s = mine;
        // No notes.applyLocalBody here: teardown also runs while the
        // shell is switching notes, and the next select refetches.
        if (pooled) releaseSession?.(s);
        else {
          // Held by the pool while it has text only this tab knows.
          editorPool.release(s);
          // Only clear the shell's editor slot if it is still ours.
          if (sync.editor?.session === s) sync.setEditor(v, null);
        }
      }
      live = null;
      session = null;
    };
  });

  const editableLive = $derived(!!session && (session.editable || session.frozen) && !(session.emptyAtSync && body !== ''));
  const doc = $derived(live && editableLive ? live : preview);
  // Who is here, for the view's presence (lib/live-presence.ts).
  const provider = $derived(live ? (session?.provider ?? null) : null);
  const status = $derived.by(() => {
    const st = tn.structured.status;
    if (readonly) return st.readOnly;
    if (error) return null;
    const s = session;
    if (!s) return st.loading;
    if (s.lineageConflict) return st.conflict;
    if (s.stopped) return st.stopped;
    if (s.readOnly) return s.editable ? st.readOnlyLive : st.connectingReadOnly;
    if (!s.editable) return st.connectingReadOnly;
    if (s.status !== 'connected') return st.offline;
    return s.peers.length ? plural(st.editing, s.peers.length + 1) : null;
  });

  // Canvas: notes for the picker and file previews.
  const noteRefs = $derived<CanvasNoteRef[]>(
    bookList.filter((n) => !/\.canvas$/i.test(n.path)).map((n) => ({ path: normalizePath(n.path || n.id + '.md'), title: n.title })),
  );
  function findByPath(path: string) {
    const want = normalizePath(path);
    const norm = (p: string) => normalizePath(p);
    return bookList.find((n) => norm(n.path) === want) ?? bookList.find((n) => norm(n.path).toLowerCase() === want.toLowerCase()) ?? null;
  }
  async function loadNote(path: string): Promise<string | null> {
    const n = findByPath(path);
    if (!n) return null;
    try {
      return (await getNoteContent(vaultID, n.id)).body ?? '';
    } catch {
      return null;
    }
  }
  // Kanban: WIP limits live in the frontmatter (`lumi-wip`, SPEC-OPS
  // §7.4), outside the CRDT, so `lane.setWip` runs on the executor and
  // the limits are re-read from the note's content.
  let frontmatter = $state<Record<string, unknown> | null>(null);
  async function refreshFrontmatter(v: string, n: string): Promise<void> {
    try {
      const c = await getNoteContent(v, n);
      if (v === vaultID && n === noteID) frontmatter = c.frontmatter ?? null;
    } catch {
      /* offline: no limits shown */
    }
  }
  $effect(() => {
    if (kind !== 'kanban' || readonly) return;
    void refreshFrontmatter(vaultID, noteID);
  });
  const wip = $derived.by((): Record<string, number> => {
    const m = frontmatter?.['lumi-wip'];
    const out: Record<string, number> = {};
    if (m && typeof m === 'object') for (const [k, v] of Object.entries(m as Record<string, unknown>)) if (typeof v === 'number') out[k] = Math.trunc(v);
    return out;
  });
  function opError(e: unknown, fallback: string): string {
    return e instanceof ApiError ? ((locale() === 'pt-BR' ? e.body?.message_pt : null) ?? e.message) : fallback;
  }
  async function setWip(lane: string, limit: number | null): Promise<string | null> {
    const v = vaultID;
    const n = noteID;
    try {
      const r = await runOps(v, [{ op: 'lane.setWip', note: n, args: { lane: { title: lane }, limit } }]);
      const res = r.results[0];
      if (res && !res.ok) return (locale() === 'pt-BR' ? res.error?.message_pt : null) ?? tn.structured.wipFailed;
      await refreshFrontmatter(v, n);
      return null;
    } catch (e) {
      return opError(e, tn.structured.wipOffline);
    }
  }
  /** `card.promote` (multi-note): the executor creates the note and
   *  rewrites the card; the rewrite reaches this board through the CRDT. */
  async function promoteCard(card: { lane: number; index: number; text: string }): Promise<string | null> {
    const { liveCardAddr } = await import('../lib/ops/board.ts');
    const addr = live ? liveCardAddr(live.read(), card.lane, card.index) : null;
    const path = bookList.find((x) => x.id === noteID)?.path;
    if (!addr || !path) return tn.structured.cardChanged;
    const { at: _at, ...wire } = addr;
    // Template choice (SPEC-TEMPLATES §4.6): "Padrão da pasta" = the rule.
    const { chooseTemplate } = await import('../lib/templates/chooser.ts');
    const tpl = await chooseTemplate(tn.structured.promoteTitle);
    if (tpl === undefined) return null;
    try {
      const r = await runOps(vaultID, [{ op: 'card.promote', args: { board: path, card: wire, ...(tpl ? { template: tpl.path } : {}) } }], { linkStyle: editorSettings.value.linkFormat });
      const res = r.results[0];
      return res && !res.ok ? ((locale() === 'pt-BR' ? res.error?.message_pt : null) ?? tn.structured.promoteFailed) : null;
    } catch (e) {
      return opError(e, tn.structured.promoteOffline);
    }
  }

  /** A link to note `id` written in this note (links contract §2). */
  function linkFor(id: string): string | null {
    const to = bookList.find((x) => x.id === id);
    const self = bookList.find((x) => x.id === noteID);
    if (!to || !self) return null;
    return noteLink(editorSettings.value.linkFormat, bookList, self.path, { path: to.path || to.id + '.md', title: to.title });
  }

  function openFile(path: string, opts: { split: boolean }): void {
    if (onopenfile) return onopenfile(path, opts);
    const n = findByPath(path.replace(/#.*$/, ''));
    if (n && notes.vaultID === vaultID) void notes.select(n.id);
  }
</script>

<div class="snv" data-kind={kind} data-mode={mode} data-testid="structured-note" onfocusin={claim} {onfocusout}>
  {#if error}<div class="error snv-error" data-testid="structured-error">{error}</div>{/if}
  {#if session?.lastError}<div class="error snv-error">{session.lastError}</div>{/if}
  {#if session?.editable && session.emptyAtSync && body !== ''}
    <div class="error snv-error" data-testid="structured-uninitialised">
      {kind === 'kanban' ? tn.structured.noStateBoard : tn.structured.noStateCanvas}
      <button class="ui-btn sm" type="button" onclick={() => session?.initialiseFromFile(body)}>{tn.structured.loadFile}</button>
    </div>
  {/if}
  {#if View}
    {#if kind === 'kanban'}
      {#if project && Bar}<Bar {project} boardName={title || boardPath.split('/').pop()?.replace(/\.md$/, '')} onopen={openProject} />{/if}
      <View {provider} {vaultID} {project} flow={kind === "kanban" ? frontmatter?.["lumi-flow"] ?? null : null} onissue={openIssue} onproject={openProject} {doc} {title} {onsource} {onlink} {status} {mode} onmode={setMode} {paneControls} {wip} onwip={readonly ? undefined : setWip} onpromote={readonly || !live ? undefined : promoteCard} {boardPath} bookNotes={bookList} {linkFor} />
    {:else}
      <View {provider} {doc} {title} {onsource} {onlink} {status} {mode} onmode={setMode} {paneControls} canEdit={!readonly} memoKey={`${vaultID}/${noteID}`} notes={noteRefs} {loadNote} onopenfile={openFile} {linkFor} />
    {/if}
  {:else}
    <div class="placeholder"><span class="spinner" aria-hidden="true"></span>{tn.pane.loading}</div>
  {/if}
</div>

<style>
  .snv { display: flex; flex-direction: column; height: 100%; min-height: 0; flex: 1; }
  .snv > :global(:last-child) { flex: 1; min-height: 0; }
  .snv-error { margin: 8px 16px; }
</style>
