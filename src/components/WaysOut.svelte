<script lang="ts">
  // The quiet "ways out" line (book backdrop and Início, HOME2/HOME3):
  // each way a key hint plus a word, each a button. Keys hide on narrow
  // screens.
  export interface Way {
    keys: string;
    label: string;
    run: () => void;
    testid?: string;
  }
  const { items, label }: { items: readonly Way[]; label: string } = $props();
</script>

<p class="q-keys" aria-label={label}>
  {#each items as w (w.keys)}
    <button type="button" class="q-key" onclick={w.run} data-testid={w.testid}><kbd>{w.keys}</kbd> {w.label}</button>
  {/each}
</p>

<style>
  .q-keys { display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); margin: var(--sp-2) 0 0; }
  .q-key { display: inline-flex; align-items: center; gap: 6px; padding: 2px 4px; margin-left: -4px; border: 0; border-radius: var(--radius-sm); background: none; color: var(--ink-3); font: inherit; font-family: var(--font-mono); font-size: var(--text-xs); cursor: pointer; }
  .q-key:hover { color: var(--color-text); background: var(--tint-hover); }
  .q-key:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  @media (max-width: 720px) {
    .q-key kbd { display: none; }
  }
</style>
