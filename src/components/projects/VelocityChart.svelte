<script lang="ts">
  // Velocity (Relatórios): one column per closed sprint (Σ est done),
  // the average as a labelled reference line. Single series: no legend
  // box; values on the caps; per-column hover readout; a table view.
  import { columnPath, fmtEst, linear, niceTicks } from '../../lib/projects/charts.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    sprints: { path: string; name: string; done_est: number }[];
    average: number;
    height?: number;
  }
  const { sprints, average, height = 220 }: Props = $props();

  let width = $state(0);
  let hover = $state<number | null>(null);
  let table = $state(false);
  const pad = { l: 34, r: 16, t: 18, b: 26 };
  const n = $derived(sprints.length);
  const ticks = $derived(niceTicks(Math.max(1, average, ...sprints.map((s) => s.done_est))));
  const top = $derived(ticks[ticks.length - 1]);
  const y = $derived(linear(0, top, height - pad.b, pad.t));
  const band = $derived(n ? (width - pad.l - pad.r) / n : 0);
  const bw = $derived(Math.min(24, Math.max(6, band * 0.6)));
  const cx = (i: number) => pad.l + band * i + band / 2;
</script>

<figure class="vc" data-testid="chart-velocity">
  <figcaption class="vc-cap">
    <span class="vc-title">{tp.velocity.title}</span>
    <button type="button" class="ui-btn ghost sm" onclick={() => (table = !table)} aria-pressed={table}>{table ? tp.chart.chart : tp.chart.table}</button>
  </figcaption>
  {#if !n}
    <p class="vc-empty">{tp.velocity.empty}</p>
  {:else if table}
    <table class="vc-table">
      <thead><tr><th>{tp.velocity.sprint}</th><th>{tp.velocity.done}</th></tr></thead>
      <tbody>
        {#each sprints as s (s.path)}<tr><td>{s.name}</td><td>{fmtEst(s.done_est)}</td></tr>{/each}
        <tr class="avg"><td>{tp.velocity.average}</td><td>{fmtEst(average)}</td></tr>
      </tbody>
    </table>
  {:else}
    <div class="vc-plot" bind:clientWidth={width} style:height="{height}px">
      {#if width > 0}
        <svg {width} {height} role="img" aria-label={fmt(tp.velocity.aria, { avg: fmtEst(average), n })} onpointerleave={() => (hover = null)}>
          {#each ticks as t (t)}
            <line class="grid" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
            <text class="tick" x={pad.l - 6} y={y(t)} dy="0.32em" text-anchor="end">{fmtEst(t)}</text>
          {/each}
          {#each sprints as s, i (s.path)}
            <rect class="hit" x={pad.l + band * i} y={pad.t} width={band} height={height - pad.t - pad.b} role="presentation" onpointerenter={() => (hover = i)} />
            <path class="col" class:dim={hover !== null && hover !== i} d={columnPath(cx(i) - bw / 2, y(s.done_est), bw, height - pad.b - y(s.done_est))} />
            <text class="val" x={cx(i)} y={y(s.done_est) - 5} text-anchor="middle">{fmtEst(s.done_est)}</text>
            <text class="tick" x={cx(i)} y={height - 8} text-anchor="middle">{s.name.length > 10 ? s.name.slice(-8) : s.name}</text>
          {/each}
          <line class="avg" x1={pad.l} x2={width - pad.r} y1={y(average)} y2={y(average)} />
          <text class="avg-l" x={width - pad.r} y={y(average) - 4} text-anchor="end">{fmt(tp.velocity.avgLine, { n: fmtEst(average) })}</text>
        </svg>
        {#if hover !== null}
          {@const s = sprints[hover]}
          <div class="vc-tip" style:left="{Math.min(width - 140, Math.max(0, cx(hover) + 14))}px" role="status"><strong>{s.name}</strong><span>{fmt(tp.velocity.points, { n: fmtEst(s.done_est) })}</span></div>
        {/if}
      {/if}
    </div>
  {/if}
</figure>

<style>
  .vc { margin: 0; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .vc-cap { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-2); font-size: var(--text-xs); color: var(--ink-3); }
  .vc-title { font-weight: 600; color: var(--ink-2); }
  .vc-plot { position: relative; width: 100%; }
  svg { display: block; overflow: visible; }
  .grid { stroke: var(--hairline-soft); stroke-width: 1; }
  .tick { fill: var(--ink-3); font-size: 10px; font-variant-numeric: tabular-nums; }
  .hit { fill: transparent; }
  .col { fill: var(--color-primary); transition: opacity var(--dur-fade, 120ms) var(--ease, ease); }
  .col.dim { opacity: 0.45; }
  .val { fill: var(--ink-1); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; pointer-events: none; }
  .avg { stroke: var(--ink-3); stroke-width: 1; }
  .avg-l { fill: var(--ink-2); font-size: 10px; }
  .vc-tip { position: absolute; top: 0; pointer-events: none; display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; font-size: var(--text-xs); color: var(--ink-1); background: var(--glass-bg-strong, var(--surface-2)); border: 1px solid var(--hairline); border-radius: var(--radius-sm); box-shadow: var(--elev-2); }
  .vc-empty { color: var(--ink-3); font-size: var(--text-sm); margin: var(--sp-2) 0; }
  .vc-table { border-collapse: collapse; font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
  .vc-table td, .vc-table th { padding: 3px 10px; border-bottom: 1px solid var(--hairline-soft); text-align: left; }
  .vc-table tr.avg td { font-weight: 600; }
  @media (prefers-reduced-motion: reduce) { .col { transition: none; } }
</style>
