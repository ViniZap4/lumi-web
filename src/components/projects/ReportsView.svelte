<script lang="ts">
  // Relatórios (SPEC-PROJECTS §4.6): velocity bars (project.status
  // velocity, last closed sprints), burndown and burn-up per sprint
  // (sprint.status + the cards' ➕ stamps; derivation in charts.ts), and
  // the sprint's work by column (a snapshot: lanes are ordered stages, so
  // one hue, lighter → darker along the workflow, done in the status green).
  // A cumulative flow over time would need per-lane move history, which
  // markdown does not keep (only ➕ / ✅ stamps): not drawn.
  import { untrack } from 'svelte';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import { listIssues, ProjectOpError } from '../../lib/projects/api.ts';
  import { loadSprint, sprintName, type SprintData } from '../../lib/projects/sprint-data.ts';
  import { fmtEst } from '../../lib/projects/charts.ts';
  import { todayLocal } from '../../lib/dates/when.ts';
  import BurndownChart from './BurndownChart.svelte';
  import VelocityChart from './VelocityChart.svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    store: ProjectStore;
    readOnly?: boolean;
    open: (path: string | null | undefined, split?: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store }: Props = $props();

  const today = todayLocal();
  const st = $derived(store.status);
  const all = $derived(st?.sprints ?? []);
  let chosen = $state('');
  $effect(() => {
    if (!chosen || !all.some((s) => s.path === chosen)) chosen = st?.current ?? all.at(-1)?.path ?? '';
  });
  let data = $state<SprintData | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    const p = chosen;
    void store.rev;
    if (!p) return;
    const ctl = new AbortController();
    untrack(async () => {
      try {
        const issues = await listIssues(store.vaultID, store.path!, { sprint: p }, ctl.signal).catch(() => []);
        const d = await loadSprint(store.vaultID, p, issues, ctl.signal);
        if (!ctl.signal.aborted) {
          data = d;
          error = null;
        }
      } catch (e) {
        if (!ctl.signal.aborted) error = e instanceof ProjectOpError ? e.message : tp.sprint.readFailed;
      }
    });
    return () => ctl.abort();
  });

  // Card-token estimates, the unit sprint.status's burndown counts in (P11).
  const stamps = $derived((data?.cards ?? []).map((c) => ({ est: c.card.meta?.est ?? 1, created: c.created })));
  const lanes = $derived(data?.status.lanes ?? []);
  const laneTotal = $derived(lanes.reduce((a, l) => a + l.est, 0));
  // Projects v2 keymap (Relatórios): h/l previous / next chart, t its table.
  let root = $state<HTMLElement | null>(null);
  let chart = $state(-1);
  function onkey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest('select, input')) return;
    const cards = [...(root?.querySelectorAll<HTMLElement>('.rv-card') ?? [])];
    if (!cards.length) return;
    if (e.key === 'h' || e.key === 'l') {
      chart = Math.max(0, Math.min(cards.length - 1, chart + (e.key === 'l' ? 1 : -1)));
      cards[chart].focus({ preventScroll: true });
      cards[chart].scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    } else if (e.key === 't') {
      cards[Math.max(0, chart)].querySelector<HTMLButtonElement>('button[aria-pressed]')?.click();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function laneColor(i: number, complete: boolean): string {
    if (complete) return 'var(--ok)';
    const open = lanes.filter((l) => !l.complete).length;
    const k = open <= 1 ? 100 : 35 + Math.round((65 * i) / (open - 1));
    return `color-mix(in oklch, var(--color-primary) ${k}%, var(--surface-2, var(--color-background)))`;
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section class="rv" aria-label={tp.reports.label} data-testid="project-reports" tabindex="0" bind:this={root} onkeydown={onkey}>
  {#if !st}
    <p class="rv-hint">{tp.reports.loading}</p>
  {:else}
    <article tabindex="-1" class="rv-card">
      <VelocityChart sprints={st.velocity.sprints} average={st.velocity.average} />
    </article>

    {#if all.length}
      <div class="rv-bar">
        <label>
          <span>{tp.reports.sprint}</span>
          <select bind:value={chosen} data-testid="reports-sprint">
            {#each [...all].reverse() as s (s.path)}<option value={s.path}>{s.name ?? sprintName(s.path)}{s.path === st.current ? ' ' + tp.reports.current : ''}</option>{/each}
          </select>
        </label>
        {#if error}<span class="rv-err" role="alert">{error}</span>{/if}
      </div>
      {#if data}
        <div class="rv-grid">
          <article tabindex="-1" class="rv-card"><BurndownChart points={data.status.burndown ?? []} {today} label={fmt(tp.reports.burndown, { name: data.name })} /></article>
          <article tabindex="-1" class="rv-card"><BurndownChart points={data.status.burndown ?? []} {today} mode="up" cards={stamps} label={fmt(tp.reports.burnup, { name: data.name })} /></article>
        </div>
        <article tabindex="-1" class="rv-card" data-testid="chart-lanes">
          <div class="rv-cap"><span class="rv-title">{tp.reports.byLane}</span><span class="rv-sub">{fmt(tp.reports.points, { n: fmtEst(laneTotal) })}</span></div>
          {#if laneTotal > 0}
            <div class="rv-stack" role="img" aria-label={lanes.map((l) => `${l.title} ${fmtEst(l.est)}`).join(', ')}>
              {#each lanes as l, i (l.title)}
                {#if l.est > 0}<span class="rv-seg" style:flex-grow={l.est} style:background={laneColor(i, l.complete)} title={fmt(tp.reports.segTitle, { lane: l.title, est: fmtEst(l.est), cards: l.cards })}></span>{/if}
              {/each}
            </div>
          {/if}
          <ul class="rv-legend">
            {#each lanes as l, i (l.title)}
              <li><i style:background={laneColor(i, l.complete)} aria-hidden="true"></i>{l.title}<span>{fmt(tp.reports.legend, { est: fmtEst(l.est), cards: l.cards })}</span></li>
            {/each}
          </ul>
        </article>
      {/if}
    {:else}
      <p class="rv-hint">{tp.reports.empty}</p>
    {/if}
  {/if}
</section>

<style>
  .rv { padding: var(--sp-3) var(--sp-4) var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; }
  .rv-card:focus { outline: none; box-shadow: 0 0 0 1.5px var(--accent-line), var(--elev-1); }
  .rv-card { background: var(--surface-1, transparent); border: 1px solid var(--hairline-soft); border-radius: var(--radius-md, 10px); padding: var(--sp-3); min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .rv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: var(--sp-3); }
  .rv-bar { display: flex; align-items: center; gap: var(--sp-3); }
  .rv-bar label { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-xs); color: var(--ink-3); }
  .rv-bar select { font: inherit; font-size: var(--text-sm); color: var(--ink-1); background: var(--surface-0); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 2px 6px; }
  .rv-err { color: var(--color-warning); font-size: var(--text-xs); }
  .rv-hint { color: var(--ink-3); font-size: var(--text-sm); }
  .rv-cap { display: flex; justify-content: space-between; font-size: var(--text-xs); color: var(--ink-3); }
  .rv-title { font-weight: 600; color: var(--ink-2); }
  .rv-stack { display: flex; gap: 2px; height: 14px; }
  .rv-seg { display: block; flex-basis: 0; min-width: 3px; height: 100%; }
  .rv-seg:first-child { border-radius: 4px 0 0 4px; }
  .rv-seg:last-child { border-radius: 0 4px 4px 0; }
  .rv-seg:only-child { border-radius: 4px; }
  .rv-legend { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sp-1) var(--sp-4); font-size: var(--text-xs); color: var(--ink-2); }
  .rv-legend li { display: inline-flex; align-items: center; gap: 6px; }
  .rv-legend i { width: 10px; height: 10px; border-radius: 3px; }
  .rv-legend span { color: var(--ink-3); font-variant-numeric: tabular-nums; }
  @media (max-width: 720px) { .rv { padding: var(--sp-2) var(--sp-3) var(--sp-4); } .rv-grid { grid-template-columns: 1fr; } }
</style>
