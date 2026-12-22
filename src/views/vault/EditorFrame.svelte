<script lang="ts">
  // The primary pane while editing: a slim note bar (live status, title,
  // peers, view modes, split, Done) over the editor — or its read-only
  // preview until the server's SyncStep2 arrives.
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { keyLabel } from '../../lib/platform.ts';
  import { renderBlocks, createDocRenderCache, type TaskPlace } from '../../lib/markdown.ts';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { followTask, taskStatusChanges, type StatusChange } from '../../lib/task-status-edit.ts';
  import { planEmbedPatch, type ParamPatch } from '../../lib/embed-edit.ts';
  import { MARKDOWN_VIEW } from '../../lib/note-views.ts';
  import type { EditorSession } from '../../lib/editor-session.svelte.ts';
  import MarkdownView from '../../components/MarkdownView.svelte';
  import ConversationLine from '../../components/note/ConversationLine.svelte';
  import NoteMetaProps from '../../components/note/NoteMetaPropsLazy.svelte';
  import SourceSplit from '../../components/SourceSplit.svelte';
  import ZoomBadge from './ZoomBadge.svelte';
  import ZoomButton from './ZoomButton.svelte';
  import type { NoteEditorComp } from './edit.svelte.ts';
  import { useWorkspace } from './context.ts';
  import { portal } from '../../lib/portal.ts';
  import { TOPBAR_NOTE_SLOT } from './topbar-slot.ts';
  import t from '../../lib/i18n/catalog/shell.ts';
  import te from '../../lib/i18n/catalog/editorShell.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const { session, NoteEditor }: { session: EditorSession; NoteEditor: NoteEditorComp } = $props();
  const me = $derived(books.usernameFor(session.vaultID));

  const ws = useWorkspace();
  const { panes: pn, edit: ed, cmd } = ws;

  // Per-document cache: a one-block edit re-lexes and re-renders that
  // block only (lib/markdown.ts DocRenderCache).
  const docCache = createDocRenderCache();
  const previewBlocks = $derived(notes.content && taskStatuses.rev >= 0 ? renderBlocks(notes.content.body ?? '', { cache: docCache }) : []);
  const ownsEdge = $derived(!pn.multi || pn.activeLeafId === pn.primaryLeaf);

  /** Split preview: the editor owns the doc — plan `task.toggle` (lib/ops,
   *  lazy) and dispatch its edits through CodeMirror (y-codemirror turns
   *  them into ranged Y.Text ops; one undo unit). A task the planners do
   *  not see (inside a quote) keeps the 1-char change. */
  async function toggleTaskInEditor(at: TaskPlace, change: StatusChange = { cycle: true }, drawn: string): Promise<void> {
    const { taskStatusEditsAt } = await import('../../lib/ops/tasks.ts');
    const v = ed.editorRef?.editorView();
    if (!v) return;
    const text = v.state.doc.toString();
    const vid = vaults.selectedID;
    const place = followTask(drawn, text, at);
    const local = place && taskStatusChanges(text, place, change, taskStatuses.set(vid));
    if (!local) return ws.flash(te.headless.taskGone, 'warn');
    const changes = taskStatusEditsAt(text, local.marker.box, change, { task_statuses: taskStatuses.ctx(vid) }) ?? local.changes;
    if (changes.length) v.dispatch({ changes, userEvent: 'input.toggle-task' });
  }

  /** Split preview embed toolbar: one ranged change of the parameter
   *  run through CodeMirror (one transaction, one undo step). */
  function editEmbedInEditor(raw: string, occurrence: number, patch: ParamPatch): void {
    const v = ed.editorRef?.editorView();
    if (!v) return;
    const ch = planEmbedPatch(v.state.doc.toString(), raw, occurrence, patch);
    if (ch) v.dispatch({ changes: ch, userEvent: 'input.embed' });
  }

  function zoomOnDblClick(e: MouseEvent): void {
    if (pn.multi && !(e.target as Element).closest('button, input')) pn.toggleZoom(pn.primaryLeaf);
  }
</script>

<div class="editor-frame" class:split={ed.splitOn} class:mode-edge={ownsEdge}>
  {#if cmd.eff.vim && ownsEdge}
    <!-- Mode change (motion v2): the new mode's colour sweeps down
         the editor's edge (one compositor layer, restarts per mode). -->
    {#key ed.vimState.mode}<span class="mode-sweep" aria-hidden="true"></span>{/key}
  {/if}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="note-bar" data-testid="note-bar" ondblclick={zoomOnDblClick} use:portal={pn.multi ? null : TOPBAR_NOTE_SLOT}>
    <div class="nb-lead">
      {#if pn.zoomed === pn.primaryLeaf}<ZoomBadge />{/if}
      <span class="conn-dot conn-{session.status}" data-testid="conn-status" title={fmt(t.editor.liveSync, { status: t.editor.conn[session.status] ?? session.status })}>{t.editor.conn[session.status] ?? session.status}</span>
      {#if ws.noteCrumbs.length > 0}
        <span class="nb-crumbs" aria-hidden="true">{ws.noteCrumbs.join(' / ')}<span class="nb-sep">/</span></span>
      {/if}
      <button type="button" class="nb-title" data-vt-target="note-title" onclick={ws.explorer.beginRename} title={t.editor.renameMove}>{notes.selected?.title}</button>
      {#if session.peers.length > 0}
        <span class="peers">
          {#each session.peers as p (p.clientID)}
            <span class="peer-chip" style="--peer-color: {p.color}" title={fmt(t.editor.peerHere, { name: p.name })} data-testid="peer-chip">{p.name.slice(0, 1).toUpperCase()}<span class="peer-live" aria-hidden="true"></span></span>
          {/each}
        </span>
      {/if}
    </div>
    <div class="nb-actions">
      {#if ws.primaryViews.length > 1}
        <div class="ui-seg nb-seg" role="group" aria-label={t.editor.view}>
          {#each ws.primaryViews.filter((v) => v.id !== MARKDOWN_VIEW) as v (v.id)}
            <button type="button" onclick={() => { ed.exit(); pn.setPrimaryView(null); }} title={fmt(t.editor.backTo, { view: v.label.toLowerCase() })}>{v.label}</button>
          {/each}
        </div>
      {/if}
      <div class="ui-seg nb-seg" role="group" aria-label={t.editor.viewMode} data-testid="view-mode">
        <button type="button" onclick={ed.exitAnimated} title={fmt(t.editor.readingTitle, { key: keyLabel('⌘E') })}>{t.editor.reading}</button>
        <button type="button" class:active={editorSettings.value.editMode === 'live'}
          aria-pressed={editorSettings.value.editMode === 'live'}
          onclick={() => ed.setEditMode('live')} title={fmt(t.editor.liveTitle, { key: keyLabel('⌘⇧E') })}>{t.editor.live}</button>
        <button type="button" class:active={editorSettings.value.editMode === 'source'}
          aria-pressed={editorSettings.value.editMode === 'source'}
          onclick={() => ed.setEditMode('source')} title={fmt(t.editor.sourceTitle, { key: keyLabel('⌘⇧E') })}>{t.editor.source}</button>
      </div>
      <button class="ui-btn ghost sm icon nb-icon split-btn" type="button" onclick={ed.toggleSplit}
        aria-pressed={ed.splitOn} aria-label={t.editor.previewBeside}
        title={fmt(t.editor.previewBesideTitle, { keys: `${cmd.eff.leader}p · ${keyLabel('⌘⌥P')}` })}>
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 3v10" stroke="currentColor" stroke-width="1.3"/><path d="M10 6h2.5M10 8.5h2.5M10 11h1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></svg>
      </button>
      <button class="ui-btn ghost sm icon nb-icon nb-settings" type="button" onclick={() => uiState.openSettings('landing')}
        aria-label={t.editor.settings} title={t.editor.settingsTitle}>
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="10" cy="4.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="11.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>
      </button>
      {#if pn.multi}<ZoomButton />{/if}
      {#if session.readOnly}<span class="ro-chip" data-testid="read-only-live" title={t.editor.readOnlyTitle}>{t.editor.readOnly}</span>{/if}
      <span class="nb-divider" aria-hidden="true"></span>
      <button class="ui-btn sm nb-done" onclick={ed.exitAnimated} type="button" title={fmt(t.editor.doneTitle, { key: keyLabel('⌘E') })}>{t.editor.done}</button>
    </div>
  </header>
  {#if ed.error}<div class="error">{ed.error}</div>{/if}
  {#if session.lastError}<div class="error" data-testid="session-error">{session.lastError}</div>{/if}
  {#if !session.editable && !session.frozen}
    <!-- Join rule: read-only preview until the server's SyncStep2 has
         arrived. Never a local seed. -->
    <div class="editor-scroll">
      <div class="placeholder" data-testid="editor-syncing">
        {session.stopped ? t.editor.unavailable : t.editor.connecting}
      </div>
      {#if !session.accessLost}
        <article class="rendered lumi-prose readonly-preview" data-prose={editorSettings.value.proseFont}>
          <MarkdownView blocks={previewBlocks} onlink={ws.onMdLink} />
        </article>
      {/if}
    </div>
  {:else if session.emptyAtSync && (notes.content?.body ?? '') !== ''}
    <!-- Legacy note: server CRDT never initialised. Editing an empty doc
         would overwrite the file on the next mirror, so require an
         explicit action. -->
    <div class="editor-scroll">
      <div class="error" data-testid="editor-uninitialised">
        {t.editor.uninitialised}
        <button class="ui-btn sm" onclick={ed.initialiseFromFile} type="button">{t.editor.loadFile}</button>
      </div>
      <article class="rendered lumi-prose readonly-preview" data-prose={editorSettings.value.proseFont}>
        <MarkdownView blocks={previewBlocks} onlink={ws.onMdLink} />
      </article>
    </div>
  {:else}
    {#if notes.content && notes.content.kind !== 'canvas' && editorSettings.value.editMode === 'live'}
      {#key session.noteID}
        <div class="ef-props"><NoteMetaProps vaultID={session.vaultID} noteID={session.noteID} frontmatter={notes.content.frontmatter} readOnly={session.readOnly} notePaths={notes.list.map((n) => n.path)} onchanged={() => notes.content && void notes.refreshContent(notes.content.id)} /></div>
      {/key}
    {/if}
    <SourceSplit
      bind:this={ed.splitRef}
      enabled={ed.splitOn}
      focused={pn.multiPane && (pn.activePane === 'editor' || pn.activePane === 'split') ? pn.activePane : null}
      onnarrow={(n) => (pn.splitNarrow = n)}
      ytext={session.ytext}
      editorView={() => ed.editorRef?.editorView() ?? null}
      ratio={editorSettings.value.previewRatio}
      prose={editorSettings.value.proseFont}
      onratio={(r) => editorSettings.update({ previewRatio: r })}
      ontoggletask={session.readOnly ? undefined : toggleTaskInEditor}
      onembededit={session.readOnly ? undefined : editEmbedInEditor}
      onlink={ws.onMdLink}
    >
      <NoteEditor
        bind:this={ed.editorRef}
        {session}
        initialLine={ed.sourceLine}
        settings={editorSettings.value}
        onexit={ed.exitAnimated}
        onopensettings={(arg) => uiState.openSettingsArg(arg ?? '')}
        ontogglemode={() => editorSettings.toggleEditMode()}
        ontogglesplit={ed.toggleSplit}
        onstats={(st) => (ed.stats = st)}
        notes={() => notes.list}
        notePath={() => notes.selected?.path ?? notes.content?.path ?? ''}
        onopennote={ws.openLinkedNote}
        onvimstate={(st) => (ed.vimState = st)}
        onpane={pn.navigate}
        onpanepending={(p) => (cmd.panePending = p)}
        onquit={() => (pn.multi ? pn.closeLeaf(pn.primaryLeaf) : ed.exitAnimated())}
        onwin={(c, o) => pn.runWin(c, o)}
        onfollow={(l, where) => ws.followLink(l.href, where, ws.leafPath(pn.primaryLeaf), l.wiki, pn.primaryLeaf)}
        onhover={(l, r) => ws.hover.key(l, r, ws.leafPath(pn.primaryLeaf), pn.primaryLeaf)}
        onexplore={ws.explorer.open}
        onlinks={ws.links.runEx}
        onfocus={() => pn.markActive(pn.primaryLeaf)}
      />
    </SourceSplit>
  {/if}
  {#if notes.content && notes.content.kind !== 'canvas'}
    {#key session.noteID}
      <ConversationLine vaultID={session.vaultID} noteID={session.noteID} body={notes.content.body ?? ''} ytext={session.ytext} {me} readOnly={session.readOnly} onlink={ws.onMdLink} />
    {/key}
  {/if}
</div>

<style>
  .ef-props { flex: none; width: 100%; max-width: calc(var(--md-measure) + 2px); margin: 0 auto; padding: 6px var(--sp-4, 16px) 0; box-sizing: border-box; }
  .editor-frame {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  /* Mode edge: the editing pane's left edge carries the vim mode's
     colour (normal = accent, insert = cyan, visual = violet, replace =
     red), fading downwards. Colour transitions only — never on the
     key path's critical work (it is one 2px layer). */
  .editor-frame.mode-edge::after {
    content: '';
    position: absolute;
    left: 0;
    top: var(--notebar-h);
    bottom: 0;
    width: 2px;
    background-color: var(--mode);
    -webkit-mask-image: linear-gradient(to bottom, black, transparent 75%);
    mask-image: linear-gradient(to bottom, black, transparent 75%);
    opacity: 0.85;
    pointer-events: none;
    transition: background-color 320ms var(--ease);
  }
  :global(.vault-home[data-vim='none']) .editor-frame.mode-edge::after { opacity: 0.35; }
  .mode-sweep {
    position: absolute;
    left: 0;
    top: var(--notebar-h);
    width: 3px;
    height: 38%;
    z-index: 3;
    pointer-events: none;
    border-radius: 2px;
    background: linear-gradient(to bottom, transparent, var(--mode) 40%, color-mix(in oklch, var(--mode) 60%, white) 85%, transparent);
    box-shadow: 0 0 14px 2px color-mix(in oklch, var(--mode) 55%, transparent);
    opacity: 0;
    animation: mode-sweep 520ms cubic-bezier(0.3, 0.6, 0.2, 1) both;
  }
  :global(.vault-home[data-vim='none']) .mode-sweep { display: none; }
  @keyframes mode-sweep {
    0% { opacity: 0; transform: translateY(-40%); }
    12% { opacity: 1; }
    75% { opacity: 0.9; }
    100% { opacity: 0; transform: translateY(190%); }
  }
  .editor-frame > .error { flex: none; padding: var(--sp-3) var(--sp-4); }
  .editor-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: var(--sp-5) var(--sp-5) 0; }
  .rendered { max-width: calc(var(--md-measure) + 2px); margin: 0 auto; padding-bottom: 20vh; }
  .rendered :global(.md-body) { animation: resolve-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  .note-bar {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    height: var(--notebar-h);
    padding: 0 var(--sp-2) 0 var(--sp-3);
    border-bottom: 1px solid var(--hairline-soft);
    background: color-mix(in oklch, var(--surface-1) 40%, var(--surface-0));
  }
  /* The mode also tints the bar's bottom edge (a soft line of light). */
  .editor-frame.mode-edge > .note-bar::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 1px;
    background-color: var(--mode);
    -webkit-mask-image: linear-gradient(to right, black, transparent 60%);
    mask-image: linear-gradient(to right, black, transparent 60%);
    opacity: 0.6;
    transition: background-color var(--dur-fade) var(--ease);
  }
  .nb-lead { display: flex; gap: var(--sp-2); align-items: center; min-width: 0; flex: 1; }
  .nb-crumbs { flex: none; max-width: 30%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-3); font-size: var(--text-sm); }
  .nb-sep { margin-left: 6px; color: var(--ink-4); }
  .nb-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    margin: 0 -6px;
    padding: 3px 6px;
    border: none;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-text);
    font-size: var(--text-sm);
    font-weight: 600;
    letter-spacing: var(--tracking-ui);
    cursor: text;
    transition: background var(--dur-tap) var(--ease);
  }
  .nb-title:hover { background: var(--tint-hover); }
  .nb-actions { flex: none; display: flex; gap: 2px; align-items: center; }
  .nb-seg { margin-right: var(--sp-1); }
  .nb-seg button { height: 22px; padding: 0 10px; }
  .nb-icon { color: var(--ink-3); }
  .nb-icon:hover { color: var(--color-text); }
  .split-btn[aria-pressed='true'] { color: var(--accent-ink); background: var(--accent-soft); }
  .nb-divider { width: 1px; height: 16px; margin: 0 var(--sp-2); background: var(--hairline); }
  .nb-done { height: 26px; padding: 0 12px; }
  /* Single pane: the note bar lives inside the shell's top bar (one row
     in line with the window controls). The top bar's breadcrumb carries
     the location and the title (click → rename), so they are not shown
     twice; no surface, edge or hairline of its own. */
  .note-bar:global([data-portaled]) {
    height: auto;
    padding: 0;
    border-bottom: none;
    background: none;
    flex: none;
    gap: var(--sp-2);
  }
  .note-bar:global([data-portaled])::after { display: none; }
  .note-bar:global([data-portaled]) .nb-lead { flex: none; }
  .note-bar:global([data-portaled]) .nb-crumbs,
  .note-bar:global([data-portaled]) .nb-title { display: none; }
  .conn-dot {
    position: relative;
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ink-4);
    font-size: 0;
    color: transparent;
    transition: background var(--dur-fade) var(--ease), box-shadow var(--spring-gentle-ms) var(--spring-gentle);
  }
  .conn-connected { background: var(--color-accent); box-shadow: 0 0 0 3px color-mix(in oklch, var(--color-accent) 16%, transparent), 0 0 8px color-mix(in oklch, var(--color-accent) 50%, transparent); }
  .conn-connecting { background: var(--color-warning); animation: sync-breathe 1.6s var(--ease-breath) infinite; }
  .conn-disconnected { background: var(--color-error); }
  /* Presence: collaborators as living avatars — a ring in their colour,
     a breathing live dot, and a pop when they arrive. */
  .peers { display: flex; margin-left: var(--sp-1); padding-left: 4px; }
  .peer-chip {
    position: relative;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 10px;
    font-weight: 700;
    color: var(--color-background);
    background:
      radial-gradient(circle at 30% 25%, color-mix(in oklch, white 35%, transparent), transparent 60%),
      var(--peer-color, var(--color-secondary));
    box-shadow: 0 0 0 2px var(--surface-0), 0 0 0 3.5px color-mix(in oklch, var(--peer-color) 45%, transparent), 0 2px 8px -2px color-mix(in oklch, var(--peer-color) 70%, transparent);
    margin-left: -5px;
    animation: peer-in var(--spring-bouncy-ms) var(--spring-bouncy) both;
    transition: transform var(--spring-snappy-ms) var(--spring-snappy);
  }
  .peer-chip:hover { transform: translateY(-2px) scale(1.08); z-index: 1; }
  .peer-live {
    position: absolute;
    right: -1px;
    bottom: -1px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ok);
    box-shadow: 0 0 0 2px var(--surface-0);
  }
  .peer-live::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: var(--ok);
    animation: presence-breathe var(--dur-breath) var(--ease-breath) infinite;
  }
  @keyframes peer-in { from { opacity: 0; transform: scale(0.4); } }

  .placeholder,
  .error {
    padding: var(--sp-6) var(--sp-4);
    color: var(--ink-3);
    text-align: center;
    font-size: var(--text-sm);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
  }
  .error { color: var(--color-error); }

  @media (max-width: 720px) {
    .note-bar { padding: 0 var(--sp-2) 0 var(--sp-3); gap: var(--sp-2); }
    .nb-crumbs, .nb-divider, .nb-settings { display: none; }
    .nb-seg button { padding: 0 8px; }
  }
</style>
