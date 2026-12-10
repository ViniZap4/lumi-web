<script lang="ts">
  // The flow-aware move picker (SPEC-QUADRO-VIVO §4.3, `m` / `gS`): a
  // popover beside the card titled "mover para", in-flow stages first,
  // then out-of-flow, cancelled last; `1`–`9` pick at once, `j/k` move,
  // `Enter` picks, `Esc` closes. No scrim: the board keeps its place.
  import { onMount, tick } from 'svelte';
  import { animate, SPRING } from '../../lib/motion.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  export interface FlowPickItem {
    id: string;
    name: string;
    color: string;
    /** true: "fora do fluxo"; false: "no fluxo"; null: no tag (cancel / reopen). */
    off: boolean | null;
  }
  interface Props {
    title: string;
    items: readonly FlowPickItem[];
    /** Where the card is (viewport px): the popover sits beside it. */
    anchor: { left: number; top: number; right: number; bottom: number } | null;
    onpick: (id: string) => void;
    onclose: () => void;
  }
  const { title, items, anchor, onpick, onclose }: Props = $props();
  let at = $state(0);
  let el = $state<HTMLElement | null>(null);

  const pos = $derived.by(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const h = typeof window !== 'undefined' ? window.innerHeight : 800;
    const a = anchor ?? { left: w / 2 - 130, right: w / 2 - 130, top: h / 3, bottom: h / 3 };
    const left = a.right + 10 + 260 > w ? Math.max(8, a.left - 270) : a.right + 10;
    return { left, top: Math.max(8, Math.min(a.top, h - 40 - items.length * 32 - 40)) };
  });

  onMount(() => {
    void tick().then(() => el?.focus({ preventScroll: true }));
    animate(el, [{ opacity: 0, transform: 'scale(.96) translateY(-4px)' }, { opacity: 1, transform: 'none' }], 160, SPRING.bouncy.easing);
  });

  function key(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const n = items.length;
    if (e.key === 'Escape' || e.key === 'q') onclose();
    else if (e.key === 'j' || e.key === 'ArrowDown') at = n ? (at + 1) % n : 0;
    else if (e.key === 'k' || e.key === 'ArrowUp') at = n ? (at - 1 + n) % n : 0;
    else if (e.key === 'Enter') items[at] && onpick(items[at].id);
    else if (/^[1-9]$/.test(e.key)) {
      const it = items[Number(e.key) - 1];
      if (it) onpick(it.id);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="fp" bind:this={el} role="listbox" tabindex="0" aria-label={title} style="left: {pos.left}px; top: {pos.top}px" onkeydown={key} onfocusout={(e) => { if (!el?.contains(e.relatedTarget as Node)) onclose(); }} data-testid="flow-picker">
  <div class="fp-head">{title}</div>
  {#each items as it, i (it.id)}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div class="fp-opt" class:sel={i === at} class:off={it.off === true} role="option" tabindex="-1" aria-selected={i === at} style="--tone: {it.color}" onclick={() => onpick(it.id)} onmouseenter={() => (at = i)}>
      <kbd>{i < 9 ? i + 1 : ''}</kbd><span class="dot"></span><span class="nm">{it.name}</span>
      {#if it.off !== null}<small>{it.off ? tq.move.outFlow : tq.move.inFlow}</small>{/if}
    </div>
  {/each}
</div>

<style>
  .fp {
    position: fixed;
    z-index: 280;
    min-width: 240px;
    padding: 6px;
    border-radius: 11px;
    background: var(--glass-bg-strong, var(--surface-2));
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline);
    box-shadow: var(--elev-3);
    font-size: var(--text-sm);
    outline: none;
    transform-origin: top left;
  }
  .fp-head { font: 10.5px var(--font-mono); color: var(--ink-3); padding: 4px 8px 6px; text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .fp-opt { display: flex; gap: 8px; align-items: center; padding: 6px 8px; border-radius: 7px; cursor: pointer; }
  .fp-opt.sel { background: var(--accent-wash); }
  .fp-opt kbd { min-width: 18px; text-align: center; font: 11px var(--font-mono); padding: 0 4px; border-radius: 4px; background: var(--surface-2); border: 1px solid var(--hairline); color: var(--ink-2); }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--tone); flex: none; }
  .nm { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  small { color: var(--ink-3); font-size: 11px; }
  .fp-opt.off small { color: var(--color-warning); }
</style>
