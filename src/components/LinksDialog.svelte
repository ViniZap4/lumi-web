<script lang="ts">
  // The links helpers' confirmation (links contract §3–§4), lazy:
  //   convert — "Converter wikilinks em links markdown": how many links
  //             change, in how many notes, and the ones left as they
  //             are (missing / ambiguous) before anything is written;
  //   move    — "Atualizar N links em M notas" before a rename / move,
  //             with a checkbox to move without touching the links;
  //   moveAll — "Só mover" would break the note's own images here: every
  //             link, or cancel (focused: Enter twice changes nothing).
  // Enter confirms, Esc / q cancels; focus is trapped and restored.
  import { onMount, onDestroy } from 'svelte';
  import { captureFocus, isTextTarget, trapTab } from '../lib/list-keys.ts';
  import type { LinksDialog } from '../views/vault/links.svelte.ts';
  import { skipReason } from '../views/vault/links-copy.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  import tl from '../lib/i18n/catalog/links.ts';
  import tc from '../lib/i18n/catalog/common.ts';

  interface Props {
    dialog: LinksDialog;
    onclose: () => void;
  }
  const { dialog, onclose }: Props = $props();

  let panelEl = $state<HTMLElement | null>(null);
  let okEl = $state<HTMLButtonElement | null>(null);
  let cancelEl = $state<HTMLButtonElement | null>(null);
  const restoreFocus = captureFocus();

  const d = $derived(tl.dialog);

  function confirm(): void {
    if (dialog.busy) return;
    if (dialog.kind === 'convert') {
      if (dialog.converted === 0) return onclose();
      void dialog.run();
    } else if (dialog.kind === 'moveAll') dialog.resolve('rewrite');
    else dialog.resolve(dialog.rewrite ? 'rewrite' : 'skip');
  }

  function onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' || (e.key === 'q' && !e.ctrlKey && !e.metaKey && !e.altKey && !isTextTarget(e.target))) {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLInputElement && e.target.type !== 'checkbox')) {
      e.preventDefault();
      confirm();
    }
  }
  function onPanelKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (trapTab(e, panelEl)) return;
    onKey(e);
  }
  onMount(() => {
    window.addEventListener('keydown', onKey);
    (dialog.kind === 'moveAll' ? cancelEl : okEl)?.focus();
  });
  onDestroy(() => {
    window.removeEventListener('keydown', onKey);
    restoreFocus();
  });
</script>

<div class="overlay" role="presentation" onclick={onclose}>
  <div
    class="panel"
    role="dialog"
    aria-modal="true"
    aria-labelledby="links-dlg-title"
    tabindex="-1"
    bind:this={panelEl}
    onclick={(e) => e.stopPropagation()}
    onkeydown={onPanelKey}
    data-testid="links-dialog"
  >
    {#if dialog.kind === 'convert'}
      <h2 id="links-dlg-title">{d.convertTitle}</h2>
      <p class="scope">{fmt(dialog.scope === 'book' ? d.scopeBook : d.scopeNote, { title: dialog.title })}</p>
      {#if dialog.converted > 0}
        <p class="summary" data-testid="links-count">
          <strong>{plural(d.links, dialog.converted)}</strong>
          {plural(d.becomes, dialog.converted)} <code>{d.sample}</code>{#if dialog.scope === 'book'} {d.inNotes} <strong>{plural(tc.count.notes, dialog.notesChanged)}</strong>{/if}.
        </p>
        <p class="hint">{dialog.scope === 'book' ? d.hintBook : d.hintNote}</p>
      {:else}
        <p class="summary" data-testid="links-count">{dialog.skipped.length ? d.noneSafe : d.none}</p>
      {/if}
      {#if dialog.skipped.length}
        <details class="skipped" open={dialog.skipped.length <= 6}>
          <summary>{plural(d.skipped, dialog.skipped.length)}</summary>
          <ul data-testid="links-skipped">
            {#each dialog.skipped.slice(0, 200) as s, i (i)}
              <li>
                <code class="src">{s.text}</code>
                <span class="why">{skipReason(s.reason)}</span>
                {#if dialog.scope === 'book'}<span class="where">{s.note}:{s.line}</span>{:else}<span class="where">{fmt(d.line, { n: s.line })}</span>{/if}
              </li>
            {/each}
          </ul>
        </details>
      {/if}
    {:else if dialog.kind === 'moveAll'}
      <h2 id="links-dlg-title">{d.moveAllTitle}</h2>
      <p class="scope mono">{dialog.label}</p>
      <p class="hint" data-testid="links-move-all">{dialog.tooMany ? d.moveAllMany : d.moveAllOld} {fmt(d.moveAllAsk, { links: plural(d.links, dialog.links), notes: plural(tc.count.notes, dialog.notes) })}</p>
    {:else}
      <h2 id="links-dlg-title">{fmt(d.moveTitle, { links: plural(d.links, dialog.links), notes: plural(tc.count.notes, dialog.notes) })}</h2>
      <p class="scope mono">{dialog.label}</p>
      <p class="hint">{d.moveHint}</p>
      <label class="check">
        <input type="checkbox" checked={dialog.rewrite} onchange={(e) => { if (dialog.kind === 'move') dialog.rewrite = (e.currentTarget as HTMLInputElement).checked; }} data-testid="links-move-rewrite" />
        {d.rewrite}
      </label>
    {/if}
    {#if dialog.error}<div class="error" role="alert">{dialog.error}</div>{/if}
    <div class="actions">
      <button class="ui-btn ghost" type="button" bind:this={cancelEl} onclick={onclose} disabled={dialog.busy}>{tc.action.cancel}</button>
      <button class="ui-btn primary" type="button" bind:this={okEl} onclick={confirm} disabled={dialog.busy} data-testid="links-confirm">
        {#if dialog.busy}…{:else if dialog.kind === 'convert'}{dialog.converted > 0 ? d.convert : tc.action.close}{:else if dialog.kind === 'moveAll'}{d.moveAndUpdate}{:else}{dialog.rewrite ? d.moveAndUpdate : d.moveOnly}{/if}
      </button>
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-overlay-bg) 55%, rgba(0, 0, 0, 0.45));
    display: flex;
    align-items: center;
    justify-content: center;
    /* Above the floating explorer (280) that started a move. */
    z-index: 300;
    padding: 16px;
  }
  .panel {
    background: var(--color-background);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: 12px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
    width: min(520px, 100%);
    max-height: min(80vh, 640px);
    overflow: auto;
    padding: 20px 22px 16px;
    font-family: var(--font-ui);
    outline: none;
  }
  h2 { margin: 0 0 4px; font-size: 16px; font-weight: 650; }
  .scope { margin: 0 0 14px; color: var(--ink-3, var(--color-text-dim)); font-size: 12px; overflow-wrap: anywhere; }
  .mono { font-family: var(--font-mono); }
  .summary { margin: 0 0 6px; font-size: 14px; line-height: 1.5; }
  .summary code { font-size: 12px; }
  .hint { margin: 0 0 12px; color: var(--ink-3, var(--color-text-dim)); font-size: 12.5px; line-height: 1.5; }
  .skipped { margin: 4px 0 12px; font-size: 12.5px; }
  .skipped summary { cursor: pointer; color: var(--ink-2, var(--color-text)); margin-bottom: 6px; }
  .skipped ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow: auto; }
  .skipped li { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 10px; padding: 6px 8px; border-radius: 6px; background: var(--tint-hover, color-mix(in srgb, var(--color-text) 5%, transparent)); }
  .src { font-family: var(--font-mono); font-size: 12px; overflow-wrap: anywhere; }
  .why { color: var(--color-warning, #b98900); font-size: 11.5px; white-space: nowrap; }
  .where { grid-column: 1 / -1; color: var(--ink-3, var(--color-text-dim)); font-size: 11px; font-family: var(--font-mono); overflow-wrap: anywhere; }
  .check { display: flex; align-items: center; gap: 8px; font-size: 13.5px; margin: 4px 0 12px; cursor: pointer; }
  .error { color: var(--color-error); font-size: 12.5px; margin: 0 0 10px; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
</style>
