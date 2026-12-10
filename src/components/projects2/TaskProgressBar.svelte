<script lang="ts">
  // Segmented task progress (SPEC-QUADRO-VIVO §6.2): done `success`, doing
  // `accent`, to-do `muted`, widths proportional, and the text always
  // beside it ("2/4 · 1 fazendo"): colour is never the only carrier.
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    done: number;
    doing: number;
    todo: number;
    canceled?: number;
    /** Panel / header: also "1 cancelada". */
    full?: boolean;
  }
  const { done, doing, todo, canceled = 0, full = false }: Props = $props();
  const total = $derived(done + doing + todo);
</script>

{#if total > 0}
  <div class="tpb" data-testid="task-progress">
    <div class="tpb-bar" aria-hidden="true">
      <i class="d" style="flex-grow: {done}"></i><i class="g" style="flex-grow: {doing}"></i><i class="t" style="flex-grow: {todo}"></i>
    </div>
    <div class="tpb-text">
      <span class="d">{fmt(tq.progress.ratio, { done, total })}</span>
      {#if doing}<span class="g">{plural(tq.progress.doing, doing)}</span>{/if}
      {#if full && canceled}<span>{plural(tq.progress.canceled, canceled)}</span>{/if}
    </div>
  </div>
{/if}

<style>
  .tpb { margin-top: 7px; }
  .tpb-bar { display: flex; gap: 2px; height: 4px; }
  .tpb-bar i { display: block; height: 100%; border-radius: 2px; flex-basis: 0; transition: flex-grow 420ms var(--spring-glide, ease), opacity 200ms; }
  .tpb-bar i[style='flex-grow: 0'] { opacity: 0; }
  .tpb-bar .d { background: var(--ok); }
  .tpb-bar .g { background: var(--color-accent, var(--accent)); }
  .tpb-bar .t { background: color-mix(in oklch, var(--ink-3) 45%, transparent); }
  .tpb-text { display: flex; gap: 8px; margin-top: 4px; font: 10.5px var(--font-mono); color: var(--ink-3); }
  .tpb-text .d { color: var(--ok); }
  .tpb-text .g { color: var(--color-accent, var(--accent)); }
  :global([data-motion='reduce']) .tpb-bar i { transition: none; }
</style>
