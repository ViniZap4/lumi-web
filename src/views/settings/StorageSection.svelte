<script lang="ts">
  // Settings → Offline & storage: space used, persistence, pending edits
  // and conflict copies.
  import { books } from '../../lib/books.svelte.ts';
  import { offline, bundleMarkdown, downloadText, exportFilename } from '../../lib/offline.svelte.ts';
  import { fmtBytes, type DeviceStorage } from './storage.svelte.ts';
  import type { ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const { show, storage }: { show: ShowRow; storage: DeviceStorage } = $props();
  const usage = $derived(storage.usage);
  const persisted = $derived(storage.persisted);
  const requestPersist = () => storage.requestPersist();

  const pendingHere = $derived(books.active?.vault_id ? offline.pendingNotes(books.active.vault_id).length : 0);
  function exportConflicts(): void {
    const items = offline.conflicts.map((c) => ({ vaultID: c.vaultID, noteID: c.noteID, title: c.title, text: c.text }));
    if (items.length) downloadText(exportFilename(items), bundleMarkdown(items));
  }
</script>

<section class="group" aria-labelledby="sec-storage">
  <h2 id="sec-storage">{t.storage.title}</h2>
  {#if show('storage')}
    <div class="row">
      <div class="row-text">
        <span class="row-title">{t.storage.used.title}</span>
        <span class="row-desc">{t.storage.used.desc}</span>
      </div>
      <span class="value">{usage ? fmt(t.storage.usedValue, { used: fmtBytes(usage.used), quota: fmtBytes(usage.quota) }) : '—'}</span>
    </div>
    <div class="row">
      <div class="row-text">
        <span class="row-title">{t.storage.keep.title}</span>
        <span class="row-desc">{persisted ? t.storage.keep.persisted : t.storage.keep.ask}</span>
      </div>
      {#if persisted}<span class="value ok">{t.storage.keep.persistent}</span>{:else}<button class="ui-btn sm" type="button" onclick={() => void requestPersist()}>{t.storage.keep.make}</button>{/if}
    </div>
    {#if books.active}
      <div class="row">
        <div class="row-text"><span class="row-title">{fmt(t.storage.pending.title, { book: books.active.name })}</span><span class="row-desc">{t.storage.pending.desc}</span></div>
        <span class="value">{pendingHere}</span>
      </div>
    {/if}
  {/if}
  {#if show('conflicts')}
    <div class="row">
      <div class="row-text"><span class="row-title">{t.storage.conflicts.title}</span><span class="row-desc">{t.storage.conflicts.desc}</span></div>
      <span class="row-ctl">
        <span class="value">{offline.conflicts.length}</span>
        <button class="ui-btn sm" type="button" disabled={offline.conflicts.length === 0} onclick={exportConflicts}>{t.storage.conflicts.download}</button>
      </span>
    </div>
  {/if}
</section>
