<script lang="ts">
  // The book shell. The floating explorer (SPEC-PARTE2 §2) is the only
  // navigation: there is no explorer column and no books sidebar. A
  // book opens per "Ao abrir um livro": its last note, or the explorer
  // floating over a quiet backdrop (no note open; Esc on the backdrop
  // goes back to Início — HOME2 2026-12-03); `-`, <leader>e,
  // :explore, the top bar's Explorer button and the palette open it.
  // `gb`, the book chip and `h` at the explorer's book root open Início
  // on the open book (LUMI-144; there is no book switcher).
  //
  // State and behaviour live in the workspace controllers
  // (views/vault/*.svelte.ts); this file wires them to the window and
  // lays the chrome out. Heavy, rarely used surfaces (book settings,
  // new book, help, the hover card) load on first use.
  import { onMount, onDestroy, tick, untrack } from 'svelte';
  import { vaults } from '../lib/vaults.svelte.ts';
  import { notes } from '../lib/notes.svelte.ts';
  import { books } from '../lib/books.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { SERVER_LOCKED } from '../lib/fixed-server.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { installPaneClickFocus } from '../lib/pane-click.ts';
  import { registerStructuredViews } from '../lib/structured-views.ts';
  import { taskStatuses } from '../lib/task-statuses.svelte.ts';
  import { Workspace } from './vault/workspace.svelte.ts';
  import { provideWorkspace } from './vault/context.ts';
  import { setTranscludeHost } from '../lib/transclusion/host.svelte.ts';
  import { lazyComponent, whenIdle } from './vault/lazy.svelte.ts';
  import { adoptHost } from '../lib/projects2/adopt-host.svelte.ts';
  import { loadHoverCard, preloadBookChunks } from './vault/chunks.ts';
  import TopBar from './vault/TopBar.svelte';
  import BookBanners from './vault/BookBanners.svelte';
  import BookHome from './vault/BookHome.svelte';
  import NoteStage from './vault/NoteStage.svelte';
  import StatusBar from './vault/StatusBar.svelte';
  import ToastStack from '../components/ToastStack.svelte';
  import ZenCorner from '../components/ZenCorner.svelte';
  const CommandPalette = lazyComponent(() => import('../components/CommandPalette.svelte'));
  import ContextMenu from '../components/ContextMenu.svelte';
  import { lazyComponent as lazyHints } from './vault/lazy.svelte.ts';
  const HintOverlay = lazyHints(() => import('../components/HintOverlay.svelte'));
  const FloatingExplorer = lazyComponent(() => import('../components/FloatingExplorer.svelte'));
  import { panel } from '../lib/panel.svelte.ts';
  import { readingUi } from '../lib/reading/entry.svelte.ts';
  import t from '../lib/i18n/catalog/shell.ts';
  import { fmt } from '../lib/i18n/core.svelte.ts';

  // Kanban boards and JSON canvases render through the note-view registry.
  registerStructuredViews();

  const VaultCreateModal = lazyComponent(() => import('../components/VaultCreateModal.svelte'));
  const HelpOverlay = lazyComponent(() => import('../components/HelpOverlay.svelte'));
  const HoverCard = lazyComponent(loadHoverCard);
  const ReadingPill = lazyComponent(() => import('../components/ReadingPill.svelte'));
  const SidePanel = lazyComponent(() => import('../components/SidePanel.svelte'));
  const LinksDialog = lazyComponent(() => import('../components/LinksDialog.svelte'));
  const ProjectCreateHost = lazyComponent(() => import('../components/projects/ProjectCreateHost.svelte'));
  const ProjectPicker = lazyComponent(() => import('../components/projects/ProjectPicker.svelte'));
  const AdoptDialog = lazyComponent(() => import('../components/projects2/AdoptDialog.svelte'));

  // The book's task statuses (SPEC-PROJECTS §2.1) drive the renderer.
  $effect(() => {
    const vid = vaults.selectedID ?? null;
    untrack(() => taskStatuses.activate(vid));
    // Its restricted folders (SPEC-ENTERPRISE §8.9): the lock on folder rows (lazy).
    const c = vid ? untrack(() => books.clientForVault(vid)) : null;
    if (vid && c) void import('../lib/folder-rules.ts').then((m) => m.loadFolderRules(c, vid));
  });
  const TemplateDialog = lazyComponent(() => import('../components/TemplateDialog.svelte'));

  const ws = provideWorkspace(new Workspace());
  ws.install();
  setTranscludeHost(ws.tx);
  // Note list changes (feed, refresh, saves) re-render transclusions; the
  // note-content cache keys bodies by updated_at, so only changed notes refetch.
  $effect(() => {
    void notes.list.map((n) => n.id + (n.updated_at ?? '')).join('|');
    untrack(() => ws.tx.bump());
  });
  onDestroy(() => ws.tx.dispose());

  // Reminders (SPEC-DATES, web): the open book's next 24 h, while this
  // tab is open; lazy and idle-started, re-planned on feed changes.
  let remindersMod: typeof import('../lib/dates/reminders.svelte.ts') | null = null;
  $effect(() => {
    const vid = vaults.selectedID;
    const on = editorSettings.value.reminders && !!vid && !books.isReadOnly(vid);
    if (!on) {
      remindersMod?.reminders.attach(null);
      return;
    }
    const cancel = whenIdle(() => {
      void import('../lib/dates/reminders.svelte.ts').then((m) => {
        remindersMod = m;
        m.reminders.attach(vaults.selectedID && editorSettings.value.reminders ? vaults.selectedID : null);
      });
    });
    return cancel;
  });
  $effect(() => {
    void notes.list.map((n) => n.updated_at).join('|');
    untrack(() => remindersMod?.reminders.changed());
  });
  onDestroy(() => remindersMod?.reminders.attach(null));
  const { cmd, explorer: ex, hover: hv, panes: pn, edit: ed } = ws;

  // The books overview asked for a settings tab ("Pessoas e acesso").
  $effect(() => {
    const tab = books.pendingSettingsTab;
    if (!tab) return;
    books.pendingSettingsTab = null;
    uiState.openBookSettings(tab);
  });
  // The settings screen left and the keyboard has nowhere to return (the
  // palette opened it): the focused pane takes it.
  let settingsUp = false;
  $effect(() => {
    const up = uiState.settings != null;
    if (settingsUp && !up) {
      void tick().then(() => {
        if (document.activeElement === document.body && !cmd.overlayOpen()) untrack(() => pn.focusLeaf(pn.activeLeafId));
      });
    }
    settingsUp = up;
  });

  onMount(() => {
    window.addEventListener('keydown', cmd.handleKey);
    const onFocusIn = (e: FocusEvent) => pn.onFocusIn(e);
    window.addEventListener('focusin', onFocusIn);
    // First click/tap in a pane focuses it AND acts (SPEC-PARTE2 §3).
    const offClick = ws.rootEl
      ? installPaneClickFocus(ws.rootEl, { activate: (leaf) => pn.activate(leaf), focus: (leaf) => pn.focusLeaf(leaf) })
      : () => {};
    let mq: MediaQueryList | null = null;
    const onmq = () => (pn.narrowView = !!mq?.matches);
    try {
      mq = window.matchMedia('(max-width: 720px)');
      onmq();
      mq.addEventListener?.('change', onmq);
    } catch {
      /* jsdom */
    }
    const cancelPreload = whenIdle(() => { preloadBookChunks(); void CommandPalette.preload(); void FloatingExplorer.preload(); });
    return () => {
      cancelPreload();
      offClick();
      window.removeEventListener('keydown', cmd.handleKey);
      window.removeEventListener('focusin', onFocusIn);
      mq?.removeEventListener?.('change', onmq);
    };
  });

  onDestroy(() => ws.destroy());
</script>

<!-- Hover previews are delegated: any rendered note link (reader,
     split preview, Live Preview, secondary panes) under this root. -->
<div class="vault-home" bind:this={ws.rootEl} onpointerover={hv.onOver} onpointerout={hv.onOut} onpointermove={hv.onMove} ondragstart={pn.onLinkDragStart} ondragend={pn.onLinkDragEnd} role="presentation" data-vim={ed.mode && cmd.eff.vim ? ed.vimState.mode : 'none'} class:note-dragging={pn.noteDragging}>
  <TopBar />
  <BookBanners />

  {#if ws.activeRevoked && books.active}
    <div class="placeholder" data-testid="book-revoked">
      <p>{t.vault.revoked}</p>
      <button class="ui-btn sm" type="button" onclick={() => books.active && books.removeFromList(books.active.id)}>{t.vault.removeFromList}</button>
    </div>
  {:else if ws.activeStatus?.state === 'needs_login' && books.active}
    <div class="placeholder" data-testid="book-needs-login">
      <p>{fmt(t.vault.signInTo, { server: SERVER_LOCKED ? '@' + books.active.account : serverLabel(books.active.server_url) })}</p>
      <button class="ui-btn sm primary" type="button" onclick={() => books.active && uiState.openSignIn(books.active.server_url, books.active.account)}>{t.vault.signIn}</button>
    </div>
  {:else if notes.listErrorStatus === 403}
    <!-- The vault IS in our list (we routed here from it) but its
         notes 403 — on a federated replica this usually means the
         home server hasn't granted this account access yet. -->
    <div class="placeholder">{t.vault.noAccess}</div>
  {:else if notes.listError}
    <div class="error">{notes.listError}</div>
  {:else if ws.pane === 'home'}
    <BookHome />
  {:else}
    <NoteStage />
  {/if}

  <StatusBar />

  <ToastStack />
  <ZenCorner />

  {#if cmd.paletteMode && CommandPalette.current}
    <CommandPalette.current
      commands={cmd.paletteCommands}
      notes={notes.list}
      commandMode={cmd.paletteMode === 'command'}
      onex={cmd.runExLine}
      initialQuery={cmd.paletteQuery}
      fromLeader={cmd.paletteLeader}
      oncommandmode={() => (cmd.paletteMode = 'command')}
      onnote={(id) => ws.openNote(id)}
      onfolder={(dir) => ws.explorer.open({ dir })}
      onclose={() => { cmd.paletteMode = null; cmd.paletteQuery = ''; cmd.paletteLeader = false; }}
    />
  {/if}

  {#if cmd.menu}
    <ContextMenu x={cmd.menu.x} y={cmd.menu.y} items={cmd.menu.items} title={cmd.menu.title} onrun={cmd.runMenu} onclose={() => (cmd.menu = null)} />
  {/if}

  {#if ex.fx && vaults.selectedID && FloatingExplorer.current}
    {#key ex.fx.key}
      <FloatingExplorer.current
        vaultID={vaults.selectedID}
        bookName={vaults.selected?.name ?? books.active?.name ?? 'Book'}
        startNote={ex.fx.startNote}
        startDir={ex.fx.startDir}
        initial={ex.fx.initial}
        ops={ex.ops}
        bind:yanked={ex.yanked}
        onopen={ex.openNote}
        ondragnote={(on) => { pn.noteDragging = on; if (!on) pn.dropAt = null; }}
        onedit={(id) => { ex.close(); void ed.editNote(id); }}
        onapp={ex.app}
        onclose={ex.close}
      />
    {/key}
  {/if}

  {#if hv.current && vaults.selectedID && HoverCard.current}
    <!-- Keyed by book: a card of a cross-book pane's link resolves its
         transclusions and statuses in that book (SPEC-PARTE2 §3.1). -->
    {#key hv.current.vault ?? ''}
    <HoverCard.current
      target={hv.current.target}
      vaultID={hv.current.vault ?? vaults.selectedID}
      anchor={hv.current.anchor}
      keyboard={hv.current.keyboard}
      onopen={hv.openFrom}
      onclose={hv.close}
      onlink={hv.linkFrom}
      onhold={hv.enterCard}
      onleave={hv.leave}
      bind:element={hv.cardEl}
      onconvert={hv.current.src && !ws.readOnlyBook ? hv.convertFrom : undefined}
      onpick={hv.current.src && !ws.readOnlyBook ? hv.pickFrom : undefined}
    />
    {/key}
  {/if}

  {#if ws.links.dialog && LinksDialog.current}
    <LinksDialog.current dialog={ws.links.dialog} onclose={ws.links.close} />
  {/if}

  {#if ws.templates.dialog && TemplateDialog.current}
    {#key ws.templates.dialog}
      <TemplateDialog.current state={ws.templates.dialog} onpick={ws.templates.pick} onclose={ws.templates.close} />
    {/key}
  {/if}

  {#if ws.creating && vaults.selectedID && ProjectCreateHost.current}
    {#key ws.creating}
      <ProjectCreateHost.current
        vaultID={vaults.selectedID}
        kind={ws.creating.kind}
        path={ws.creating.path}
        onclose={() => { ws.creating = null; ws.focusReader(); }}
        oncreated={(id, label) => {
          const kind = ws.creating?.kind;
          ws.creating = null;
          if (label) ws.flash(fmt(t.vault.created, { label }));
          if (id) ws.openIn(id, 'current', pn.activeLeafId, { tab: kind === 'project' ? 'home' : null });
        }}
        onflash={(t, tone) => ws.flash(t, tone)}
      />
    {/key}
  {/if}

  {#if adoptHost.req && AdoptDialog.current}
    {#key adoptHost.req}<AdoptDialog.current req={adoptHost.req} />{/key}
  {/if}

  {#if ws.projectPick && ProjectPicker.current}
    <ProjectPicker.current
      projects={ws.projectPick.projects}
      onpick={(path) => { const then = ws.projectPick?.then; ws.projectPick = null; then?.(path); }}
      onclose={() => { ws.projectPick = null; ws.focusReader(); }}
    />
  {/if}

  {#if readingUi.active && ReadingPill.current}
    <ReadingPill.current />
  {/if}

  {#if panel.open && SidePanel.current}
    <SidePanel.current />
  {/if}

  {#if cmd.hintsOpen}
    <HintOverlay.current root={cmd.hintRoot ?? (() => ws.rootEl)} split={cmd.hintSplit} onclose={cmd.closeHints} />
  {/if}

  {#if uiState.helpOpen && HelpOverlay.current}
    <HelpOverlay.current leader={cmd.eff.leader} onclose={() => (uiState.helpOpen = false)} />
  {/if}

  {#if uiState.createBookOpen && VaultCreateModal.current}
    <VaultCreateModal.current onclose={() => (uiState.createBookOpen = false)} onCreated={(id) => vaults.select(id)} />
  {/if}
</div>

<style>
  .vault-home {
    --mode: var(--mode-normal);
    /* Chrome heights: one compact top row, one note bar per pane. */
    --topbar-h: 38px;
    --notebar-h: 36px;
    height: 100vh;
    height: 100dvh;
    background: var(--surface-0);
    color: var(--color-text);
    display: flex;
    flex-direction: column;
  }
  .vault-home[data-vim='insert'] { --mode: var(--mode-insert); }
  .vault-home[data-vim='visual'] { --mode: var(--mode-visual); }
  .vault-home[data-vim='replace'] { --mode: var(--mode-replace); }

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
</style>
