<script module lang="ts">
  export interface ItemAction {
    id: string;
    label: string;
    keys?: string;
    disabled?: boolean;
    run: () => void;
  }
</script>

<script lang="ts">
  // A small action menu for an agenda / calendar / Início item (right
  // click or the row's ⋯): Abrir, Abrir ao lado, Transformar em nota…
  // j/k or ↑/↓ move, Enter runs, Esc closes; the first item takes focus.
  import { onMount, onDestroy } from 'svelte';
  import { captureFocus } from '../../lib/list-keys.ts';
  import { heldOnce } from '../../lib/held-key.ts';

  interface Props {
    x: number;
    y: number;
    actions: ItemAction[];
    onclose: () => void;
  }
  const { x, y, actions, onclose }: Props = $props();

  const restore = captureFocus();
  let el = $state<HTMLElement | null>(null);
  let cursor = $state(0);
  const enabled = $derived(actions.map((a, i) => (a.disabled ? -1 : i)).filter((i) => i >= 0));

  function focusAt(i: number): void {
    cursor = i;
    el?.querySelectorAll<HTMLButtonElement>('button')[i]?.focus();
  }
  function step(d: number): void {
    if (!enabled.length) return;
    const k = enabled.indexOf(cursor);
    focusAt(enabled[(k + d + enabled.length) % enabled.length]);
  }
  function run(a: ItemAction): void {
    if (a.disabled) return;
    onclose();
    a.run();
  }
  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (heldOnce(e)) return;
    if (e.key === 'Escape' || e.key === 'q') {
      e.preventDefault();
      onclose();
    } else if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      step(1);
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      step(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const a = actions[cursor];
      if (a) run(a);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      step(e.shiftKey ? -1 : 1);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // The letter shown on a row runs it (keyboard pass 2026-12-03).
      const a = actions.find((x) => x.keys === e.key && !x.disabled);
      e.preventDefault();
      if (a) run(a);
    }
  }
  const outside = (e: PointerEvent) => {
    if (el && !el.contains(e.target as Node)) onclose();
  };
  onMount(() => {
    if (enabled.length) focusAt(enabled[0]);
    setTimeout(() => window.addEventListener('pointerdown', outside, true));
  });
  onDestroy(() => {
    window.removeEventListener('pointerdown', outside, true);
    restore();
  });
  const left = $derived(Math.max(8, Math.min(x, (typeof window !== 'undefined' ? window.innerWidth : 1024) - 240)));
  const top = $derived(Math.max(8, Math.min(y, (typeof window !== 'undefined' ? window.innerHeight : 768) - 40 * actions.length - 16)));
</script>

<div class="im" role="menu" tabindex="-1" bind:this={el} style="left: {left}px; top: {top}px" onkeydown={onkey} data-testid="item-menu">
  {#each actions as a, i (a.id)}
    <button type="button" role="menuitem" class="im-it" disabled={a.disabled} tabindex={i === cursor ? 0 : -1} onclick={() => run(a)} onfocus={() => (cursor = i)} data-testid="item-menu-{a.id}">
      <span>{a.label}</span>{#if a.keys}<kbd>{a.keys}</kbd>{/if}
    </button>
  {/each}
</div>

<style>
  .im {
    position: fixed;
    z-index: 320;
    min-width: 200px;
    max-width: 260px;
    background: var(--color-background);
    border: 1px solid var(--color-border);
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.28);
    padding: 4px;
    display: flex;
    flex-direction: column;
    font-family: var(--font-ui);
    outline: none;
    transform-origin: top left;
    animation: im-in var(--spring-snappy-ms, 160ms) var(--spring-snappy, ease-out);
  }
  @keyframes im-in { from { opacity: 0; transform: translateY(-4px) scale(0.98); } }
  .im-it {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: none;
    border: 0;
    color: var(--color-text);
    font: inherit;
    font-size: 13px;
    padding: 6px 10px;
    border-radius: 6px;
    cursor: pointer;
    text-align: left;
  }
  /* The menu's own cursor stays visible whatever the focus modality. */
  .im-it[tabindex='0']:not(:disabled) { background: var(--tint-active, color-mix(in srgb, var(--color-primary) 14%, transparent)); box-shadow: inset 2px 0 0 var(--color-primary); }
  .im-it:focus-visible, .im-it:hover { background: var(--tint-hover, color-mix(in srgb, var(--color-text) 7%, transparent)); outline: none; }
  .im-it:disabled { opacity: 0.45; cursor: default; }
  kbd { font-family: var(--font-mono); font-size: 11px; color: var(--ink-3, var(--color-text-dim)); }
</style>
