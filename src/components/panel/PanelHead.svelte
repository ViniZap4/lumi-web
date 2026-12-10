<script lang="ts">
  // The panel's compact header (SPEC-QUADRO-VIVO §11, LUMI-271): kind icon
  // in its tone, title, then one line with the key, the status chip and the
  // segmented progress with its text ("1/3 · 1 fazendo · 1 atrasada").
  // Shared by the note issue and the card (issue without a note).
  import type { Snippet } from 'svelte';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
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
  const { icon, title = '', titleEditor, key = '', chips, controls, done = 0, doing = 0, todo = 0, late = 0, canceled = 0, struck = false }: Props = $props();
  const total = $derived(done + doing + todo);
</script>

<header class="ph" data-testid="panel-head">
  <div class="ph-l1">
    {#if icon}<span class="ph-ic">{@render icon()}</span>{/if}
    {#if key}<span class="ph-key">{key}</span>{/if}
    {#if chips}{@render chips()}{/if}
    {#if controls}<span class="ph-ctl">{@render controls()}</span>{/if}
  </div>
  {#if titleEditor}{@render titleEditor()}{:else}<h2 class="ph-title" class:struck>{title}</h2>{/if}
  {#if total > 0}
    <div class="ph-prog" data-testid="task-progress">
      <span class="ph-bar" aria-hidden="true"><i class="d" style="flex-grow: {done}"></i><i class="g" style="flex-grow: {doing}"></i><i class="t" style="flex-grow: {todo}"></i></span>
      <span class="ph-txt"><span class="d">{fmt(tq.progress.ratio, { done, total })}</span>{#if doing}<span class="sep">·</span><span class="g">{plural(tq.progress.doing, doing)}</span>{/if}{#if late}<span class="sep">·</span><span class="l">{plural(tq.panel.lateShort, late)}</span>{/if}{#if canceled}<span class="sep">·</span><span>{plural(tq.progress.canceled, canceled)}</span>{/if}</span>
    </div>
  {/if}
</header>

<style>
  .ph { flex: none; padding: 10px 10px 8px 16px; border-bottom: 1px solid var(--hairline-soft, var(--hairline)); display: grid; gap: 6px; }
  .ph-l1 { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 24px; font-size: var(--text-xs); }
  .ph-ic { flex: none; display: inline-flex; }
  .ph-title { min-width: 0; margin: 0; font-size: 1.12rem; line-height: 1.3; font-weight: 680; letter-spacing: -0.012em; color: var(--md-heading, var(--color-text)); text-wrap: balance; overflow-wrap: anywhere; }
  .ph-title.struck { color: var(--ink-3); text-decoration: line-through; }
  .ph-ctl { flex: none; display: inline-flex; align-items: center; gap: 2px; margin-left: auto; }
  .ph-key { font: 11px var(--font-mono); color: var(--ink-3); }
  .ph-prog { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .ph-bar { flex: 1; min-width: 48px; max-width: 220px; display: flex; gap: 2px; height: 4px; }
  .ph-bar i { display: block; height: 100%; border-radius: 2px; flex-basis: 0; transition: flex-grow 420ms var(--spring-glide, ease); }
  .ph-bar i[style='flex-grow: 0'] { display: none; }
  .ph-bar .d { background: var(--ok); }
  .ph-bar .g { background: var(--color-accent, var(--accent)); }
  .ph-bar .t { background: color-mix(in oklch, var(--ink-3) 45%, transparent); }
  .ph-txt { display: inline-flex; gap: 5px; font: 10.5px var(--font-mono); color: var(--ink-3); white-space: nowrap; }
  .ph-txt .d { color: var(--ok); }
  .ph-txt .g { color: var(--color-accent, var(--accent)); }
  .ph-txt .l { color: var(--color-warning); }
  :global([data-motion='reduce']) .ph-bar i { transition: none; }
</style>
