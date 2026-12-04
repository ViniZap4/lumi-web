<script lang="ts">
  // Sprint burndown (and burn-up) as hand-drawn SVG (dataviz: 2px lines,
  // hairline solid grid, ≥ 8px end dot with a 2px surface ring, a legend
  // for ≥ 2 series, a crosshair + readout on hover, a table view).
  // `spark` draws the one-line sparkline of the Projeto card.
  import { actualUpTo, burnUp, idealLine, linear, niceTicks, pathOf, shortDate, todayIndex, fmtEst, type BurnPoint, type CardStamp } from '../../lib/projects/charts.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    points: BurnPoint[];
    today: string;
    /** Burn-up instead of burndown (needs `cards`). */
    mode?: 'down' | 'up';
    cards?: CardStamp[];
    spark?: boolean;
    height?: number;
    label?: string;
  }
  const { points, today, mode = 'down', cards = [], spark = false, height = 220, label = 'Burndown' }: Props = $props();

  let width = $state(0);
  let hover = $state<number | null>(null);
  let table = $state(false);

  const pad = $derived(spark ? { l: 2, r: 6, t: 6, b: 6 } : { l: 34, r: 16, t: 12, b: 26 });
  const n = $derived(points.length);
  const ideal = $derived(idealLine(points));
  const actual = $derived(actualUpTo(points, today));
  const up = $derived(mode === 'up' ? burnUp(points, cards) : []);
  const ti = $derived(todayIndex(points, today));
  const max = $derived(Math.max(1, ...points.map((p) => p.remaining), ...up.map((p) => p.scope)));
  const ticks = $derived(niceTicks(max, spark ? 1 : 4));
  const top = $derived(ticks[ticks.length - 1]);
  const x = $derived(linear(0, Math.max(1, n - 1), pad.l, Math.max(pad.l + 1, width - pad.r)));
  const y = $derived(linear(0, top, height - pad.b, pad.t));
  const idealPath = $derived(mode === 'down' ? pathOf(ideal.map((v, i) => [x(i), y(v)])) : '');
  const mainPath = $derived(mode === 'down' ? pathOf(actual.map((p, i) => [x(i), y(p.remaining)])) : pathOf(up.filter((p) => p.date <= today).map((p, i) => [x(i), y(p.done)])));
  const scopePath = $derived(mode === 'up' ? pathOf(up.map((p, i) => [x(i), y(p.scope)])) : '');
  const last = $derived(mode === 'down' ? actual.length - 1 : up.filter((p) => p.date <= today).length - 1);
  const lastV = $derived(last < 0 ? 0 : mode === 'down' ? actual[last].remaining : up[last].done);
  const labelEvery = $derived(Math.max(1, Math.ceil(n / Math.max(2, Math.floor(width / 56)))));

  function onmove(e: PointerEvent): void {
    const r = (e.currentTarget as SVGElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = Math.round(((px - pad.l) / Math.max(1, width - pad.l - pad.r)) * (n - 1));
    hover = Math.max(0, Math.min(n - 1, i));
  }
</script>

<figure class="bd" class:spark data-testid={spark ? 'burndown-spark' : `chart-${mode === 'up' ? 'burnup' : 'burndown'}`}>
  {#if !spark}
    <figcaption class="bd-cap">
      <span class="bd-title">{label}</span>
      <span class="bd-legend" aria-hidden="true">
        {#if mode === 'down'}
          <span><i class="sw sw-main"></i>{tp.chart.remaining}</span><span><i class="sw sw-ideal"></i>{tp.chart.ideal}</span>
        {:else}
          <span><i class="sw sw-done"></i>{tp.chart.done}</span><span><i class="sw sw-scope"></i>{tp.chart.scope}</span>
        {/if}
      </span>
      <button type="button" class="ui-btn ghost sm bd-tab" onclick={() => (table = !table)} aria-pressed={table}>{table ? tp.chart.chart : tp.chart.table}</button>
    </figcaption>
  {/if}
  {#if table && !spark}
    <div class="bd-table-wrap">
      <table class="bd-table">
        <thead><tr><th>{tp.chart.day}</th>{#if mode === 'down'}<th>{tp.chart.remaining}</th><th>{tp.chart.ideal}</th>{:else}<th>{tp.chart.done}</th><th>{tp.chart.scope}</th>{/if}</tr></thead>
        <tbody>
          {#each points as p, i (p.date)}
            <tr class:today={p.date === today}>
              <td>{shortDate(p.date)}</td>
              {#if mode === 'down'}<td>{p.date <= today ? fmtEst(p.remaining) : '–'}</td><td>{fmtEst(ideal[i])}</td>{:else}<td>{p.date <= today ? fmtEst(up[i].done) : '–'}</td><td>{fmtEst(up[i].scope)}</td>{/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <div class="bd-plot" bind:clientWidth={width} style:height="{height}px">
      {#if width > 0 && n > 0}
        <svg width={width} {height} role="img" aria-label={fmt(mode === 'down' ? tp.chart.ariaDown : tp.chart.ariaUp, { label, n: fmtEst(lastV), date: shortDate(today) })} onpointermove={spark ? undefined : onmove} onpointerleave={() => (hover = null)}>
          {#if !spark}
            {#each ticks as t (t)}
              <line class="grid" x1={pad.l} x2={width - pad.r} y1={y(t)} y2={y(t)} />
              <text class="tick" x={pad.l - 6} y={y(t)} dy="0.32em" text-anchor="end">{fmtEst(t)}</text>
            {/each}
            {#each points as p, i (p.date)}
              {#if i % labelEvery === 0 || i === n - 1}
                <text class="tick" x={x(i)} y={height - 8} text-anchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>{shortDate(p.date)}</text>
              {/if}
            {/each}
          {/if}
          {#if ti >= 0 && ti < n}
            <line class="today" x1={x(ti)} x2={x(ti)} y1={pad.t} y2={height - pad.b} />
            {#if !spark}<text class="tick today-l" x={x(ti) + 4} y={height - pad.b - 4}>{tp.chart.today}</text>{/if}
          {/if}
          {#if mode === 'down'}
            <path class="ideal" d={idealPath} />
          {:else}
            <path class="scope" d={scopePath} />
          {/if}
          <path class="main" class:done={mode === 'up'} d={mainPath} />
          {#if last >= 0}
            <circle class="end" class:done={mode === 'up'} cx={x(last)} cy={y(lastV)} r="4" />
            {#if !spark}<text class="val" x={x(last) + 8} y={y(lastV)} dy="-0.5em">{fmtEst(lastV)}</text>{/if}
          {/if}
          {#if hover !== null && !spark}
            <line class="cross" x1={x(hover)} x2={x(hover)} y1={pad.t} y2={height - pad.b} />
          {/if}
        </svg>
        {#if hover !== null && !spark}
          {@const p = points[hover]}
          <div class="bd-tip" style:left="{Math.min(width - 150, Math.max(0, x(hover) + 10))}px" role="status">
            <strong>{shortDate(p.date)}</strong>
            {#if mode === 'down'}
              <span>{tp.chart.remaining} {p.date <= today ? fmtEst(p.remaining) : '–'}</span><span>{tp.chart.ideal} {fmtEst(ideal[hover])}</span>
            {:else}
              <span>{tp.chart.done} {p.date <= today ? fmtEst(up[hover].done) : '–'}</span><span>{tp.chart.scope} {fmtEst(up[hover].scope)}</span>
            {/if}
          </div>
        {/if}
      {:else if n === 0}
        <p class="bd-empty">{tp.chart.noDates}</p>
      {/if}
    </div>
  {/if}
</figure>

<style>
  .bd { margin: 0; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .bd-cap { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--text-xs); color: var(--ink-3); }
  .bd-title { font-weight: 600; color: var(--ink-2); }
  .bd-legend { display: flex; gap: var(--sp-3); flex: 1; }
  .bd-legend span { display: inline-flex; align-items: center; gap: 6px; }
  .sw { display: inline-block; width: 14px; height: 2px; border-radius: 1px; }
  .sw-main { background: var(--color-primary); }
  .sw-ideal { background: var(--ink-4); }
  .sw-done { background: var(--ok); }
  .sw-scope { background: var(--ink-3); }
  .bd-tab { margin-left: auto; }
  .bd-plot { position: relative; width: 100%; }
  svg { display: block; overflow: visible; touch-action: pan-y; }
  .grid { stroke: var(--hairline-soft); stroke-width: 1; }
  .tick { fill: var(--ink-3); font-size: 10px; font-variant-numeric: tabular-nums; }
  .today { stroke: var(--color-warning); stroke-width: 1; opacity: 0.7; }
  .today-l { fill: var(--color-warning); }
  .ideal { fill: none; stroke: var(--ink-4); stroke-width: 1.5; }
  .scope { fill: none; stroke: var(--ink-3); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .main { fill: none; stroke: var(--color-primary); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .main.done { stroke: var(--ok); }
  .end { fill: var(--color-primary); stroke: var(--surface-1, var(--color-background)); stroke-width: 2; }
  .end.done { fill: var(--ok); }
  .val { fill: var(--ink-1); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
  .cross { stroke: var(--ink-4); stroke-width: 1; }
  .bd-tip { position: absolute; top: 0; pointer-events: none; display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; font-size: var(--text-xs); color: var(--ink-1); background: var(--glass-bg-strong, var(--surface-2)); border: 1px solid var(--hairline); border-radius: var(--radius-sm); box-shadow: var(--elev-2); font-variant-numeric: tabular-nums; min-width: 120px; }
  .bd-empty { color: var(--ink-3); font-size: var(--text-xs); margin: 0; }
  .bd-table-wrap { max-height: 240px; overflow: auto; }
  .bd-table { width: 100%; border-collapse: collapse; font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
  .bd-table th, .bd-table td { padding: 3px 8px; text-align: right; border-bottom: 1px solid var(--hairline-soft); }
  .bd-table th:first-child, .bd-table td:first-child { text-align: left; }
  .bd-table tr.today td { color: var(--color-warning); }
  .spark .bd-plot { height: auto; }
</style>
