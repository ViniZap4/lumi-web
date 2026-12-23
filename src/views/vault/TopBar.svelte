<script lang="ts">
  // The book shell's top row: the book chip (opens Início), the open
  // note's breadcrumb, and the explorer / sync / new / palette /
  // settings buttons.
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { keyLabel } from '../../lib/platform.ts';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import { setOrigin } from '../../lib/motion-actions.ts';
  import NoteIcon from '../../components/NoteIcon.svelte';
  import { lazyComponent as lazyNav } from './lazy.svelte.ts';
  const AccountChip = lazyNav(() => import('../../components/AccountChip.svelte'));
  const NavButtons = lazyNav(() => import('../../components/NavButtons.svelte'));
  import SyncDot from '../../components/SyncDot.svelte';
  import ReadOnlySeal from '../../components/books/ReadOnlySeal.svelte';
  import SyncStatusPopover from '../../components/SyncStatusPopover.svelte';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { zen } from '../../lib/zen.svelte.ts';
  import { offlineHintText } from './explorer.svelte.ts';
  import { TOPBAR_NOTE_SLOT } from './topbar-slot.ts';
  import { useWorkspace } from './context.ts';
  import t from '../../lib/i18n/catalog/shell.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const ws = useWorkspace();
  const ex = ws.explorer;
  const ed = ws.edit;
  const bookName = $derived(books.active?.name ?? vaults.selected?.name ?? t.topbar.books);

  // Modo zen hides the note bar, so the revealed top bar carries what the
  // writer reaches for: the view mode, the split preview and the way out.
  const zenNote = $derived(zen.on && ws.pane === 'note' && !!notes.selected);
  const editMode = $derived(editorSettings.value.editMode);

  function zenMode(m: 'reading' | 'live' | 'source'): void {
    if (m === 'reading') { if (ed.mode) ed.exitAnimated(); return; }
    ed.setEditMode(m);
    if (!ed.mode) void ed.enter();
  }
  function zenSplit(): void {
    ed.toggleSplit();
    if (!ed.mode) void ed.enter();
  }
  // The note's kind icon and tone (SPEC-CORES-TIPOS §6).
  // Folder segments with a style (own or inherited tone, SPEC-CORES-TIPOS §7.5)
  // lead with their tinted icon; unstyled segments stay text-only.
  const crumbStyles = $derived(ws.noteCrumbs.map((_, i) => {
    const s = kinds.styleOf(notes.vaultID, ws.noteCrumbs.slice(0, i + 1).join('/'), true);
    return s.icon !== 'folder' || s.tone !== 'muted' ? s : null;
  }));
  const crumbKind = $derived(kinds.noteStyle(notes.vaultID, notes.selected, notes.selected && notes.content?.id === notes.selected.id ? notes.content?.frontmatter : null));
</script>

<header class="topbar">
  <div class="top-left">
    <!-- The book chip (SPEC-PARTE2 §2): the open book, the
         read-only seal and the sync dot; a click (or gb) opens Início on
         the open book (LUMI-144). -->
    <button
      class="book-btn"
      type="button"
      onclick={ex.openBooks}
      title={t.topbar.switchBookTitle}
      aria-label={fmt(t.topbar.switchBookAria, { name: bookName })}
      data-testid="book-chip"
    >
      <span class="ui-wordmark alive"><span class="mark"></span></span>
      {#if ws.activeStatus}<SyncDot state={ws.activeStatus.state} pending={ws.activeStatus.pending} vaultID={vaults.selectedID ?? undefined} />{/if}
      <span class="book-name">{bookName}</span>
      <ReadOnlySeal vaultID={vaults.selectedID} />
    </button>
    <AccountChip.current />
    {#if ws.pane === 'note' && notes.selected && !ws.locked}
      <NavButtons.current />
      <nav class="breadcrumb" aria-label={t.topbar.noteLocation} data-testid="breadcrumb">
        {#each ws.noteCrumbs as c, i (i)}
          <button class="crumb" type="button" onclick={() => ex.exploreCrumb(i)} title={fmt(t.topbar.explore, { path: ws.noteCrumbs.slice(0, i + 1).join('/') + '/' })}>{#if crumbStyles[i]}<span class="crumb-folder" aria-hidden="true"><NoteIcon kind={crumbStyles[i]!.icon} tone={crumbStyles[i]!.tone} size={12} /></span>{/if}{c}</button>
          <span class="sep" aria-hidden="true">/</span>
        {/each}
        <span class="crumb-kind" aria-hidden="true"><NoteIcon kind={crumbKind.icon} tone={crumbKind.tone} dash={!!crumbKind.unregistered} size={12} /></span>
        <button type="button" class="crumb-note" aria-current="page" onclick={ex.beginRename} title={t.topbar.renameMove}>{notes.selected?.title}</button>
      </nav>
    {/if}
  </div>
  <div class="topbar-right">
    <!-- The single-pane note bar / reading head shows here (portal). -->
    <div class="tb-note" id={TOPBAR_NOTE_SLOT.slice(1)}></div>
    {#if zenNote}
      <div class="ui-seg zen-seg" role="group" aria-label={t.topbar.viewMode} data-testid="zen-view-mode">
        <button type="button" class:active={!ed.mode} aria-pressed={!ed.mode} onclick={() => zenMode('reading')} title={fmt(t.topbar.readingTitle, { key: keyLabel('⌘E') })}>{t.topbar.reading}</button>
        <button type="button" class:active={ed.mode && editMode === 'live'} aria-pressed={ed.mode && editMode === 'live'} onclick={() => zenMode('live')} title={t.topbar.liveTitle}>{t.topbar.live}</button>
        <button type="button" class:active={ed.mode && editMode === 'source'} aria-pressed={ed.mode && editMode === 'source'} onclick={() => zenMode('source')} title={t.topbar.source}>{t.topbar.source}</button>
      </div>
      <button class="ui-btn ghost sm icon" type="button" onclick={zenSplit}
        aria-pressed={ed.mode && ed.splitOn} aria-label={t.topbar.previewBeside} class:on={ed.mode && ed.splitOn}
        title={fmt(t.topbar.previewBesideTitle, { keys: `${ws.cmd.eff.leader}p · ${keyLabel('⌘⌥P')}` })} data-testid="zen-split">
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M8 3v10" stroke="currentColor" stroke-width="1.3"/><path d="M10 6h2.5M10 8.5h2.5M10 11h1.5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".7"/></svg>
      </button>
      <span class="zen-divider" aria-hidden="true"></span>
    {/if}
    <button class="ui-btn ghost sm explorer-btn" type="button" onclick={(e) => { setOrigin(e.currentTarget); ex.open(); }} aria-label={t.topbar.explorer} aria-haspopup="dialog" aria-expanded={!!ex.fx} title={fmt(t.topbar.explorerTitle, { leader: ws.cmd.eff.leader })} data-testid="explorer-button">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M1.75 4.25a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.75h5a1.5 1.5 0 0 1 1.5 1.5v6.25a1.5 1.5 0 0 1-1.5 1.5h-9.5a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
      <span class="explorer-label">{t.topbar.explorer}</span><kbd>-</kbd>
    </button>
    <SyncStatusPopover />
    <button class="ui-btn ghost sm icon" onclick={ex.beginCreate} type="button" disabled={ws.structuralOffline}
      title={ws.structuralOffline ? offlineHintText() : t.topbar.newNoteTitle} aria-label={t.topbar.newNote}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 3v10M3 8h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
    </button>
    <button class="ui-btn ghost sm palette-btn" onclick={() => (ws.cmd.paletteMode = 'all')} type="button" title={fmt(t.topbar.paletteTitle, { key: keyLabel('⌘K') })}>
      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
      <span class="palette-label">{t.topbar.search}</span><kbd>{keyLabel('⌘K')}</kbd>
    </button>
    <button class="ui-btn ghost sm icon" onclick={() => uiState.openSettings('landing')} type="button" title={t.topbar.settingsTitle} aria-label={t.topbar.settings}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><circle cx="10.5" cy="4.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="5.5" cy="11.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
    </button>
    {#if zen.on}
      <button class="ui-btn sm zen-exit" type="button" onclick={() => zen.set(false)} title={t.topbar.zenExitTitle} data-testid="zen-exit">{t.topbar.zenExit}</button>
    {/if}
  </div>
</header>

<style>
  .topbar {
    position: relative;
    z-index: 5;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--sp-3);
    height: var(--topbar-h);
    padding: 0 var(--sp-1) 0 var(--sp-2);
    background: color-mix(in oklch, var(--surface-1) 55%, var(--surface-0));
    box-shadow: 0 1px 0 var(--hairline-soft), 0 6px 16px -14px rgb(var(--shadow-rgb) / var(--shadow-a));
    flex: none;
  }
  .top-left { display: flex; align-items: center; gap: var(--sp-1); min-width: 0; flex: 1; }
  .book-btn {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: 380px;
    height: 28px;
    padding: 0 10px 0 7px;
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 600;
    letter-spacing: var(--tracking-ui);
    cursor: pointer;
    transition: background var(--dur-tap) var(--ease), border-color var(--dur-fade) var(--ease), transform var(--spring-snappy-ms) var(--spring-snappy);
  }
  .book-btn:hover { background: var(--tint-hover); border-color: var(--hairline-soft); }
  .book-btn:active { transform: scale(0.97); }
  .book-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .explorer-btn { gap: 6px; }
  .explorer-btn[aria-expanded='true'] { background: var(--accent-soft); color: var(--accent-ink); }
  .explorer-btn kbd { margin-left: 2px; }
  .topbar-right { display: flex; align-items: center; gap: var(--sp-1); flex: none; }
  .palette-btn {
    gap: 7px;
    color: var(--ink-3);
    border-color: var(--hairline-soft);
    background: var(--surface-sunk);
    min-width: 168px;
    justify-content: flex-start;
    box-shadow: inset 0 1px 2px rgb(var(--shadow-rgb) / calc(var(--shadow-a) * 0.25));
  }
  .palette-btn:hover { color: var(--ink-2); border-color: var(--hairline); background: var(--surface-1); }
  .palette-btn kbd { margin-left: auto; }
  .palette-label { font-weight: 400; }

  .breadcrumb {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 2px;
    overflow-x: auto;
    white-space: nowrap;
    font-size: var(--text-sm);
    scrollbar-width: none;
  }
  .breadcrumb::-webkit-scrollbar { display: none; }
  .crumb {
    background: transparent;
    border: none;
    color: var(--ink-3);
    font-size: inherit;
    cursor: pointer;
    padding: 3px 6px;
    border-radius: var(--radius-sm);
    transition: background var(--dur-tap) var(--ease), color var(--dur-fade) var(--ease);
  }
  .crumb-folder { display: inline-flex; vertical-align: -1px; margin-right: 4px; }
  .crumb:hover, .crumb:focus-visible { background: var(--tint-hover); color: var(--color-text); }
  .crumb-note { min-width: 0; border: none; background: transparent; font: inherit; color: var(--color-text); font-weight: 550; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 3px 6px; border-radius: var(--radius-sm); cursor: text; animation: crumb-in var(--spring-gentle-ms) var(--spring-gentle) both; transition: background var(--dur-tap) var(--ease); }
  .crumb-note:hover, .crumb-note:focus-visible { background: var(--tint-hover); }
  @keyframes crumb-in { from { opacity: 0; transform: translateX(-4px); } }
  .sep { color: var(--ink-4); }

  /* The note's own bar (portaled in): one row with the shell's items. */
  .tb-note { display: flex; align-items: center; min-width: 0; }
  .tb-note:empty { display: none; }
  .topbar:has(.tb-note:not(:empty)) .palette-btn { min-width: 0; background: transparent; box-shadow: none; border-color: transparent; }
  .topbar:has(.tb-note:not(:empty)) .palette-label,
  .topbar:has(.tb-note:not(:empty)) .palette-btn kbd,
  .topbar:has(.tb-note:not(:empty)) .explorer-label { display: none; }
  .topbar:has(.tb-note:not(:empty)) .tb-note { margin-right: var(--sp-1); padding-right: var(--sp-2); border-right: 1px solid var(--hairline-soft); }

  .zen-seg { height: 26px; }
  .ui-btn.on { background: var(--accent-soft); color: var(--accent-ink); }
  .zen-divider { width: 1px; height: 16px; background: var(--hairline); margin: 0 var(--sp-1); }
  .zen-exit { margin-left: var(--sp-1); }

  @media (max-width: 720px) {
    /* A phone with a note open: the book, the account and the shell's buttons
       on one row, the note's own (history, title, its bar) on the next. */
    .topbar:has(.breadcrumb) { flex-wrap: wrap; height: auto; min-height: var(--topbar-h); gap: 0; }
    .topbar:has(.breadcrumb) .top-left, .topbar:has(.breadcrumb) .topbar-right { display: contents; }
    .topbar:has(.breadcrumb)::after { content: ''; order: 1; flex: 0 0 100%; }
    .topbar:has(.breadcrumb) .explorer-btn { margin-left: auto; }
    /* Both names give way before a button falls to the next row. */
    .topbar:has(.breadcrumb) .book-btn { max-width: 21vw; padding: 0 4px; }
    .topbar:has(.breadcrumb) :global(.acct) { max-width: 24vw; padding: 0 2px; gap: 3px; }
    .topbar:has(.breadcrumb) .breadcrumb { order: 3; }
    .topbar:has(.breadcrumb) .tb-note { order: 4; margin: 0; padding: 0; border: 0; }
    .topbar:has(.breadcrumb) :global(.nav-btns) { order: 2; }
    /* The book gives way first; the account always shows a name, not a bare outline. */
    .book-btn { max-width: 34vw; flex: 0 1 auto; min-width: 72px; }
    .topbar :global(.acct) { min-width: 64px; }
    /* The dot alone (still read out) where the row already says it: the expired
       account's chip, the read-only book's seal. */
    .topbar :global(.sync-status [data-state='needs_login'] .label),
    .topbar:has(.breadcrumb) :global(.sync-status [data-state='read_only'] .label) {
      position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0);
    }
    .book-btn .ui-wordmark { display: none; }
    .breadcrumb .crumb { display: none; }
    .breadcrumb .sep { display: none; }
    .palette-btn { min-width: 0; background: transparent; box-shadow: none; border-color: transparent; }
    .palette-label, .palette-btn kbd, .explorer-label, .explorer-btn kbd { display: none; }
  }
</style>
