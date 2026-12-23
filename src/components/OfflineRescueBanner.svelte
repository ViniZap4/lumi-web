<script lang="ts">
  // Unsent text taken off the disk by a server-initiated wipe
  // (session.ended, vault.revoked). Held in memory only: download it or
  // discard it. Closing the tab discards it too.
  import { offline, bundleMarkdown, downloadText, exportFilename } from '../lib/offline.svelte.ts';

  import { lazyComponent } from '../views/vault/lazy.svelte.ts';
  const LackingNotes = lazyComponent(() => import('./LackingNotes.svelte'));
  import { plural } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/sync.ts';

  function reason(r: string): string {
    return r === 'session_ended' || r === 'revoked' || r === 'signed_out' || r === 'refused' ? t.rescue[r] : t.rescue.erased;
  }
</script>

{#if offline.lacks.length > 0 && LackingNotes.current}<LackingNotes.current />{/if}
<div class="stack">
{#if offline.unerased.length}
  <div class="rescue" role="alert" data-testid="wipe-unerased">
    <span>{t.rescue.unerased}</span>
    <button type="button" class="link-button" onclick={() => (offline.unerased = [])}>{t.banner.ok}</button>
  </div>
{/if}
{#each offline.offers as r (r.id)}
  <div class="rescue" role="alert" data-testid="offline-rescue">
    <span>
      {reason(r.reason)}.{#if r.items.length}{' '}{plural(t.rescue.lost, r.items.length)}{/if}{#if r.withheld}{' '}<span data-testid="rescue-withheld">{plural(t.rescue.withheld, r.withheld)}</span>{/if}{#if r.unread}{' '}<span data-testid="rescue-unread">{t.rescue.unread}</span>{/if}
    </span>
    <span class="actions">
      {#if r.items.length}<button type="button" class="link-button" onclick={() => downloadText(exportFilename(r.items), bundleMarkdown(r.items))}>{t.rescue.download}</button>{/if}
      <button type="button" class="link-button" onclick={() => offline.dismissRescue(r.id)}>{r.items.length ? t.rescue.discard : t.banner.ok}</button>
    </span>
  </div>
{/each}
</div>

<style>
  .stack {
    position: fixed;
    left: 50%;
    bottom: 1rem;
    transform: translateX(-50%);
    width: max-content;
    max-width: min(40rem, 92vw);
    z-index: 300;
    display: grid;
    gap: 0.5rem;
  }
  .rescue {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    padding: 0.6rem 0.8rem;
    font-size: 0.82rem;
    background: var(--color-background);
    color: var(--color-text);
    border: 1px solid var(--color-warning, var(--color-error));
    border-radius: 6px;
  }
  .actions { display: inline-flex; gap: 0.25rem; white-space: nowrap; }
  .link-button {
    background: transparent;
    border: none;
    color: var(--color-secondary);
    font-family: inherit;
    font-size: 0.82rem;
    cursor: pointer;
  }
</style>
