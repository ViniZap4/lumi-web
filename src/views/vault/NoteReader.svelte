<script lang="ts">
  // The primary pane's reading view: a sticky head (crumbs, views,
  // words, split, publish, Edit, delete) over the rendered note.
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import * as api from '../../lib/api.ts';
  import { ApiError } from '../../lib/types.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { keyLabel } from '../../lib/platform.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/notes.ts';
  import { renderBlocks, createDocRenderCache, startsWithTitle } from '../../lib/markdown.ts';
  import { applyChanges, statusToast, taskStatusChanges, type StatusChange } from '../../lib/task-status-edit.ts';
  import { toggleTaskHeadless, editTableHeadless, editHeadless } from '../../lib/editor-boot.ts';
  import { offerUndo } from '../../lib/headless-undo.ts';
  import { applyTextEdits } from '../../lib/text-diff.ts';
  import type { TableEditRequest } from '../../lib/table-reader.ts';
  import { planEmbedPatch, type ParamPatch } from '../../lib/embed-edit.ts';
  import { canTogglePublish, isPublished } from '../../lib/publish.ts';
  import { countWords, readingTime } from '../../lib/textstats.ts';
  import MarkdownView from '../../components/MarkdownView.svelte';
  import ZoomBadge from './ZoomBadge.svelte';
  import ZoomButton from './ZoomButton.svelte';
  import { offlineHintText } from './explorer.svelte.ts';
  import { useWorkspace } from './context.ts';
  import { portal } from '../../lib/portal.ts';
  import { untrack } from 'svelte';
  import { bindingOf } from '../../lib/editor-boot.ts';
  import { bookReaderLive } from '../../lib/reader-live-book.ts';
  import type { ReaderLive } from '../../lib/reader-live.svelte.ts';
  import type { EditorSession } from '../../lib/editor-session.svelte.ts';
  import { TOPBAR_NOTE_SLOT } from './topbar-slot.ts';
  import { hideCommentSection } from '../../lib/comment-section.ts';
  import { mapTaskIndex } from '../../lib/panel-body.ts';
  import ConversationLine from '../../components/note/ConversationLine.svelte';
  import NoteMetaProps from '../../components/note/NoteMetaPropsLazy.svelte';

  const ws = useWorkspace();
  const { panes: pn, edit: ed, explorer: ex } = ws;

  // Sanitised preview HTML. Per-document cache: a one-block edit
  // re-lexes and re-renders that block only (lib/markdown.ts DocRenderCache).
  const docCache = createDocRenderCache();
  // Live per keystroke (lib/reader-live.svelte.ts): the note's Y.Text
  // once synced, else the REST body.
  let live = $state<ReaderLive<EditorSession> | null>(null);
  const isCanvas = $derived(notes.content?.kind === 'canvas');
  const bound = $derived(vaults.selectedID ? bindingOf(vaults.selectedID) : null);
  $effect(() => {
    const v = vaults.selectedID;
    const n = notes.selectedID;
    void bound; // the book may change accounts under the open note
    if (!v || !n || isCanvas) return;
    const l = untrack(() => bookReaderLive(v, n));
    live = l;
    return () => {
      l.dispose();
      if (live === l) live = null;
    };
  });
  const readerBody = $derived(
    (live && live.noteID === notes.content?.id ? live.text : null) ?? notes.content?.body ?? '',
  );
  // The comments section shows as the conversation line, not in the page
  // (SPEC-QUADRO-VIVO §10.5); blanked to spaces, so offsets still map.
  const shownBody = $derived(hideCommentSection(readerBody, taskStatuses.heading(vaults.selectedID)));
  /** A task index of the page in the file (the hidden section's tasks are gone). */
  const fileTask = (i: number): number => (shownBody === readerBody ? i : mapTaskIndex(shownBody, readerBody, i));
  const previewBlocks = $derived(notes.content && taskStatuses.rev >= 0 ? renderBlocks(shownBody, { cache: docCache }) : []);
  const me = $derived(books.usernameFor(vaults.selectedID));
  const readingWords = $derived(notes.content ? countWords(shownBody) : 0);
  const readingMinutes = $derived(readingTime(readingWords));
  /** The body opens with `# <title>`: don't print the title twice. */
  const titleInBody = $derived(!!notes.content && startsWithTitle(readerBody, notes.selected?.title ?? ''));

  // M3: per-note "Publicar" (frontmatter publish: true; markdown only,
  // needs note.edit). Offered on books that are a federation home, or
  // when the note is already published.
  const published = $derived(isPublished(notes.content?.frontmatter));
  const showPublish = $derived(
    !!notes.content &&
      canTogglePublish({ path: notes.content.path, kind: notes.content.kind, canEdit: !ws.readOnlyBook }) &&
      (published || (!!vaults.selectedID && books.info[vaults.selectedID]?.federation?.role === 'home')),
  );
  let publishBusy = $state(false);

  async function togglePublish(): Promise<void> {
    const v = vaults.selectedID;
    const c = notes.content;
    if (!v || !c || publishBusy) return;
    const next = !published;
    publishBusy = true;
    try {
      await api.updateNote(v, c.id, { publish: next });
      if (notes.content?.id === c.id) {
        const fm = { ...notes.content.frontmatter };
        if (next) fm.publish = true;
        else delete fm.publish;
        notes.content = { ...notes.content, frontmatter: fm };
      }
      toasts.push(next ? t.reader.publishOn : t.reader.publishOff, 'info');
    } catch (e) {
      toasts.push(e instanceof ApiError && e.status === 403 ? t.reader.publishForbidden : fmt(t.reader.publishFailed, { error: (e as Error).message }), 'error');
    } finally {
      publishBusy = false;
    }
  }

  /** Toggle a task without opening the editor: `task.toggle` through the
   *  operations executor (or a pane's live session), SPEC-OPS §11. The
   *  checkbox flips immediately; a failure reverts it; an executor write
   *  offers "Desfazer" (its changeset). */
  /** `Space t r` on a focused marker: the recurrence editor (SPEC-QUADRO-VIVO §9.3). */
  function recurFromReader(index: number, box: HTMLElement): void {
    const vid = vaults.selectedID;
    const id = notes.selectedID;
    const body = readerBody;
    if (!vid || !id || books.isReadOnly(vid)) return;
    void import('../../lib/task-actions.ts').then((A) =>
      A.readerRecurrence(vid, id, index, body, box, (text) => {
        if (notes.selectedID === id) notes.applyLocalBody(id, text);
      }, () => {
        if (notes.selectedID === id) notes.applyLocalBody(id, body);
      }),
    );
  }

  async function toggleTaskFromReader(index: number, change: StatusChange = { cycle: true }): Promise<void> {
    const vid = vaults.selectedID;
    const id = notes.selectedID;
    const body = readerBody;
    if (!vid || !id || books.isReadOnly(vid)) return; // viewer / mirror: never an edit
    const local = taskStatusChanges(body, index, change, taskStatuses.set(vid));
    if (!local || !local.changes.length) return;
    const flipped = applyChanges(body, local.changes);
    const after = flipped[local.marker.box];
    notes.applyLocalBody(id, flipped);
    const r = await toggleTaskHeadless(vid, id, index, body, change);
    if ('error' in r) {
      if (notes.selectedID === id) notes.applyLocalBody(id, body);
      ws.flash(r.error, 'warn');
      return;
    }
    if (notes.selectedID === id) notes.applyLocalBody(id, r.text);
    offerUndo(vid, r.changesetID, statusToast(after, taskStatuses.set(vid)), () => {
      if (notes.selectedID === id && notes.content?.body === r.text) notes.applyLocalBody(id, body);
    });
  }

  /** A table cell / row / column edit on the reader's grid: applied
   *  locally at once, then written through the live session (in
   *  order). The CRDT text is adopted once no edit is in flight. */
  let tableWrites = 0;
  function editTableFromReader(req: TableEditRequest): void {
    const vid = vaults.selectedID;
    const id = notes.selectedID;
    const body = readerBody;
    if (!vid || !id || books.isReadOnly(vid)) return;
    notes.applyLocalBody(id, applyTextEdits(body, req.edits));
    tableWrites++;
    void editTableHeadless(vid, id, req).then((r) => {
      tableWrites--;
      if (notes.selectedID !== id) return;
      if ('error' in r) {
        ws.flash(r.error, 'warn');
        if (tableWrites === 0) notes.applyLocalBody(id, body);
      } else if (tableWrites === 0) {
        notes.applyLocalBody(id, r.text);
      }
    });
  }

  /** Embed size / alignment from the reader (LFM 1.1 §3.14): the same
   *  headless live session as task toggles applies one ranged change of
   *  the parameter run. The page updates at once; a failure reverts it. */
  async function editEmbedFromReader(raw: string, occurrence: number, patch: ParamPatch): Promise<void> {
    const vid = vaults.selectedID;
    const id = notes.selectedID;
    const body = readerBody;
    if (!vid || !id || books.isReadOnly(vid)) return;
    const ch = planEmbedPatch(body, raw, occurrence, patch);
    if (!ch) return;
    notes.applyLocalBody(id, body.slice(0, ch.from) + ch.insert + body.slice(ch.to));
    const r = await editHeadless(vid, id, (text) => planEmbedPatch(text, raw, occurrence, patch), t.pane.mediaMissing);
    if ('error' in r) {
      if (notes.selectedID === id) notes.applyLocalBody(id, body);
      ws.flash(r.error, 'warn');
    } else if (notes.selectedID === id) {
      notes.applyLocalBody(id, r.text);
    }
  }

  function zoomOnDblClick(e: MouseEvent): void {
    if (pn.multi && !(e.target as Element).closest('button, input')) pn.toggleZoom(pn.primaryLeaf);
  }
</script>

<article class="rendered lumi-prose" data-prose={editorSettings.value.proseFont}>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header class="reading-head" ondblclick={zoomOnDblClick} use:portal={pn.multi ? null : TOPBAR_NOTE_SLOT}>
    {#if pn.zoomed === pn.primaryLeaf}<ZoomBadge />{/if}
    {#if ws.noteCrumbs.length > 0}
      <nav class="note-crumbs" aria-label={t.reader.location}>
        {#each ws.noteCrumbs as c, i (i)}{#if i > 0}<span class="crumb-sep" aria-hidden="true">/</span>{/if}<span class="crumb-part">{c}</span>{/each}
      </nav>
    {/if}
    <div class="rendered-actions">
      {#if ws.primaryViews.length > 1}
        <div class="ui-seg nb-seg" role="group" aria-label={t.pane.view}>
          {#each ws.primaryViews as v (v.id)}
            <button type="button" class:active={ws.primaryView === v.id} aria-pressed={ws.primaryView === v.id} onclick={() => pn.setPrimaryView(v.id === ws.primaryViews[0].id ? null : v.id)}>{v.label}</button>
          {/each}
        </div>
      {/if}
      {#if notes.contentStale}<span class="stale" data-testid="content-stale">{t.reader.localCopy}</span>{/if}
      <span class="reading-meta">{plural(t.reader.words, readingWords)} · {fmt(t.reader.minutes, { n: readingMinutes })}</span>
      <button class="ui-btn ghost sm icon" type="button" onclick={() => void pn.splitWith('row', null, pn.primaryLeaf)} aria-label={t.reader.splitRight} title={t.reader.splitRightTitle}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 3v10" stroke="currentColor" stroke-width="1.3"/></svg>
      </button>
      {#if pn.multi}<ZoomButton />{/if}
      {#if showPublish}
        <button class="ui-btn ghost sm nb-publish" class:on={published} type="button" aria-pressed={published} disabled={publishBusy || ws.structuralOffline} onclick={() => void togglePublish()} data-testid="note-publish"
          title={published ? t.reader.publishedTitle : t.reader.publishTitle}>{published ? t.reader.published : t.reader.publish}</button>
      {/if}
      <button class="ui-btn sm nb-edit" onclick={() => void ed.enter()} disabled={ed.loading} type="button" title={ws.readOnlyBook ? t.pane.watchLiveTitle : fmt(t.reader.editTitle, { key: keyLabel('⌘E') })}>{ed.loading ? t.pane.loading : ws.readOnlyBook ? t.pane.watchLive : t.pane.edit}</button>
      <button class="ui-btn ghost sm icon danger-hover" onclick={ex.beginDelete} type="button" aria-label={t.reader.delete}
        disabled={ws.structuralOffline} title={ws.structuralOffline ? offlineHintText() : t.reader.deleteTitle}>
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>
  </header>
  {#if !titleInBody}<h1 class="rendered-title" data-vt-target="note-title">{notes.selected?.title}</h1>{/if}
  {#if notes.content && !isCanvas && vaults.selectedID}
    {#key notes.content.id}
      <NoteMetaProps vaultID={vaults.selectedID} noteID={notes.content.id} frontmatter={notes.content.frontmatter} readOnly={ws.readOnlyBook} notePaths={notes.list.map((n) => n.path)} onchanged={() => notes.content && void notes.refreshContent(notes.content.id)} />
    {/key}
  {/if}
  <!-- DOMPurify-sanitised blocks, see lib/markdown.ts. -->
  <MarkdownView blocks={previewBlocks} onlink={ws.onMdLink} ontoggletask={ws.readOnlyBook ? undefined : (i, c) => void toggleTaskFromReader(fileTask(i), c)} ontaskrecurrence={ws.readOnlyBook ? undefined : (i, box) => recurFromReader(fileTask(i), box)} source={shownBody} ontableedit={ws.readOnlyBook ? undefined : editTableFromReader} onembededit={ws.readOnlyBook ? undefined : (raw, occ, patch) => void editEmbedFromReader(raw, occ, patch)} />
  <div class="rd-gap" aria-hidden="true"></div>
  {#if notes.content && !isCanvas && vaults.selectedID}
    {#key notes.content.id}
      <ConversationLine vaultID={vaults.selectedID} noteID={notes.content.id} body={readerBody} {me} readOnly={ws.readOnlyBook} sticky onlink={ws.onMdLink} onchanged={() => notes.content && void notes.refreshContent(notes.content.id)} />
    {/key}
  {/if}
</article>

<style>
  /* Typeface, size and leading come from .lumi-prose (app.css), shared
     with the split preview and Live Preview. */
  .rendered {
    max-width: calc(var(--md-measure) + 2px);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    min-height: 100%;
    --qc-pad: 0px;
  }
  /* The text ends 20vh above the line; a short note pushes it down. */
  .rd-gap { flex: 1 0 20vh; }
  .reading-head {
    --zoom-badge-gap: var(--sp-2);
    position: sticky;
    top: calc(-1 * var(--pad-top));
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    min-height: 28px;
    margin: calc(-1 * var(--pad-top)) 0 var(--sp-3);
    padding: var(--sp-2) 0;
    font-family: var(--font-ui);
    font-size: var(--text-md);
    line-height: 1.4;
    background: linear-gradient(to bottom, var(--surface-0) 70%, transparent);
  }
  /* Single pane: the head lives inside the shell's top bar (see
     EditorFrame's note bar); the top bar's breadcrumb shows the path. */
  .reading-head:global([data-portaled]) {
    position: static;
    margin: 0;
    padding: 0;
    min-height: 0;
    background: none;
    font-size: var(--text-sm);
  }
  .reading-head:global([data-portaled]) .note-crumbs { display: none; }
  .note-crumbs {
    display: flex;
    align-items: baseline;
    gap: 6px;
    min-width: 0;
    font-size: var(--text-sm);
    color: var(--ink-3);
    overflow: hidden;
    white-space: nowrap;
  }
  .crumb-part { overflow: hidden; text-overflow: ellipsis; }
  .crumb-sep { color: var(--ink-4); }
  .rendered-actions { display: flex; gap: var(--sp-1); align-items: center; margin-left: auto; }
  .nb-seg { margin-right: var(--sp-1); }
  .nb-seg button { height: 22px; padding: 0 10px; }
  .stale { color: var(--color-warning); font-size: var(--text-xs); }
  .reading-meta { color: var(--ink-3); font-size: var(--text-xs); font-variant-numeric: tabular-nums; margin-right: var(--sp-2); }
  .rendered-title {
    margin: 0 0 0.6em;
    font-size: 2.05em;
    line-height: 1.12;
    font-weight: 720;
    letter-spacing: -0.028em;
    color: var(--md-heading);
    text-wrap: balance;
  }
  .rendered :global(.md-body) { animation: resolve-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  .danger-hover:hover { color: var(--color-error); }
  .nb-publish.on { color: var(--color-primary); border-color: color-mix(in srgb, var(--color-primary) 45%, transparent); }

  @media (max-width: 720px) {
    .nb-seg button { padding: 0 8px; }
  }
</style>
