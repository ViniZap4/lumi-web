<script lang="ts">
  // The entries of a pane's history (long-press / right-click on ‹ ›):
  // pick one to jump there. Esc / outside click closes.
  import { onMount } from 'svelte';
  import type { NavController } from '../views/vault/nav.svelte.ts';
  import NoteIcon from './NoteIcon.svelte';
  import tn from '../lib/i18n/catalog/nav.ts';

  interface Props {
    x: number;
    y: number;
    nav: NavController;
    leaf: string;
    onclose: () => void;
  }
  const { x, y, nav, leaf, onclose }: Props = $props();
  const view = $derived(nav.entriesOf(leaf));
  let el = $state<HTMLElement | null>(null);

  onMount(() => {
    const off = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
      } else if (el?.contains(e.target as Node)) return;
      onclose();
    };
    window.addEventListener('keydown', off, true);
    window.addEventListener('pointerdown', off, true);
    el?.querySelector<HTMLElement>('[aria-current="true"]')?.focus();
    return () => {
      window.removeEventListener('keydown', off, true);
      window.removeEventListener('pointerdown', off, true);
    };
  });
</script>

<div class="nav-list ui-pop" bind:this={el} style="left: {x}px; top: {y}px" role="menu" aria-label={tn.history.list} data-testid="nav-list">
  {#each view.entries as e, i (i)}
    <button type="button" role="menuitem" class:cur={i === view.index} aria-current={i === view.index ? 'true' : undefined}
      onclick={() => { nav.goto(i, leaf); onclose(); }}><NoteIcon kind={e.data?.icon ?? 'note'} tone={e.data?.tone} dash={!!e.data?.dash} size={12} /> {e.title}</button>
  {:else}
    <span class="none">{tn.history.empty}</span>
  {/each}
</div>

<style>
  .nav-list {
    position: fixed;
    z-index: 400;
    display: flex;
    flex-direction: column;
    min-width: 180px;
    max-width: 320px;
    max-height: 50vh;
    overflow: auto;
    padding: 4px;
    border: 1px solid var(--hairline);
    border-radius: 10px;
    background: var(--surface-2, var(--surface-1));
    box-shadow: 0 10px 30px -10px rgb(var(--shadow-rgb) / 0.4);
  }
  button {
    text-align: left;
    padding: 5px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--color-text);
    font: inherit;
    font-size: var(--text-sm);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  button:hover, button:focus-visible { background: var(--surface-3, var(--hairline-soft)); outline: none; }
  button.cur { font-weight: 600; color: var(--accent, var(--color-text)); }
  .none { padding: 6px 8px; color: var(--ink-3); font-size: var(--text-sm); }
</style>
