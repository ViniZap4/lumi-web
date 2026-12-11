<script lang="ts">
  // The panel's compact header (SPEC-QUADRO-VIVO §11, LUMI-271): kind icon
  // in its tone, title, then one line with the key, the status chip and the
  // segmented progress with its text ("1/3 · 1 fazendo · 1 atrasada").
  // Shared by the note issue and the card (issue without a note). A quiet
  // top bar holds the kind word ("Issue") and the panel's buttons; in full
  // screen the rest centres at the reading width (§11, LUMI-291).
  import type { Snippet } from 'svelte';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    /** The quiet word at the top bar's start ("Issue", "Cartão"). */
    kicker?: string;
    icon?: Snippet;
    /** Plain title; `titleEditor` replaces it (the card's inline title). */
    title?: string;
    titleEditor?: Snippet;
    key?: string;
    chips?: Snippet;
    controls?: Snippet;
    done?: number;
    doing?: number;
    todo?: number;
    late?: number;
    canceled?: number;
    struck?: boolean;
  }
  const { kicker = '', icon, title = '', titleEditor, key = '', chips, controls, done = 0, doing = 0, todo = 0, late = 0, canceled = 0, struck = false }: Props = $props();
  const total = $derived(done + doing + todo);
</script>

<header class="ph" data-testid="panel-head">
  {#if kicker || controls}
    <div class="ph-bar">
      <span class="ph-kick">{kicker}</span>
      {#if controls}<span class="ph-ctl">{@render controls()}</span>{/if}
    </div>
  {/if}
  <div class="ph-in">
    {#if icon || key || chips}
      <div class="ph-l1">
        {#if icon}<span class="ph-ic">{@render icon()}</span>{/if}
        {#if key}<span class="ph-key">{key}</span>{/if}
        {#if chips}{@render chips()}{/if}
      </div>
    {/if}
    {#if titleEditor}{@render titleEditor()}{:else}<h2 class="ph-title" class:struck>{title}</h2>{/if}
    {#if total > 0}
      <div class="ph-prog" data-testid="task-progress">
        <span class="ph-bar-p" aria-hidden="true"><i class="d" style="flex-grow: {done}"></i><i class="g" style="flex-grow: {doing}"></i><i class="t" style="flex-grow: {todo}"></i></span>
        <span class="ph-txt"><span class="d">{fmt(tq.progress.ratio, { done, total })}</span>{#if doing}<span class="sep">·</span><span class="g">{plural(tq.progress.doing, doing)}</span>{/if}{#if late}<span class="sep">·</span><span class="l">{plural(tq.panel.lateShort, late)}</span>{/if}{#if canceled}<span class="sep">·</span><span>{plural(tq.progress.canceled, canceled)}</span>{/if}</span>
      </div>
    {/if}
  </div>
</header>

<style>
  .ph { flex: none; display: grid; gap: 2px; padding: 0 0 6px; }
  .ph-bar { display: flex; align-items: center; gap: 8px; min-height: 34px; padding: 4px 8px 0 16px; }
  .ph-kick { flex: 1; min-width: 0; font-size: 12.5px; color: var(--ink-3); }
  .ph-ctl { flex: none; display: inline-flex; align-items: center; gap: 2px; color: var(--ink-3); }
  .ph-in { display: grid; gap: 5px; padding: 0 16px; }
  :global(.side-panel.zoomed) .ph-in { width: min(100%, calc(var(--md-measure, 72ch) + 32px)); margin: 0 auto; box-sizing: border-box; }
  .ph-l1 { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 22px; font-size: var(--text-xs); }
  .ph-ic { flex: none; display: inline-flex; }
  .ph-title { min-width: 0; margin: 0; font-size: 1.02rem; line-height: 1.32; font-weight: 640; letter-spacing: -0.006em; color: var(--md-heading, var(--color-text)); text-wrap: balance; overflow-wrap: anywhere; }
  :global(.side-panel.zoomed) .ph-title { font-size: 1.18rem; }
  .ph-title.struck { color: var(--ink-3); text-decoration: line-through; }
  .ph-key { font: 11.5px var(--font-mono); color: var(--ink-3); }
  .ph-prog { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ph-bar-p { flex: none; width: 150px; display: flex; gap: 3px; height: 4px; }
  .ph-bar-p i { display: block; height: 100%; border-radius: 2px; flex-basis: 0; transition: flex-grow 420ms var(--spring-glide, ease); }
  .ph-bar-p i[style='flex-grow: 0'] { display: none; }
  .ph-bar-p .d { background: var(--ok); }
  .ph-bar-p .g { background: var(--color-accent, var(--accent)); }
  .ph-bar-p .t { background: color-mix(in oklch, var(--ink-3) 45%, transparent); }
  .ph-txt { display: inline-flex; gap: 5px; font: 11px var(--font-mono); color: var(--ink-3); white-space: nowrap; }
  .ph-txt .d { color: var(--ok); }
  .ph-txt .g { color: var(--color-accent, var(--accent)); }
  .ph-txt .l { color: var(--color-warning); }
  :global([data-motion='reduce']) .ph-bar-p i { transition: none; }
</style>
