<script lang="ts">
  // The thin project header over a backlog / sprint board (projects v2
  // §1): project › board, the sprint goal, days left, the burndown
  // sparkline (it draws in) and "abrir projeto" (`g p`).
  import CountUp from '../CountUp.svelte';
  import type { ProjectBoardModel } from '../../lib/projects/board-project.svelte.ts';
  import { todayLocal } from '../../lib/dates/when.ts';
  import BurndownChart from './BurndownChart.svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';

  const { project, boardName, onopen }: { project: ProjectBoardModel; boardName: string; onopen: () => void } = $props();
  const st = $derived(project.status);
  const sp = $derived(project.sprint);
  const name = $derived(st ? `${st.key ? st.key + ' · ' : ''}${st.title ?? project.projectDir}` : project.projectDir.split('/').pop());
  const goal = $derived(sp?.goal ?? st?.sprints.find((s) => s.path === project.boardPath)?.goal);
  const done = $derived(sp ? Math.round((100 * sp.done_est) / Math.max(1, sp.total_est)) : null);
  const today = todayLocal();
</script>

<div class="pbb" data-testid="project-board-bar">
  <button type="button" class="pbb-crumb" onclick={onopen} title={tp.bar.openProjectKey}>{name}</button>
  <span class="pbb-sep" aria-hidden="true">›</span>
  <span class="pbb-board">{project.kind === 'backlog' ? tp.bar.backlog : boardName}</span>
  {#if goal}<span class="pbb-goal" title={tp.bar.sprintGoal}>{goal}</span>{/if}
  <span class="pbb-spacer"></span>
  {#if sp}
    {#if sp.days_left != null}<span class="pbb-days" class:late={sp.days_left < 0}>{sp.days_left < 0 ? fmt(tp.bar.endedAgo, { n: -sp.days_left }) : sp.days_left === 0 ? tp.bar.lastDay : plural(tp.bar.days, sp.days_left)}</span>{/if}
    {#if done != null}<span class="pbb-pct" title={fmt(tp.bar.pointsTitle, { done: sp.done_est, total: sp.total_est })}><CountUp value={done} />%</span>{/if}
    {#if sp.burndown?.length}<span class="pbb-spark"><BurndownChart points={sp.burndown} {today} spark height={22} label="Burndown" /></span>{/if}
  {:else if st}
    <span class="pbb-days">{fmt(tp.bar.openClosed, { open: st.issues.open, closed: st.issues.closed })}</span>
  {/if}
  <button type="button" class="ui-btn ghost sm pbb-open" onclick={onopen} title={tp.bar.openProjectKey}>{tp.bar.openProject} <kbd>gp</kbd></button>
</div>

<style>
  .pbb { display: flex; align-items: center; gap: var(--sp-2); min-height: 28px; padding: 2px 10px 2px 14px; font-size: var(--text-xs); color: var(--ink-3); border-bottom: 1px solid var(--hairline-soft); background: color-mix(in oklch, var(--accent) 3%, var(--surface-0)); min-width: 0; animation: settle-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  .pbb-crumb { all: unset; cursor: pointer; font-weight: 600; color: var(--ink-2); white-space: nowrap; }
  .pbb-crumb:hover { color: var(--color-text); text-decoration: underline; }
  .pbb-crumb:focus-visible { box-shadow: var(--focus-ring); border-radius: 4px; }
  .pbb-sep { color: var(--ink-4, var(--ink-3)); }
  .pbb-board { color: var(--color-text); font-weight: 600; white-space: nowrap; }
  .pbb-goal { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; font-style: italic; }
  .pbb-spacer { flex: 1; }
  .pbb-days { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pbb-days.late { color: var(--color-warning); }
  .pbb-pct { font-variant-numeric: tabular-nums; color: var(--accent-ink, var(--accent)); font-weight: 600; }
  .pbb-spark { width: 90px; display: inline-flex; }
  .pbb-open kbd { font-family: var(--font-mono); font-size: 10px; opacity: 0.7; }
  @media (max-width: 720px) { .pbb-goal, .pbb-spark, .pbb-open { display: none; } }
</style>
