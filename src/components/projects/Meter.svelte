<script lang="ts">
  // A horizontal meter: progress (percent) or capacity (used / capacity,
  // with a planned "adding" segment). Status colours always ship with a
  // text label (never colour alone).
  import { capacityState, fmtEst } from '../../lib/projects/charts.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    /** Progress mode: 0–100. */
    percent?: number;
    /** Capacity mode. */
    used?: number;
    adding?: number;
    capacity?: number | null;
    color?: string;
    label?: string;
    testid?: string;
  }
  const { percent, used = 0, adding = 0, capacity = null, color, label, testid }: Props = $props();

  const cap = $derived(percent === undefined ? capacityState(used + adding, capacity) : null);
  const scale = $derived(cap ? Math.max(capacity ?? 0, used + adding, 1) : 100);
  const w1 = $derived(cap ? (used / scale) * 100 : Math.max(0, Math.min(100, percent ?? 0)));
  const w2 = $derived(cap ? (adding / scale) * 100 : 0);
  const text = $derived(
    cap
      ? cap.state === 'none'
        ? fmt(tp.chart.points, { n: fmtEst(used + adding) })
        : `${fmt(tp.chart.pointsOf, { used: fmtEst(used + adding), cap: fmtEst(capacity ?? 0) })}${cap.state === 'over' ? ' ' + tp.chart.over : cap.state === 'near' ? ' ' + tp.chart.near : ''}`
      : `${Math.round(percent ?? 0)}%`,
  );
</script>

<div class="mt" data-testid={testid} data-state={cap?.state ?? 'progress'}>
  {#if label}<span class="mt-label">{label}</span>{/if}
  <div class="mt-track" role="meter" aria-valuemin="0" aria-valuemax={cap ? (capacity ?? scale) : 100} aria-valuenow={cap ? used + adding : (percent ?? 0)} aria-label={label ?? text}>
    <span class="mt-fill" style:width="{w1}%" style:background={color}></span>
    {#if w2 > 0}<span class="mt-add" style:width="{w2}%"></span>{/if}
    {#if cap && cap.state !== 'none' && (capacity ?? 0) < scale}
      <span class="mt-cap" style:left="{((capacity ?? 0) / scale) * 100}%"></span>
    {/if}
  </div>
  <span class="mt-text">{text}</span>
</div>

<style>
  .mt { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px var(--sp-2); min-width: 0; }
  .mt-label { grid-column: 1 / -1; font-size: var(--text-xs); color: var(--ink-3); }
  .mt-track { position: relative; display: flex; gap: 2px; height: 6px; border-radius: 3px; background: var(--surface-sunk, var(--hairline-soft)); overflow: hidden; }
  .mt-fill { display: block; height: 100%; border-radius: 3px; background: var(--color-primary); transition: width var(--spring-smooth-ms, 220ms) var(--spring-smooth, ease); }
  .mt-add { display: block; height: 100%; border-radius: 3px; background: color-mix(in oklch, var(--color-primary) 45%, transparent); }
  .mt-cap { position: absolute; top: -2px; bottom: -2px; width: 2px; background: var(--ink-1); }
  [data-state='near'] .mt-fill, [data-state='near'] .mt-add { background: var(--color-warning); }
  [data-state='over'] .mt-fill, [data-state='over'] .mt-add { background: var(--color-error); }
  .mt-text { font-size: var(--text-xs); color: var(--ink-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
  [data-state='over'] .mt-text { color: var(--color-error); }
  @media (prefers-reduced-motion: reduce) { .mt-fill { transition: none; } }
</style>
