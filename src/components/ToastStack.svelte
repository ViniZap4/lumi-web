<script module lang="ts">
  import { lazyComponent, whenIdle } from '../views/vault/lazy.svelte.ts';

  // One for the app: the next view has it from its first toast.
  const Items = lazyComponent(() => import('./ToastItems.svelte'));
</script>

<script lang="ts">
  // Toast stack (lib/toasts.svelte.ts): bottom-centre, above the status
  // bar; at the top while a conversation sheet is open. This is the polite
  // live region, there from the start so a screen reader hears the first
  // toast too. The look and motion of the toasts are a lazy chunk, but no
  // message waits for it: until it is in, or when it cannot load, they are
  // drawn plainly here, with all their buttons.
  import { onMount } from 'svelte';
  import { toasts } from '../lib/toasts.svelte.ts';
  import tSync from '../lib/i18n/catalog/sync.ts';

  interface Props {
    /** Distance from the bottom of the viewport (px). */
    bottom?: number;
  }
  const { bottom = 40 }: Props = $props();

  const fetchItems = (): void => void Items.preload().catch(() => {});
  onMount(() => whenIdle(fetchItems));
  // Each new toast tries again after a failure.
  $effect(() => {
    if (toasts.list.length && !Items.ready) fetchItems();
  });

  // What was drawn plainly stays so until it leaves: changing its nodes
  // would announce it again and drop the focus of its buttons.
  let last = 0;
  const plainUntil = $derived.by(() => {
    if (Items.ready) return last;
    last = toasts.list.at(-1)?.id ?? last;
    return Infinity;
  });
</script>

<div class="toast-stack" style="bottom: {bottom}px" role="status" aria-live="polite" aria-atomic="false" data-testid="toast-stack">
  {#each toasts.list.filter((t) => t.id <= plainUntil) as t (t.id)}
    {@const acts = t.actions ?? (t.action ? [t.action] : [])}
    <div class="plain {t.tone}" data-testid="toast">
      <span>{t.text}</span>
      {#each acts as a (a.label)}
        <button type="button" class="ui-btn sm" data-testid="toast-action" onclick={() => { toasts.dismiss(t.id); a.run(); }}>{a.label}</button>
      {/each}
      <button type="button" class="ui-btn ghost sm" aria-label={tSync.toast.dismiss} onclick={() => toasts.dismiss(t.id)}>×</button>
    </div>
  {/each}
  {#if Items.ready && Items.current}
    <Items.current after={plainUntil} />
  {/if}
</div>

<style>
  .toast-stack {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    z-index: 420;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    pointer-events: none;
    width: max-content;
    max-width: min(520px, calc(100vw - 32px));
  }
  /* An open conversation sheet has its actions down there. */
  :global(body:has(.qc-sheet)) .toast-stack { top: 8px; bottom: auto !important; }
  .plain {
    pointer-events: auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding: 4px 6px 4px 14px;
    border: 1px solid var(--hairline);
    border-radius: 16px;
    background: var(--glass-bg-strong);
    color: var(--color-text);
    box-shadow: var(--elev-3);
    font: var(--text-xs) var(--font-ui);
  }
  .plain.warn { border-color: var(--color-warning); }
  .plain.error { border-color: var(--color-error); }
</style>
