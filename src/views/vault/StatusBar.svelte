<script lang="ts">
  // The bottom bar (one bar, not two): the which-key legend on the left;
  // on the right, compact, the vim mode, zoom, counts or editor stats and
  // the live sync state.
  import { notes } from '../../lib/notes.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import ModePill from '../../components/ModePill.svelte';
  import CommandLegend from '../../components/CommandLegend.svelte';
  import { vimModeLabel } from './edit.svelte.ts';
  import { useWorkspace } from './context.ts';
  import { fmt, plural, formatDate } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/sync.ts';
  import tb from '../../lib/i18n/catalog/books.ts';
  import { accounts } from '../../lib/accounts.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import tc from '../../lib/i18n/catalog/common.ts';

  const ws = useWorkspace();
  const { cmd, edit: ed } = ws;
  const path = $derived(ws.fmtPath());
</script>

<footer class="statusbar" data-testid="editor-status">
  <!-- One bottom bar: the commands on the left, the essential status
       compact on the right. The location lives in the top bar. -->
  {#if editorSettings.value.legend}
    <span class="sb-legend"><CommandLegend embedded items={cmd.legendItems} pending={cmd.legendPending} mode={ed.mode && ed.session && cmd.eff.vim && !ws.explorer.fx ? null : cmd.legendMode} onaction={cmd.onLegendAction} onmore={() => (uiState.helpOpen = true)} /></span>
  {:else}
    <span class="sb-spacer"></span>
  {/if}
  <span class="sb-status">
    {#if ed.mode && ed.session && cmd.eff.vim}
      <ModePill mode={ed.vimState.mode} label={vimModeLabel(ed.vimState.mode, ed.vimState.sub)} />
      {#if ed.vimState.pending && !editorSettings.value.legend}<span class="sb-pending">{ed.vimState.pending}</span>{/if}
    {/if}
    {#if ws.nav?.notice}<span class="sb-item sb-nav" role="status" data-testid="nav-notice">{ws.nav.notice}</span>{/if}
    {#if ws.panes.zoomed}<button type="button" class="sb-zoom" onclick={() => ws.panes.toggleZoom()} title={t.status.zoomTitle} data-testid="status-zoom">{t.status.zoomed}</button>{/if}
    {#if !ed.mode}
      <span class="sb-item" aria-live="off" title={path}>{plural(tc.count.notes, notes.list.length)}{notes.loadingMore ? '…' : ''}</span>
      {#if notes.stale}<span class="sb-item stale" data-testid="list-stale" title={t.status.staleTitle}>{notes.staleAt ? fmt(t.status.staleListAt, { at: formatDate(notes.staleAt, { dateStyle: 'short', timeStyle: 'medium' }) }) : t.status.staleList}</span>{/if}
      {#if ws.explorer.yanked}<span class="sb-item">{fmt(t.status.yanked, { name: ws.explorer.yanked.name })}</span>{/if}
    {/if}
    {#if ed.mode && ed.session}
      {@const s = ed.session}
      {#if ed.stats}
        <span class="sb-item" title={fmt(t.status.lnCol, { line: ed.stats.line, col: ed.stats.col })}>{plural(t.status.words, ed.stats.words)}</span>
        <span class="sb-item">{ed.stats.line}:{ed.stats.col}</span>
      {/if}
      <span class="sb-item sync" class:pending={s.pending} class:offline={!s.pending && !s.liveSynced} data-testid="editor-sync-state" title={s.persistence?.canStore ? t.status.liveTitleOffline : t.status.liveTitle}>
        {s.pending
          ? accounts.list.length > 1 ? fmt(tb.account.unsentAs, { account: '@' + books.usernameFor(s.vaultID) }) : t.status.pendingSync
          : s.liveSynced
            ? t.status.savedLive
            : s.persistence?.canStore
              ? t.status.offlineDevice
              : t.status.offlineTab}
      </span>
    {/if}
  </span>
  <button class="sb-help" type="button" onclick={() => (uiState.helpOpen = true)} title={t.status.help}>?</button>
</footer>

<style>
  .statusbar {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    height: var(--bar-h);
    padding: 0 0 0 var(--sp-2);
    border-top: 1px solid var(--hairline-soft);
    background: color-mix(in oklch, var(--surface-1) 50%, var(--surface-0));
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    color: var(--ink-3);
    white-space: nowrap;
    overflow: hidden;
    font-variant-numeric: tabular-nums;
  }
  .sb-pending { color: var(--color-warning); font-weight: 600; }
  .sync::before {
    content: '';
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-right: 6px;
    border-radius: 50%;
    background: var(--color-accent);
    box-shadow: 0 0 6px color-mix(in oklch, var(--color-accent) 60%, transparent);
    vertical-align: 1px;
    transition: background var(--dur-fade) var(--ease);
  }
  .sync.pending::before { background: var(--color-warning); animation: sync-breathe 1.6s var(--ease-breath) infinite; }
  .sync.offline::before { background: var(--ink-4); box-shadow: none; }
  .sb-spacer { flex: 1; }
  .sb-item { flex: none; }
  .stale { color: var(--color-warning); font-size: var(--text-xs); }
  .sb-legend { flex: 1; min-width: 0; display: flex; align-self: stretch; align-items: center; }
  .sb-status { flex: none; display: flex; align-items: center; gap: var(--sp-3); padding-right: var(--sp-2); }
  .sb-legend > :global(.legend) { height: 100%; }
  .sb-help {
    align-self: stretch;
    width: 28px;
    border: none;
    border-left: 1px solid var(--hairline-soft);
    background: transparent;
    color: var(--ink-3);
    font-family: var(--font-mono);
    cursor: pointer;
    transition: background var(--dur-tap) var(--ease), color var(--dur-fade) var(--ease);
  }
  .sb-help:hover { color: var(--color-text); background: var(--tint-hover); }

  /* zoom (tmux): the status line's badge */
  .sb-zoom {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 16px;
    padding: 0 7px;
    border: none;
    border-radius: var(--radius-pill);
    background: var(--accent-soft);
    color: var(--accent-ink);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    font-weight: 600;
    letter-spacing: 0.02em;
    cursor: pointer;
    animation: badge-in var(--spring-bouncy-ms) var(--spring-bouncy) both;
  }
  .sb-zoom::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: currentColor; box-shadow: 0 0 6px currentColor; }
  @keyframes badge-in { from { opacity: 0; transform: scale(0.7); } }

  @media (max-width: 720px) {
    .sb-item:not(.sync):not(.stale) { display: none; }
  }
</style>
