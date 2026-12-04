<script lang="ts">
  // Backlog (SPEC-PROJECTS §4.2): the backlog board's lanes and cards with
  // estimates (issue est, else [est:: n], else 1), and the "Planejar
  // sprint" mode: select cards (x / Space / click), pick the sprint, watch
  // the capacity meter, then "Planejar" runs sprint.plan.
  import { untrack } from 'svelte';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import { noteIDOf } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate, ProjectView } from '../../views/vault/workspace.svelte.ts';
  import { listIssues, planSprint, readBoard, ProjectOpError } from '../../lib/projects/api.ts';
  import { planCards, plannableSprints, sprintPlanArgs, sumEst, type PlanCard } from '../../lib/projects/plan.ts';
  import { loadSprint, sprintName, type SprintData } from '../../lib/projects/sprint-data.ts';
  import { fmtEst } from '../../lib/projects/charts.ts';
  import { todayLocal } from '../../lib/dates/when.ts';
  import { rowNav } from '../../lib/projects/rownav.ts';
  import Meter from './Meter.svelte';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    store: ProjectStore;
    readOnly?: boolean;
    plan?: boolean;
    oncreate?: (c: ProjectCreate) => void;
    onview?: (v: ProjectView) => void;
    open: (path: string | null | undefined, split?: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store, readOnly = false, plan = false, oncreate, open, onflash }: Props = $props();

  const backlogPath = $derived((store.dir ? store.dir + '/' : '') + 'backlog.md');
  let cards = $state.raw<PlanCard[]>([]);
  let lanes = $state.raw<string[]>([]);
  let error = $state<string | null>(null);
  let loading = $state(true);
  let planning = $state(untrack(() => plan || store.intent === 'plan'));
  let selected = $state(new Set<string>());
  let target = $state<string>('');
  let targetData = $state<SprintData | null>(null);
  let busy = $state(false);
  untrack(() => {
    if (store.intent === 'plan') store.intent = null;
  });

  const today = todayLocal();
  const sprints = $derived(plannableSprints(store.status?.sprints ?? [], store.status?.current, today));
  $effect(() => {
    if (!target && sprints.length) target = sprints[0].path;
  });

  $effect(() => {
    void store.rev;
    const p = backlogPath;
    const ctl = new AbortController();
    untrack(() => void load(p, ctl.signal));
    return () => ctl.abort();
  });

  async function load(p: string, signal: AbortSignal): Promise<void> {
    loading = true;
    const id = noteIDOf(p);
    if (!id) {
      error = tp.backlog.noBacklog;
      loading = false;
      return;
    }
    try {
      const [board, issues] = await Promise.all([readBoard(store.vaultID, id, signal), listIssues(store.vaultID, store.path!, {}, signal)]);
      if (signal.aborted) return;
      cards = planCards(board, p, issues);
      lanes = board.lanes.map((l) => l.title);
      error = null;
      const keys = new Set(cards.map((c) => c.key));
      selected = new Set([...selected].filter((k) => keys.has(k)));
    } catch (e) {
      if (!signal.aborted) error = e instanceof ProjectOpError ? e.message : tp.backlog.readFailed;
    } finally {
      loading = false;
    }
  }

  // The target sprint's current load and capacity.
  $effect(() => {
    const t = target;
    void store.rev;
    if (!t || !planning) return;
    const ctl = new AbortController();
    untrack(() => void loadSprint(store.vaultID, t, [], ctl.signal).then((d) => (targetData = d), () => (targetData = null)));
    return () => ctl.abort();
  });

  const picked = $derived(cards.filter((c) => selected.has(c.key)));
  const pickedEst = $derived(sumEst(picked));
  const targetRow = $derived(store.status?.sprints.find((s) => s.path === target));
  // project.status sums are issue-aware (P11); sprint.status reads card tokens only.
  const targetUsed = $derived(targetRow?.total_est ?? targetData?.status.total_est ?? 0);

  function toggle(c: PlanCard): void {
    if (!planning || readOnly) return;
    const s = new Set(selected);
    if (s.has(c.key)) s.delete(c.key);
    else s.add(c.key);
    selected = s;
  }

  // Projects v2 keymap (Backlog tab): ⏎ opens the issue, o beside,
  // V selects (plan mode, visual), x / space toggles the selection,
  // p plans the selection into the active sprint, P into the next one,
  // a a new issue.
  function onrow(e: KeyboardEvent, c: PlanCard): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (planning && e.key === 'x') {
      e.preventDefault();
      toggle(c);
    } else if (e.key === 'V' && !readOnly) {
      e.preventDefault();
      if (!planning) {
        planning = true;
        selected = new Set();
      }
      toggle(c);
    } else if ((e.key === 'p' || e.key === 'P') && planning && !readOnly) {
      e.preventDefault();
      if (!picked.length) toggle(c);
      const next = e.key === 'P' ? sprints.find((s) => s.path !== store.status?.current) ?? sprints[1] : sprints.find((s) => s.path === store.status?.current) ?? sprints[0];
      if (next) {
        target = next.path;
        void doPlan();
      } else onflash(tp.backlog.noOpenSprint, 'warn');
    } else if (e.key === 'a' && !readOnly) {
      e.preventDefault();
      oncreate?.('issue');
    } else if (e.key === 'Escape' && planning) {
      e.preventDefault();
      e.stopPropagation();
      planning = false;
      selected = new Set();
    } else if (e.key === 'Enter' && c.issue) {
      e.preventDefault();
      open(c.issue.path, false);
    } else if ((e.key === 'o' || e.key === 'v') && c.issue) {
      e.preventDefault();
      open(c.issue.path, true);
    }
  }

  function onclick(e: MouseEvent, c: PlanCard): void {
    if (planning) return toggle(c);
    if (c.issue) open(c.issue.path, e.metaKey || e.ctrlKey);
  }

  async function doPlan(): Promise<void> {
    if (!target || !picked.length || busy) return;
    busy = true;
    try {
      await planSprint(store.vaultID, sprintPlanArgs(cards, selected, target, backlogPath), (cs) => store.wrote(cs));
      onflash(plural(tp.backlog.planned, picked.length, { sprint: sprintName(target) }));
      selected = new Set();
      await store.changed();
    } catch (e) {
      onflash(e instanceof ProjectOpError ? e.message : tp.backlog.planFailed, 'warn');
    } finally {
      busy = false;
    }
  }
</script>

<section class="bl" use:rowNav data-testid="project-backlog" data-plan={planning}>
  <header class="bl-head">
    <h3>{tp.backlog.title}</h3>
    <span class="bl-count">{fmt(tp.backlog.count, { cards: cards.length, points: fmtEst(sumEst(cards)) })}</span>
    <span class="bl-spacer"></span>
    {#if !readOnly}
      <button type="button" class="ui-btn sm" class:primary={!planning} aria-pressed={planning} onclick={() => { planning = !planning; selected = new Set(); }} data-testid="backlog-plan-toggle">{planning ? tp.backlog.exitPlan : tp.backlog.plan}</button>
      <button type="button" class="ui-btn ghost sm" onclick={() => oncreate?.('issue')}>{tp.backlog.newIssue}</button>
    {/if}
    <button type="button" class="ui-btn ghost sm" onclick={(e) => open(backlogPath, e.metaKey || e.ctrlKey)}>{tp.backlog.openBoard}</button>
  </header>

  {#if planning}
    <div class="bl-plan" data-testid="backlog-plan-bar">
      {#if sprints.length}
        <label class="bl-target">
          <span>{tp.backlog.sprint}</span>
          <select bind:value={target} data-testid="backlog-plan-target">
            {#each sprints as s (s.path)}
              <option value={s.path}>{s.name ?? sprintName(s.path)}{s.path === store.status?.current ? ' ' + tp.backlog.current : ''}</option>
            {/each}
          </select>
        </label>
        <div class="bl-meter">
          <Meter used={targetUsed} adding={pickedEst} capacity={targetData?.capacity ?? null} label={plural(tp.backlog.selected, picked.length, { points: fmtEst(pickedEst) })} testid="capacity-meter" />
        </div>
        <button type="button" class="ui-btn sm primary" disabled={!picked.length || busy} onclick={doPlan} data-testid="backlog-plan-run">{tp.backlog.planRun} {picked.length ? `(${picked.length})` : ''}</button>
      {:else}
        <p class="bl-hint">{tp.backlog.noOpen}</p>
        <button type="button" class="ui-btn sm" onclick={() => oncreate?.('sprint')}>{tp.backlog.newSprint}</button>
      {/if}
      <span class="bl-keys">{tp.backlog.keys}</span>
    </div>
  {/if}

  {#if error}<p class="bl-err" role="alert">{error}</p>{/if}
  {#if loading && !cards.length}<p class="bl-hint">{tp.backlog.loading}</p>{/if}

  <div class="bl-lanes">
    {#each lanes as lane (lane)}
      {@const lc = cards.filter((c) => c.lane === lane)}
      <div class="bl-lane">
        <h4><span>{lane}</span><span class="bl-lane-n">{lc.length} · {fmtEst(sumEst(lc))}</span></h4>
        {#if !lc.length}<p class="bl-hint">{tp.backlog.empty}</p>{/if}
        <ul>
          {#each lc as c (c.key)}
            <li>
              <!-- svelte-ignore a11y_no_noninteractive_element_to_interactive_role -->
              <button
                type="button"
                class="bl-card"
                class:sel={selected.has(c.key)}
                class:done={c.done}
                data-row
                data-item={c.issue ? 'issue' : 'card'}
                data-path={c.issue?.path}
                data-board={backlogPath}
                data-addr={JSON.stringify(c.addr)}
                data-done={c.done}
                data-label={c.issue?.key ?? c.title}
                role={planning ? 'checkbox' : undefined}
                aria-checked={planning ? selected.has(c.key) : undefined}
                onclick={(e) => onclick(e, c)}
                onkeydown={(e) => onrow(e, c)}
                data-testid="backlog-card"
              >
                {#if planning}<span class="bl-check" aria-hidden="true">{selected.has(c.key) ? '✓' : ''}</span>{/if}
                <span class="bl-title">{c.title}</span>
                {#if c.issue?.assignee}<span class="bl-who">@{c.issue.assignee}</span>{/if}
                <span class="bl-est" class:guess={!c.estKnown} title={c.estKnown ? tp.backlog.estimate : tp.backlog.noEstimate}>{fmtEst(c.est)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {/each}
  </div>
</section>

<style>
  .bl { padding: var(--sp-3) var(--sp-4) var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; }
  .bl-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
  .bl-head h3 { margin: 0; font-size: var(--text-base, 1rem); color: var(--ink-1); }
  .bl-count { font-size: var(--text-xs); color: var(--ink-3); }
  .bl-spacer { flex: 1; }
  .bl-plan { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); padding: var(--sp-2) var(--sp-3); border: 1px solid var(--accent-line, var(--hairline)); background: var(--accent-wash, var(--surface-1)); border-radius: var(--radius-md, 10px); }
  .bl-target { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-xs); color: var(--ink-3); }
  .bl-target select { font: inherit; font-size: var(--text-sm); color: var(--ink-1); background: var(--surface-0); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 2px 6px; }
  .bl-meter { flex: 1 1 220px; min-width: 0; }
  .bl-keys { font-size: var(--text-xs); color: var(--ink-3); }
  .bl-lanes { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--sp-3); align-items: start; }
  .bl-lane h4 { margin: 0 0 var(--sp-1); display: flex; justify-content: space-between; font-size: var(--text-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); }
  .bl-lane-n { font-variant-numeric: tabular-nums; text-transform: none; letter-spacing: 0; }
  .bl-lane ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .bl-card { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: var(--sp-2); padding: 7px 10px; border: 1px solid var(--hairline-soft); border-radius: var(--radius-sm); background: var(--surface-1, transparent); cursor: pointer; font-size: var(--text-sm); transition: border-color var(--dur-fade, 120ms) var(--ease, ease), background var(--dur-fade, 120ms) var(--ease, ease); }
  .bl-card:hover { background: var(--tint-hover); }
  .bl-card:focus-visible { box-shadow: var(--focus-ring); }
  .bl-card.sel { border-color: var(--color-primary); background: var(--accent-wash, var(--tint-active)); }
  .bl-card.done .bl-title { color: var(--ink-3); text-decoration: line-through; }
  .bl-check { width: 16px; height: 16px; flex: none; border-radius: 4px; border: 1.5px solid var(--ink-3); display: grid; place-items: center; font-size: 11px; color: var(--color-background); }
  .sel .bl-check { background: var(--color-primary); border-color: var(--color-primary); }
  .bl-title { flex: 1; min-width: 0; color: var(--ink-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bl-who { font-size: var(--text-xs); color: var(--ink-3); }
  .bl-est { font-size: var(--text-xs); font-variant-numeric: tabular-nums; color: var(--ink-2); border: 1px solid var(--hairline); border-radius: 999px; padding: 0 7px; min-width: 2ch; text-align: center; }
  .bl-est.guess { color: var(--ink-4); border-style: dotted; }
  .bl-hint { color: var(--ink-3); font-size: var(--text-xs); margin: 0; }
  .bl-err { color: var(--color-warning); font-size: var(--text-sm); margin: 0; }
  @media (max-width: 720px) {
    .bl { padding: var(--sp-2) var(--sp-3) var(--sp-4); }
    .bl-keys { display: none; }
  }
  @media (prefers-reduced-motion: reduce) { .bl-card { transition: none; } }
</style>
