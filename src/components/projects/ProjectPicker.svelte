<script lang="ts">
  // Several projects in the book and none current: a quick picker
  // (j/k or ↑/↓, Enter opens, Esc cancels, 1–9 jump).
  import { onMount } from 'svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    projects: { path: string; title: string; key?: string }[];
    onpick: (path: string) => void;
    onclose: () => void;
  }
  const { projects, onpick, onclose }: Props = $props();
  let i = $state(0);
  let box = $state<HTMLDivElement | null>(null);
  onMount(() => box?.focus());

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'q') {
      e.preventDefault();
      onclose();
    } else if (e.key === 'j' || e.key === 'ArrowDown') {
      e.preventDefault();
      i = Math.min(projects.length - 1, i + 1);
    } else if (e.key === 'k' || e.key === 'ArrowUp') {
      e.preventDefault();
      i = Math.max(0, i - 1);
    } else if (e.key === 'Enter' || e.key === 'l') {
      e.preventDefault();
      onpick(projects[i].path);
    } else if (/^[1-9]$/.test(e.key) && Number(e.key) <= projects.length) {
      e.preventDefault();
      onpick(projects[Number(e.key) - 1].path);
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="pp-scrim" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="pp" role="listbox" aria-label={tp.pick.aria} tabindex="-1" bind:this={box} onkeydown={onkey} data-testid="project-picker">
    <header>{tp.pick.title} <span>j/k · ⏎ · Esc</span></header>
    {#each projects as p, n (p.path)}
      <button type="button" role="option" aria-selected={n === i} class:sel={n === i} onclick={() => onpick(p.path)} onpointerenter={() => (i = n)}>
        <span class="n">{n + 1}</span>
        {#if p.key}<span class="k">{p.key}</span>{/if}
        <span class="t">{p.title}</span>
        <span class="path">{p.path.replace(/\/?project\.md$/, '')}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  .pp-scrim { position: fixed; inset: 0; z-index: 270; background: var(--scrim); display: flex; justify-content: center; align-items: flex-start; padding-top: 18vh; animation: ui-fade var(--dur-fade) var(--ease); }
  .pp { width: min(460px, calc(100% - 32px)); display: flex; flex-direction: column; gap: 2px; padding: var(--sp-2); background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-4); outline: none; animation: settle-in var(--spring-bouncy-ms) var(--spring-bouncy) both; }
  header { display: flex; justify-content: space-between; padding: 4px 8px 6px; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  header span { text-transform: none; letter-spacing: 0; }
  button { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: baseline; gap: 8px; padding: 7px 10px; border-radius: var(--radius); font-size: var(--text-sm); }
  button.sel { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .n { font-size: 10px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .k { font-family: var(--font-mono); font-size: 11px; color: var(--accent-ink, var(--accent)); }
  .t { font-weight: 600; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .path { font-size: var(--text-xs); color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40%; }
</style>
