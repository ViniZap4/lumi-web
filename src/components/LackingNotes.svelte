<script lang="ts">
  // Notes of this device that the open book's server does not have, after it
  // was restored from a backup (note-loss.ts `onFullList`). Nothing is sent
  // or deleted by itself: each goes as a new note only when asked.
  import { tick } from 'svelte';
  import { books } from '../lib/books.svelte.ts';
  import { notes } from '../lib/notes.svelte.ts';
  import { offline, downloadText, exportFilename } from '../lib/offline.svelte.ts';
  import { errorMessage } from '../lib/error-message.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/syncPanel.ts';

  const vaultID = $derived(books.active?.vault_id ?? null);
  const list = $derived(offline.lacks.filter((l) => l.vaultID === vaultID && l.scope === offline.scopeForVault(l.vaultID)));
  let busy = $state(false);
  let failed = $state<string | null>(null);
  /** Where the note would go instead, waiting for a yes. */
  let ask = $state.raw<{ noteID: string; folder: string; missing?: boolean } | null>(null);
  let question = $state<HTMLElement | null>(null);
  let root = $state<HTMLElement | null>(null);

  const folderOf = (path = ''): string => path.slice(0, Math.max(0, path.lastIndexOf('/')));

  async function send(l: (typeof list)[number], to?: string): Promise<void> {
    if (busy) return;
    busy = true;
    failed = null;
    try {
      const r = await offline.sendAsNew(l, to);
      ask = r.kind === 'ask' ? { ...r, noteID: l.noteID } : null;
      if (r.kind === 'ask') {
        await tick();
        // The question, not its button: an Enter still held answers nothing.
        question?.focus();
        return;
      }
      if (r.kind === 'hidden') failed = fmt(t.lacking.hidden, { folder: r.folder });
      else if (r.kind !== 'sent') failed = t.lacking[r.kind];
      void notes.refresh();
      // Its row is gone: on to the next one.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) root?.querySelector('button')?.focus();
      });
    } catch (e) {
      failed = fmt(t.lacking.failed, { why: errorMessage(e) });
    } finally {
      busy = false;
    }
  }

  // What was said is about the book it was said in.
  $effect(() => {
    void vaultID;
    failed = null;
    ask = null;
  });

  function later(): void {
    failed = null;
    if (vaultID) offline.dismissLacks(vaultID);
  }

  async function cancel(e: Event): Promise<void> {
    const row = (e.currentTarget as HTMLElement).closest('li');
    ask = null;
    await tick();
    row?.querySelector('button')?.focus();
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    void cancel(e);
  }

  async function download(l: (typeof list)[number]): Promise<void> {
    const item = await offline.lackingText(l);
    if (item) downloadText(exportFilename([item]), item.text);
  }
</script>

{#if vaultID && (list.length > 0 || failed)}
  <div class="lacking" role="region" aria-label={list.length ? plural(t.lacking.lead, list.length) : failed} data-testid="lacking-notes" bind:this={root}>
    {#if list.length}<p role="status">{plural(t.lacking.lead, list.length)}</p>{/if}
    {#if failed}<p class="failed" role="alert">{failed}</p>{/if}
    <ul>
      {#each list as l (l.noteID)}
        <li>
          <span class="title">{l.title}{#if folderOf(l.path)} <span class="where">{folderOf(l.path)}</span>{/if}</span>
          <button type="button" class="ui-link" aria-disabled={busy} aria-label="{t.lacking.send}: {l.title}" onclick={() => void send(l)}>{t.lacking.send}</button>
          <button type="button" class="ui-link" aria-label="{t.lacking.download}: {l.title}" onclick={() => void download(l)}>{t.lacking.download}</button>
          {#if ask?.noteID === l.noteID}
            {@const to = ask.folder}
            <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
            <div class="ask" role="group" aria-label={l.title} data-testid="lacking-ask" onkeydown={onKey}>
              <p tabindex="-1" bind:this={question}>{to ? fmt(ask.missing ? t.lacking.askFolder : t.lacking.askSame, { folder: to }) : t.lacking.askRoot}</p>
              <button type="button" class="ui-link" aria-disabled={busy} onclick={() => void send(l, to)}>{to ? fmt(t.lacking.toFolder, { folder: to }) : t.lacking.toRoot}</button>
              <button type="button" class="ui-link" onclick={(e) => void cancel(e)}>{t.lacking.cancel}</button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    <button type="button" class="ui-link" onclick={later}>{list.length ? t.lacking.later : t.lacking.close}</button>
  </div>
{/if}

<style>
  .lacking {
    position: fixed;
    left: 50%;
    bottom: 1rem;
    transform: translateX(-50%);
    width: min(36rem, 92vw);
    z-index: 299;
    padding: var(--sp-3);
    font-size: var(--text-sm);
    background: var(--color-background);
    color: var(--color-text);
    border: 1px solid var(--color-warning);
    border-radius: 6px;
  }
  p { margin: 0 0 var(--sp-2); }
  .failed { color: var(--color-error); }
  ul { margin: 0 0 var(--sp-2); padding: 0; list-style: none; max-height: 30vh; overflow: auto; }
  .where { color: var(--ink-3); font-size: var(--text-xs); }
  .ask { flex-basis: 100%; display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-3); }
  .ask p { flex-basis: 100%; margin: 0; }
  .ask p:focus { outline: none; box-shadow: 0 0 0 2px var(--ring); border-radius: 4px; }
  li { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: baseline; padding: 2px 0; }
  .title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
