<script lang="ts">
  // Book-level notices under the top bar: the offline hint, conflict
  // copies of notes deleted on the server, and the books store's
  // banners (dedupe, renames), and the AI notice of a shared book with
  // AI on (SPEC-AI §4.1: every member sees it; dismissible per tab).
  import { untrack } from 'svelte';
  import { books } from '../../lib/books.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { aiShell } from '../../lib/ai-shell.svelte.ts';
  import { offline } from '../../lib/offline.svelte.ts';
  import { exportAllConflicts } from './conflicts.ts';
  import { useWorkspace } from './context.ts';
  import { plural } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/sync.ts';

  const ws = useWorkspace();
  const orphans = $derived(ws.orphanConflicts);

  $effect(() => {
    const v = vaults.selectedID;
    if (v) untrack(() => void aiShell.checkPolicy(v, books.clientForVault(v)));
  });
  const aiBanner = $derived(aiShell.banner(vaults.selectedID));
  function openAISettings(): void {
    uiState.openBookSettings('ai');
  }
</script>

{#if ws.explorer.offlineHint}
  <div class="banner" role="status" data-testid="offline-hint">{ws.explorer.offlineHint}</div>
{/if}
{#if orphans.length > 0}
  <div class="banner conflict" role="status" data-testid="orphan-conflicts">
    <span>
      {plural(t.conflict.orphans, orphans.length, { titles: orphans.map((c) => c.title || c.noteID).join(', ') })}
    </span>
    <span class="banner-actions">
      <button class="ui-btn sm" type="button" onclick={() => exportAllConflicts(orphans)}>{t.conflict.download}</button>
      <button class="ui-btn sm ghost" type="button" onclick={() => { for (const c of orphans) void offline.discardConflict(c.id); }}>{t.conflict.discard}</button>
    </span>
  </div>
{/if}
{#if aiBanner && vaults.selectedID}
  <div class="banner" role="status" data-testid="ai-banner">
    <span>{aiBanner}</span>
    <span class="banner-actions">
      <button class="ui-btn sm ghost" type="button" onclick={openAISettings}>{t.banner.bookSettings}</button>
      <button class="ui-btn sm ghost" type="button" aria-label={t.banner.hideAi} onclick={() => vaults.selectedID && aiShell.dismiss(vaults.selectedID)}>{t.banner.ok}</button>
    </span>
  </div>
{/if}
{#each books.banners as b (b.id)}
  <div class="banner" role="status">
    <span>{b.text}</span>
    <button class="ui-btn sm ghost" type="button" onclick={() => books.dismissBanner(b.id)}>{b.kind === 'dedupe' ? t.banner.keep : t.banner.ok}</button>
  </div>
{/each}

<style>
  .banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--sp-3);
    flex-wrap: wrap;
    margin: var(--sp-1) var(--sp-2) 0;
    padding: 3px var(--sp-1) 3px var(--sp-3);
    min-height: 28px;
    background: var(--accent-wash);
    border: 1px solid var(--accent-soft);
    border-radius: var(--radius);
    font-size: var(--text-xs);
    animation: settle-in var(--spring-gentle-ms) var(--spring-gentle) both;
  }
  .banner.conflict {
    background: color-mix(in oklch, var(--color-warning) 10%, transparent);
    border-color: color-mix(in oklch, var(--color-warning) 40%, transparent);
  }
  .banner-actions { display: inline-flex; gap: var(--sp-1); flex-wrap: wrap; }
</style>
