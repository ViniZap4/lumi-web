<script lang="ts" generics="T">
  // A fixed-row-height windowed list (PERF-BUDGETS §3.6). The keyboard
  // cursor lives with the owner: it calls `reveal(i)` to scroll a row in.
  import type { Snippet } from 'svelte';
  import { scrollFor, windowOf } from '../../lib/projects2/virtual.ts';

  interface Props {
    items: readonly T[];
    rowH: number;
    keyOf: (it: T, i: number) => string;
    row: Snippet<[T, number]>;
    label: string;
    /** The id of the cursor row (aria-activedescendant). */
    active?: string;
    onscrolled?: () => void;
  }
  const { items, rowH, keyOf, row, label, active, onscrolled }: Props = $props();

  let el = $state<HTMLElement | null>(null);
  let top = $state(0);
  let vh = $state(480);
  let raf = 0;
  const win = $derived(windowOf(top, vh, items.length, rowH));
  const slice = $derived(items.slice(win.start, win.end));

  function onscroll(): void {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      top = el?.scrollTop ?? 0;
      onscrolled?.();
    });
  }

  /** Scrolls row `i` into view. */
  export function reveal(i: number): void {
    if (!el) return;
    const to = scrollFor(i, el.scrollTop, el.clientHeight || vh, rowH, 0);
    if (to != null) {
      el.scrollTop = to;
      top = to;
    }
  }
  export function page(): number {
    return Math.max(1, Math.floor((el?.clientHeight ?? vh) / rowH / 2));
  }
</script>

<div class="vl" bind:this={el} bind:clientHeight={vh} {onscroll} role="listbox" tabindex="-1" aria-label={label} aria-activedescendant={active} aria-multiselectable="true">
  <div class="vl-sizer" style="height: {items.length * rowH}px">
    <div class="vl-win" style="transform: translateY({win.start * rowH}px)">
      {#each slice as it, i (keyOf(it, win.start + i))}
        {@render row(it, win.start + i)}
      {/each}
    </div>
  </div>
</div>

<style>
  .vl { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; position: relative; outline: none; contain: strict; overscroll-behavior: contain; }
  .vl-sizer { position: relative; width: 100%; }
  .vl-win { position: absolute; top: 0; left: 0; right: 0; will-change: transform; }
</style>
