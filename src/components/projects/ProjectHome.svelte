<script lang="ts">
  // Projeto (SPEC-PROJECTS §4.1): header, the active sprint (goal, days
  // left, burndown sparkline, progress, health), milestones and epics
  // with progress and computed state, recent issues and quick actions,
  // plus the Scrum helpers (Daily, Revisão/Retro, default templates).
  // j/k move through rows; Enter opens; v (or Ctrl/⌘-click) in a split.
  import CountUp from '../CountUp.svelte';
  import { untrack } from 'svelte';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate, ProjectView } from '../../views/vault/workspace.svelte.ts';
  import type { Issue } from '../../lib/projects/api.ts';
  import { fmtEst, healthLabel, shortDate, stateLabel } from '../../lib/projects/charts.ts';
  import { loadSprint, sprintName, type SprintData } from '../../lib/projects/sprint-data.ts';
  import { createDefaultTemplates, openDaily, openReview } from '../../lib/projects/ceremony-actions.ts';
  import { noteIDOf } from '../../lib/projects/store.svelte.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import { todayLocal } from '../../lib/dates/when.ts';
  import { rowNav } from '../../lib/projects/rownav.ts';
  import BurndownChart from './BurndownChart.svelte';
  import Meter from './Meter.svelte';
  import t from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  // A cross-book pane's views resolve in that pane's book (SPEC-PARTE2 §3.1).
  const paneNotes = usePaneNotes();

  interface Props {
    store: ProjectStore;
    readOnly?: boolean;
    plan?: boolean;
    oncreate?: (c: ProjectCreate) => void;
    onview?: (v: ProjectView) => void;
    open: (path: string | null | undefined, split?: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store, readOnly = false, oncreate, onview, open, onflash }: Props = $props();

  const st = $derived(store.status);
  const today = todayLocal();
  const projectMeta = $derived(store.current);
  let sprint = $state<SprintData | null>(null);
  let busy = $state<string | null>(null);

  $effect(() => {
    const cur = st?.current;
    void store.rev;
    if (!cur) {
      sprint = null;
      return;
    }
    const ctl = new AbortController();
    untrack(() => {
      void loadSprint(store.vaultID, cur, [], ctl.signal).then(
        (d) => (sprint = d),
        () => {},
      );
    });
    return () => ctl.abort();
  });

  const curRow = $derived(st?.sprints.find((s) => s.path === st.current) ?? null);
  const sprintPct = $derived(curRow && curRow.total_est > 0 ? Math.floor((100 * curRow.done_est) / curRow.total_est) : 0);
  const health = $derived(st?.health);

  function epicColor(c: string | undefined): string | undefined {
    if (!c) return undefined;
    if (/^[1-6]$/.test(c)) return `var(--canvas-${c})`;
    if (/^#[0-9a-f]{6}$/i.test(c)) return c;
    return `var(--color-${c}, var(--color-primary))`;
  }

  function clickOpen(e: MouseEvent, path: string | undefined): void {
    open(path, e.metaKey || e.ctrlKey);
  }
  function keyOpen(e: KeyboardEvent, path: string | undefined): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      open(path, false);
    } else if (e.key === 'v') {
      e.preventDefault();
      open(path, true);
    }
  }

  async function run(name: string, fn: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = name;
    try {
      await fn();
    } catch (e) {
      onflash((e as Error).message || t.home.notDone, 'warn');
    } finally {
      busy = null;
    }
  }

  const daily = () =>
    run('daily', async () => {
      const r = await openDaily(store);
      if ('error' in r) return onflash(r.error, 'warn');
      if (r.created) onflash(t.home.dailyCreated);
      open(pathOfID(r.id));
    });
  const review = () =>
    run('review', async () => {
      const sp = st?.current ?? [...(st?.sprints ?? [])].reverse().find((s) => s.status === 'closed')?.path;
      if (!sp) return onflash(t.home.noSprintReview, 'warn');
      const r = await openReview(store, sp);
      if ('error' in r) return onflash(r.error, 'warn');
      if (r.created) onflash(t.home.reviewCreated);
      open(pathOfID(r.id));
    });
  const templates = () =>
    run('templates', async () => {
      const n = await createDefaultTemplates(store.vaultID);
      onflash(n ? plural(t.home.templatesCreated, n) : t.home.templatesExist);
    });
  const hasTemplates = $derived(!!noteIDOf('Modelos/Projeto/Daily.md'));

  /** open() takes a path; the sheet resolves it back to the id. */
  function pathOfID(id: string): string | undefined {
    return paneNotes().find((n) => n.id === id)?.path;
  }

  function issueLine(i: Issue): string {
    return [i.status, i.assignee ? '@' + i.assignee : '', i.est ? fmt(t.home.points, { n: fmtEst(i.est) }) : '', i.due ? fmt(t.home.due, { date: shortDate(i.due) }) : ''].filter(Boolean).join(' · ');
  }
</script>

<section class="ph" use:rowNav data-testid="project-home">
  {#if !st}
    <p class="ph-loading">{t.home.loading}</p>
  {:else}
    <header class="ph-head">
      <div class="ph-title">
        <h2>{st.title ?? projectMeta?.title ?? store.dir}</h2>
        {#if st.key}<span class="ph-key">{st.key}</span>{/if}
        {#if st.status}<span class="ph-chip">{st.status === 'active' ? t.home.active : st.status}</span>{/if}
      </div>
      <p class="ph-meta">
        {#if projectMeta?.cadence}<span>{fmt(t.home.cadence, { n: projectMeta.cadence.replace('w', '') })}</span>{/if}
        <span><CountUp value={st.issues.open} /> {t.home.openClosedA} · <CountUp value={st.issues.closed} /> {t.home.openClosedB}</span>
        {#if st.backlog_cards !== undefined}<span>{fmt(t.home.inBacklog, { n: st.backlog_cards })}</span>{/if}
        {#if st.velocity.sprints.length}<span>{fmt(t.home.velocity, { n: fmtEst(st.velocity.average) })}</span>{/if}
      </p>
      <button type="button" class="ui-btn ghost sm" data-row onclick={(e) => clickOpen(e, st.project)} onkeydown={(e) => keyOpen(e, st.project)}>{t.home.openProjectMd}</button>
    </header>

    {#if !readOnly}
      <div class="ph-actions" role="toolbar" aria-label={t.home.quickActions}>
        <button type="button" class="ui-btn sm primary" onclick={() => oncreate?.('issue')} data-testid="qa-issue">{t.home.newIssue}</button>
        <button type="button" class="ui-btn sm" onclick={() => oncreate?.('sprint')}>{t.home.newSprint}</button>
        <button type="button" class="ui-btn sm" onclick={() => { store.intent = 'plan'; onview?.('backlog'); }}>{t.home.planSprint}</button>
        {#if st.current}<button type="button" class="ui-btn sm" onclick={() => { store.intent = 'close'; onview?.('sprint'); }}>{t.home.closeSprint}</button>{/if}
        <button type="button" class="ui-btn sm" onclick={() => oncreate?.('milestone')}>{t.home.newMilestone}</button>
        <button type="button" class="ui-btn sm" onclick={() => oncreate?.('epic')}>{t.home.newEpic}</button>
        <span class="ph-sep" aria-hidden="true"></span>
        <button type="button" class="ui-btn ghost sm" onclick={daily} disabled={!!busy} title={t.home.dailyTitle}>{t.home.daily}</button>
        <button type="button" class="ui-btn ghost sm" onclick={review} disabled={!!busy} title={t.home.reviewTitle}>{t.home.review}</button>
        {#if !hasTemplates}<button type="button" class="ui-btn ghost sm" onclick={templates} disabled={!!busy}>{t.home.createTemplates}</button>{/if}
      </div>
    {/if}

    <div class="ph-grid">
      <article class="ph-card ph-sprint" data-testid="project-sprint-card">
        <h3>{t.home.currentSprint}</h3>
        {#if curRow}
          <button type="button" class="ph-row ph-sprint-head" data-row onclick={() => onview?.('sprint')} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), onview?.('sprint'))}>
            <strong>{curRow.name ?? sprintName(curRow.path)}</strong>
            {#if curRow.goal ?? sprint?.goal}<span class="ph-goal">{curRow.goal ?? sprint?.goal}</span>{/if}
          </button>
          <p class="ph-dates">
            {shortDate(curRow.start)} – {shortDate(curRow.end)}
            {#if sprint?.status.days_left !== undefined}· {sprint.status.days_left === 1 ? t.home.lastDay : plural(t.home.daysLeft, sprint.status.days_left)}{/if}
            {#if health}<span class="ph-health" data-state={health.state}><i aria-hidden="true"></i>{healthLabel(health.state)}</span>{/if}
          </p>
          {#if sprint?.status.burndown?.length}
            <BurndownChart points={sprint.status.burndown} {today} spark height={48} label="Burndown" />
          {/if}
          <Meter percent={sprintPct} label={fmt(t.home.pointsDone, { done: fmtEst(curRow.done_est), total: fmtEst(curRow.total_est) })} />
          {#if health && health.scope_added > 0}<p class="ph-note">{fmt(t.home.scopeAdded, { n: fmtEst(health.scope_added) })}</p>{/if}
        {:else}
          <p class="ph-empty">{t.home.noSprint}</p>
          {#if !readOnly}<button type="button" class="ui-btn sm" onclick={() => oncreate?.('sprint')}>{t.home.startSprint}</button>{/if}
        {/if}
      </article>

      <article class="ph-card" data-testid="project-milestones">
        <h3>{t.home.milestones}</h3>
        {#if !st.milestones.length}<p class="ph-empty">{t.home.noMilestones}</p>{/if}
        <ul class="ph-list">
          {#each st.milestones as m (m.path)}
            <li>
              <button type="button" class="ph-row" data-row data-item="milestone" data-path={m.path} data-done={m.state === 'concluído'} data-label={m.title} onclick={(e) => clickOpen(e, m.path)} onkeydown={(e) => keyOpen(e, m.path)}>
                <span class="ph-row-top">
                  <span class="ph-dia" data-state={m.state} aria-hidden="true">◆</span>
                  <span class="ph-name">{m.title}</span>
                  <span class="ph-state" data-state={m.state}>{stateLabel(m.state)}</span>
                  {#if m.due}<span class="ph-due">{shortDate(m.due)}</span>{/if}
                </span>
                <Meter percent={m.percent} color={m.state === 'atrasado' ? 'var(--color-error)' : m.state === 'concluído' ? 'var(--ok)' : undefined} />
              </button>
            </li>
          {/each}
        </ul>
      </article>

      <article class="ph-card" data-testid="project-epics">
        <h3>{t.home.epics}</h3>
        {#if !st.epics.length}<p class="ph-empty">{t.home.noEpics}</p>{/if}
        <ul class="ph-list">
          {#each st.epics as ep (ep.path)}
            <li>
              <button type="button" class="ph-row" data-row data-item="epic" data-path={ep.path} data-done={ep.state === 'concluído'} data-label={ep.title} onclick={(e) => clickOpen(e, ep.path)} onkeydown={(e) => keyOpen(e, ep.path)}>
                <span class="ph-row-top">
                  <span class="ph-swatch" style:background={epicColor(ep.color)} aria-hidden="true"></span>
                  <span class="ph-name">{ep.title}</span>
                  <span class="ph-state" data-state={ep.state}>{stateLabel(ep.state)}</span>
                  <span class="ph-due">{ep.done}/{ep.issues}</span>
                </span>
                <Meter percent={ep.percent} color={epicColor(ep.color)} />
              </button>
            </li>
          {/each}
        </ul>
      </article>

      <article class="ph-card ph-recent" data-testid="project-recent">
        <h3>{t.home.recentIssues}</h3>
        {#if !st.recent_issues.length}<p class="ph-empty">{t.home.noIssues}</p>{/if}
        <ul class="ph-list">
          {#each st.recent_issues as i (i.path)}
            <li>
              <button type="button" class="ph-row ph-issue" class:done={i.done} data-row data-item="issue" data-path={i.path} data-done={i.done} data-label={i.key ?? i.title} onclick={(e) => clickOpen(e, i.path)} onkeydown={(e) => keyOpen(e, i.path)} title={t.home.issueRowTitle}>
                <span class="ph-ikey">{i.key ?? ''}</span>
                <span class="ph-name">{i.title}</span>
                <span class="ph-imeta">{issueLine(i)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </article>
    </div>
  {/if}
</section>

<style>
  /* Epic colours 1–6: the JSON Canvas presets (CanvasView). */
  .ph {
    --canvas-1: var(--color-error);
    --canvas-2: color-mix(in oklch, var(--color-error) 50%, var(--color-warning));
    --canvas-3: var(--color-warning);
    --canvas-4: color-mix(in oklch, var(--color-info) 50%, var(--color-warning));
    --canvas-5: var(--color-info);
    --canvas-6: var(--color-secondary);
  }
  .ph { padding: var(--sp-3) var(--sp-4) var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; }
  .ph-loading { color: var(--ink-3); font-size: var(--text-sm); }
  .ph-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-3); }
  .ph-title { display: flex; align-items: baseline; gap: var(--sp-2); min-width: 0; }
  .ph-title h2 { margin: 0; font-size: var(--text-lg, 1.25rem); color: var(--ink-1); }
  .ph-key { font-family: var(--font-mono, monospace); font-size: var(--text-xs); color: var(--ink-2); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 0 6px; }
  .ph-chip { font-size: var(--text-xs); color: var(--ink-2); display: inline-flex; align-items: center; gap: 5px; }
  .ph-chip::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: var(--ok); }
  .ph-meta { flex: 1 1 100%; order: 3; margin: 0; display: flex; flex-wrap: wrap; gap: var(--sp-3); font-size: var(--text-xs); color: var(--ink-3); }
  .ph-head > .ui-btn { margin-left: auto; }
  .ph-actions { display: flex; flex-wrap: wrap; gap: var(--sp-1); align-items: center; }
  .ph-sep { width: 1px; height: 18px; background: var(--hairline); margin: 0 var(--sp-1); }
  .ph-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: var(--sp-3); }
  .ph-card { background: var(--surface-1, transparent); border: 1px solid var(--hairline-soft); border-radius: var(--radius-md, 10px); padding: var(--sp-3); display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .ph-card h3 { margin: 0; font-size: var(--text-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); font-weight: 600; }
  .ph-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .ph-row { all: unset; box-sizing: border-box; width: 100%; display: flex; flex-direction: column; gap: 4px; padding: 6px 8px; border-radius: var(--radius-sm); cursor: pointer; min-width: 0; }
  .ph-row:hover { background: var(--tint-hover); }
  .ph-row:focus-visible { box-shadow: var(--focus-ring); }
  .ph-row-top { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; font-size: var(--text-sm); }
  .ph-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-1); }
  .ph-due { font-size: var(--text-xs); color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .ph-state { font-size: var(--text-xs); color: var(--ink-3); }
  .ph-state[data-state='atrasado'] { color: var(--color-error); }
  .ph-state[data-state='concluído'] { color: var(--ink-2); }
  .ph-dia { font-size: 11px; color: var(--color-primary); }
  .ph-dia[data-state='atrasado'] { color: var(--color-error); }
  .ph-dia[data-state='concluído'] { color: var(--ok); }
  .ph-swatch { width: 10px; height: 10px; border-radius: 3px; background: var(--color-primary); flex: none; }
  .ph-sprint-head { flex-direction: row; align-items: baseline; gap: var(--sp-2); padding: 4px 0; }
  .ph-sprint-head strong { color: var(--ink-1); }
  .ph-goal { color: var(--ink-2); font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ph-dates { margin: 0; font-size: var(--text-xs); color: var(--ink-3); display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
  .ph-health { display: inline-flex; align-items: center; gap: 5px; color: var(--ink-2); font-weight: 600; }
  .ph-health i { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
  .ph-health[data-state='at_risk'] i { background: var(--color-warning); }
  .ph-health[data-state='behind'] i { background: var(--color-error); }
  .ph-note { margin: 0; font-size: var(--text-xs); color: var(--ink-3); }
  .ph-empty { margin: 0; color: var(--ink-3); font-size: var(--text-sm); }
  .ph-issue { flex-direction: row; align-items: baseline; gap: var(--sp-2); }
  .ph-issue.done .ph-name { color: var(--ink-3); text-decoration: line-through; }
  .ph-ikey { font-family: var(--font-mono, monospace); font-size: var(--text-xs); color: var(--ink-3); min-width: 6ch; }
  .ph-imeta { font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
  .ph-recent { grid-column: 1 / -1; }
  @media (max-width: 720px) {
    .ph { padding: var(--sp-2) var(--sp-3) var(--sp-4); }
    .ph-grid { grid-template-columns: 1fr; }
    .ph-imeta { display: none; }
  }
</style>
