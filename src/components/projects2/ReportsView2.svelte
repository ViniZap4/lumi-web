<script lang="ts">
  // Relatórios as a view (SPEC-NAVEGACAO-PROJETOS §2, §6.1.1): velocity
  // (closed cycles' done points from `cycle.summary`, planned as the ghost
  // bar, averages of the last 3 / 6 / 12), the viewed cycle's burndown and
  // points by person (`cycle.report`), flow (created / closed per week,
  // from the rows) and counts (`project.status`). Every chart has its table
  // (`t`); `h` / `l` (and `j` / `k`) move between charts. A chart with no
  // data does not show. The filter does not apply here. Lazy chunk.
  import { tick } from 'svelte';
  import type { Report, SummaryRow } from '../../lib/ops/projects2-cycles.ts';
  import type { ProjectStatus2 } from '../../lib/projects2/p2api.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import { averageOf, flowBands, velocity } from '../../lib/projects2/cycle-view.ts';
  import { nameOf } from '../../lib/projects2/nav/ruler.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';
  import tc from '../../lib/i18n/catalog/cycles.ts';

  interface Props {
    cycles: readonly SummaryRow[];
    viewed: SummaryRow | null;
    report: Report | null;
    status: ProjectStatus2 | null;
    rows: readonly Row[];
    today: string;
  }
  const { cycles, viewed, report, status, rows, today }: Props = $props();

  type ChartId = 'velocity' | 'burndown' | 'assignee' | 'flow' | 'counts';
  const bars = $derived(velocity(cycles).slice(-26));
  const burn = $derived(report?.burndown ?? []);
  const people = $derived(report?.by_assignee ?? []);
  const flow = $derived(flowBands(rows, today));
  const counts = $derived.by(() => {
    const i = status?.issues;
    if (!i) return [];
    return [
      { id: 'total', label: tc.reports.total, n: i.total },
      { id: 'open', label: tc.reports.open, n: i.open },
      { id: 'backlog', label: tc.reports.backlog, n: i.backlog },
      { id: 'active', label: tc.reports.active, n: i.active },
      { id: 'done', label: tc.reports.doneCount, n: i.done },
    ].filter((x) => x.n != null) as { id: string; label: string; n: number }[];
  });
  const charts = $derived<ChartId[]>([
    ...(bars.length ? (['velocity'] as const) : []),
    ...(burn.length > 1 ? (['burndown'] as const) : []),
    ...(people.length ? (['assignee'] as const) : []),
    ...(flow.length ? (['flow'] as const) : []),
    ...(counts.length ? (['counts'] as const) : []),
  ]);
  let at = $state(0);
  let tables = $state<ReadonlySet<ChartId>>(new Set());
  let root = $state<HTMLElement | null>(null);
  const focused = $derived(charts[Math.min(at, charts.length - 1)] ?? null);

  /** `h` / `l`: false at an edge (the view refuses). */
  export function step(d: number): boolean {
    const to = Math.max(0, Math.min(charts.length - 1, at + d));
    if (to === at) return false;
    at = to;
    void tick().then(() => root?.querySelector(`[data-chart="${charts[to]}"]`)?.scrollIntoView?.({ block: 'nearest' }));
    return true;
  }
  /** `t`: the focused chart's table. */
  export function table(): void {
    if (!focused) return;
    const n = new Set(tables);
    if (n.has(focused)) n.delete(focused);
    else n.add(focused);
    tables = n;
  }
  export const count = (): number => charts.length;

  const name = $derived(viewed ? nameOf(viewed) : '');
  const avgs = $derived([3, 6, 12].map((n) => ({ n, v: averageOf(bars, n) })).filter((x, i, a) => x.v != null && (i === 0 || bars.length > a[i - 1].n)));

  // ---- drawing helpers (one SVG per chart, viewBox units) ----
  const VW = 320;
  const VH = 96;
  const vmax = $derived(Math.max(1, ...bars.map((b) => Math.max(b.planned, b.done))));
  const bmax = $derived(Math.max(1, ...burn.map((p) => Math.max(p.ideal, p.remaining ?? 0))));
  const pmax = $derived(Math.max(1, ...people.map((p) => p.planned)));
  const fmax = $derived(Math.max(1, ...flow.map((w) => w.created)));
  const cmax = $derived(Math.max(1, ...counts.map((c) => c.n)));
  const line = (pts: (number | null)[], top: number): string => {
    let d = '';
    pts.forEach((v, i) => {
      if (v == null) return;
      const x = pts.length > 1 ? (i / (pts.length - 1)) * VW : 0;
      d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${(VH - 4 - (v / top) * (VH - 10)).toFixed(1)} `;
    });
    return d.trim();
  };
  const who = (a: string | null): string => (a ? '@' + a : tc.reports.unassigned);
</script>

<div class="rp" bind:this={root} aria-label={tc.reports.aria} data-testid="reports-view">
  {#if !charts.length}
    <p class="rp-none">{tc.reports.nothing}</p>
  {/if}
  {#each charts as id (id)}
    {@const on = focused === id}
    {@const tab = tables.has(id)}
    <figure class="rp-c" class:on data-chart={id} data-testid="report-chart">
      <figcaption>
        <span class="rp-t">{id === 'velocity' ? tc.reports.velocity : id === 'burndown' ? fmt(tc.reports.burndown, { name }) : id === 'assignee' ? fmt(tc.reports.byAssignee, { name }) : id === 'flow' ? tc.reports.flow : tc.reports.counts}</span>
        {#if id === 'velocity'}{#each avgs as a (a.n)}<span class="rp-avg">{fmt(tc.reports.average, { n: a.n, pts: a.v ?? 0 })}</span>{/each}{/if}
        <button type="button" tabindex="-1" class="rp-tog" onclick={() => { at = charts.indexOf(id); table(); }} aria-pressed={tab}>{tab ? tc.reports.chartOn : tc.reports.tableOn}</button>
      </figcaption>
      {#if tab}
        <table class="rp-tbl">
          {#if id === 'velocity'}
            <thead><tr><th>{tc.reports.cycle}</th><th>{tc.reports.planned}</th><th>{tc.reports.done}</th></tr></thead>
            <tbody>{#each bars as b (b.path)}<tr><td>{b.name}</td><td>{b.planned}</td><td>{b.done}</td></tr>{/each}</tbody>
          {:else if id === 'burndown'}
            <thead><tr><th>{tc.reports.day}</th><th>{tc.reports.remaining}</th><th>{tc.reports.ideal}</th></tr></thead>
            <tbody>{#each burn as p (p.date)}<tr><td>{shortDayLabel(p.date, today)}</td><td>{p.remaining ?? ''}</td><td>{p.ideal}</td></tr>{/each}</tbody>
          {:else if id === 'assignee'}
            <thead><tr><th>{tc.reports.person}</th><th>{tc.reports.planned}</th><th>{tc.reports.done}</th></tr></thead>
            <tbody>{#each people as p (p.assignee ?? '')}<tr><td>{who(p.assignee)}</td><td>{p.planned}</td><td>{p.done}</td></tr>{/each}</tbody>
          {:else if id === 'flow'}
            <thead><tr><th>{tc.reports.week}</th><th>{tc.reports.created}</th><th>{tc.reports.closedCol}</th></tr></thead>
            <tbody>{#each flow as w (w.week)}<tr><td>{shortDayLabel(w.week, today)}</td><td>{w.created}</td><td>{w.closed}</td></tr>{/each}</tbody>
          {:else}
            <thead><tr><th>{tc.reports.what}</th><th>{tc.reports.count}</th></tr></thead>
            <tbody>{#each counts as k (k.id)}<tr><td>{k.label}</td><td>{k.n}</td></tr>{/each}</tbody>
          {/if}
        </table>
      {:else}
        <svg class="rp-svg" viewBox="0 0 {VW} {VH}" preserveAspectRatio="none" role="img" aria-hidden="true">
          {#if id === 'velocity'}
            {@const bw = VW / bars.length}
            {#each bars as b, i (b.path)}
              <rect class="ghost" x={i * bw + bw * 0.2} width={bw * 0.6} y={VH - 2 - (b.planned / vmax) * (VH - 8)} height={(b.planned / vmax) * (VH - 8)} />
              <rect class="bar" class:under={b.under} x={i * bw + bw * 0.28} width={bw * 0.44} y={VH - 2 - (b.done / vmax) * (VH - 8)} height={(b.done / vmax) * (VH - 8)} />
            {/each}
          {:else if id === 'burndown'}
            <path class="ideal" d={line(burn.map((p) => p.ideal), bmax)} />
            <path class="real" d={line(burn.map((p) => p.remaining), bmax)} />
          {:else if id === 'assignee'}
            {@const bh = VH / people.length}
            {#each people as p, i (p.assignee ?? '')}
              <rect class="ghost" x="0" y={i * bh + bh * 0.2} height={bh * 0.6} width={(p.planned / pmax) * VW} />
              <rect class="bar" x="0" y={i * bh + bh * 0.3} height={bh * 0.4} width={(p.done / pmax) * VW} />
            {/each}
          {:else if id === 'flow'}
            <path class="area created" d={`${line(flow.map((w) => w.created), fmax)} L${VW} ${VH} L0 ${VH} Z`} />
            <path class="area closed" d={`${line(flow.map((w) => w.closed), fmax)} L${VW} ${VH} L0 ${VH} Z`} />
          {:else}
            {@const bh = VH / counts.length}
            {#each counts as k, i (k.id)}<rect class="bar" class:muted={k.id !== 'done'} x="0" y={i * bh + bh * 0.25} height={bh * 0.5} width={(k.n / cmax) * VW} />{/each}
          {/if}
        </svg>
        {#if id === 'assignee' || id === 'counts'}
          <ul class="rp-leg">{#each id === 'assignee' ? people.map((p) => `${who(p.assignee)} ${p.done}/${p.planned}`) : counts.map((k) => `${k.label} ${k.n}`) as l (l)}<li>{l}</li>{/each}</ul>
        {:else if id === 'velocity' && bars.length}
          <div class="rp-x"><span>{bars[0].name}</span><span>{bars[bars.length - 1].name}</span></div>
        {:else if id === 'burndown'}
          <div class="rp-x"><span>{shortDayLabel(burn[0].date, today)}</span><span>{shortDayLabel(burn[burn.length - 1].date, today)}</span></div>
        {:else if id === 'flow'}
          <div class="rp-x"><span>{shortDayLabel(flow[0].week, today)}</span><span>{shortDayLabel(flow[flow.length - 1].week, today)}</span></div>
        {/if}
      {/if}
    </figure>
  {/each}
</div>

<style>
  .rp { flex: 1; min-height: 0; overflow-y: auto; padding: var(--sp-3) var(--sp-4); display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--sp-3); align-content: start; }
  .rp-none { grid-column: 1 / -1; margin: var(--sp-5) 0; color: var(--ink-3); font-size: var(--text-sm); text-align: center; }
  .rp-c { margin: 0; padding: var(--sp-2) var(--sp-3); border: 1px solid var(--hairline); border-radius: var(--radius-lg); background: var(--surface-0); }
  .rp-c.on { box-shadow: 0 0 0 1px var(--accent); }
  figcaption { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: var(--text-xs); color: var(--ink-3); margin-bottom: 6px; }
  .rp-t { color: var(--ink-1); font-weight: 600; }
  .rp-avg { font-variant-numeric: tabular-nums; }
  .rp-tog { all: unset; margin-left: auto; cursor: pointer; color: var(--ink-3); }
  .rp-tog:hover { color: var(--ink-1); }
  .rp-svg { width: 100%; height: 96px; display: block; }
  .rp-svg .ghost { fill: none; stroke: var(--ink-3); stroke-width: 1; vector-effect: non-scaling-stroke; opacity: 0.6; }
  .rp-svg .bar { fill: var(--color-primary); }
  .rp-svg .bar.under { fill: var(--color-warning); }
  .rp-svg .bar.muted { fill: var(--ink-3); }
  .rp-svg .ideal { fill: none; stroke: var(--ink-3); stroke-dasharray: 3 3; stroke-width: 1.2; vector-effect: non-scaling-stroke; }
  .rp-svg .real { fill: none; stroke: var(--color-primary); stroke-width: 1.6; vector-effect: non-scaling-stroke; }
  .rp-svg .area.created { fill: color-mix(in oklch, var(--ink-3) 25%, transparent); }
  .rp-svg .area.closed { fill: color-mix(in oklch, var(--color-primary) 45%, transparent); }
  .rp-x { display: flex; justify-content: space-between; font-size: 11px; color: var(--ink-3); margin-top: 2px; }
  .rp-leg { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 11px; color: var(--ink-2); font-variant-numeric: tabular-nums; }
  .rp-tbl { width: 100%; border-collapse: collapse; font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
  .rp-tbl th { text-align: left; color: var(--ink-3); font-weight: 500; border-bottom: 1px solid var(--hairline); padding: 2px 4px; }
  .rp-tbl td { padding: 2px 4px; border-bottom: 1px solid color-mix(in oklch, var(--hairline) 50%, transparent); }
</style>
