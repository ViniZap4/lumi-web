<script lang="ts">
  // Sharing: provenance of a copied book and "Send a copy".
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { fmtDate } from './format.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
</script>

<div class="body" role="tabpanel" id="vs-panel-sharing" aria-labelledby="vs-tab-sharing">
  {#if vaults.selected?.copied_from}
    <p class="hint provenance">{fmt(tb.sharing.provenance, { slug: vaults.selected.copied_from.slug, date: fmtDate(vaults.selected.copied_from.copied_at) })}</p>
  {/if}

  <h3>{tb.sharing.title}</h3>
  {#if !s.canExport}
    <div class="placeholder">{tb.sharing.noPermission}</div>
  {:else}
    <p class="hint">{tb.sharing.hint}</p>
    <form class="create-form" onsubmit={s.submitCopy}>
      <label>
        {tb.sharing.recipient}
        <input
          class="input"
          type="text"
          placeholder={tb.sharing.recipientPlaceholder}
          bind:value={s.copyUsername}
          disabled={s.copySubmitting}
        />
      </label>
      {#if s.copyError}<div class="error">{s.copyError}</div>{/if}
      <div class="form-actions">
        <button
          class="primary"
          type="submit"
          disabled={s.copySubmitting || !s.copyUsername.trim()}
        >{s.copySubmitting ? '…' : tb.sharing.send}</button>
      </div>
    </form>
    {#if s.copySent}
      <div class="success">{fmt(tb.sharing.sent, { name: s.copySent.name, slug: s.copySent.slug, user: s.copySent.recipient })}</div>
    {/if}
  {/if}
</div>
