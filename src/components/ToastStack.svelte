<script lang="ts">
  // Toast stack (lib/toasts.svelte.ts): bottom-centre, above the status
  // bar. This is the polite live region, there from the start so a screen
  // reader hears the first toast too; the toasts themselves (their
  // markup and motion) are a lazy chunk, fetched when the browser is idle.
  import { onMount } from 'svelte';
  import { toasts } from '../lib/toasts.svelte.ts';
  import { lazyComponent, whenIdle } from '../views/vault/lazy.svelte.ts';

  interface Props {
    /** Distance from the bottom of the viewport (px). */
    bottom?: number;
  }
  const { bottom = 40 }: Props = $props();

  const Items = lazyComponent(() => import('./ToastItems.svelte'));
  onMount(() => whenIdle(() => void Items.preload().catch(() => {})));
</script>

<div class="toast-stack" style="bottom: {bottom}px" role="status" aria-live="polite" data-testid="toast-stack">
  {#if (Items.ready || toasts.list.length) && Items.current}
    <Items.current />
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
    max-width: min(520px, calc(100vw - 32px));
  }
</style>
