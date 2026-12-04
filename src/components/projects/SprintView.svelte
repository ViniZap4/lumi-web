<script lang="ts">
  // Sprint (SPEC-PROJECTS §4.3): the current sprint (or any, by a select)
  // with its goal, dates, days left, burndown, capacity, scope added and
  // lanes; "Abrir quadro" opens the board; "Fechar sprint" carries the
  // unfinished cards to the backlog or the next sprint (sprint.close).
  import CountUp from '../CountUp.svelte';
  import { untrack } from 'svelte';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate, ProjectView } from '../../views/vault/workspace.svelte.ts';
  import { closeSprint, listIssues, ProjectOpError } from '../../lib/projects/api.ts';
  import { loadSprint, sprintName, type SprintData } from '../../lib/projects/sprint-data.ts';
  import { fmtEst, healthLabel, shortDate } from '../../lib/projects/charts.ts';
  import { sumEst } from '../../lib/projects/plan.ts';
  import { todayLocal } from '../../lib/dates/when.ts';
  import { rowNav } from '../../lib/projects/rownav.ts';
  import BurndownChart from './BurndownChart.svelte';
  import Meter from './Meter.svelte';

  interface Props {
    store: ProjectStore;
    readOnly?: boolean;
    plan?: boolean;
    oncreate?: (c: ProjectCreate) => void;
    onview?: (v: ProjectView) => void;
    open: (path: string | null | undefined, split?: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store, readOnly = false, oncreate, open, onflash }: Props = $props();

  const today = todayLocal();
  const all = $derived(store.status?.sprints ?? []);
  let chosen = $state<string>('');
  $effect(() => {
    if (!chosen || !all.some((s) => s.path === chosen)) chosen = store.status?.current ?? all.filter((s) => s.status !== 'closed').at(-1)?.path ?? all.at(-1)?.path ?? '';
  });
  let data = $state<SprintData | null>(null);
  let error = $state<string | null>(null);
  let closing = $state(untrack(() => store.intent === 'close'));
  untrack(() => {
    if (store.intent === 'close') store.intent = null;
  });
  let carry = $state<'backlog' | 'next'>('backlog');
  let nextPath = $state('');
  let busy = $state(false);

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
          error = d ? null : 'Sprint não encontrado neste livro.';
        }
      } catch (e) {
        if (!ctl.signal.aborted) error = e instanceof ProjectOpError ? e.message : 'Não foi possível ler o sprint.';
      }
    });
    return () => ctl.abort();
  });

  const row = $derived(all.find((s) => s.path === chosen));
  const isClosed = $derived((data?.status.status ?? row?.status) === 'closed');
  const health = $derived(store.status?.health?.sprint === chosen ? store.status.health : undefined);
  const nextOptions = $derived(all.filter((s) => s.path !== chosen && s.status !== 'closed'));
  $effect(() => {
    if (!nextPath && nextOptions.length) nextPath = nextOptions[0].path;
  });
  const openCards = $derived((data?.cards ?? []).filter((c) => !c.done));
  // Issue-aware sums from project.status (P11) when the sprint is listed there.
  const doneEst = $derived(row?.done_est ?? data?.status.done_est ?? 0);
  const totalEst = $derived(row?.total_est ?? data?.status.total_est ?? 0);
  const pct = $derived(totalEst > 0 ? Math.floor((100 * doneEst) / totalEst) : 0);

  async function doClose(): Promise<void> {
    if (busy || !chosen) return;
    busy = true;
    try {
      const args: { sprint: string; carry: 'backlog' | 'next'; next?: string; backlog?: string } = { sprint: chosen, carry };
      if (carry === 'next') {
        if (!nextPath) throw new ProjectOpError('invalid_args', 'Escolha o próximo sprint.');
        args.next = nextPath;
      } else args.backlog = (store.dir ? store.dir + '/' : '') + 'backlog.md';
      const r = await closeSprint(store.vaultID, args, (cs) => store.wrote(cs));
      onflash(r.already_closed ? 'Este sprint já estava fechado.' : `Sprint fechado · ${r.carried} cart${r.carried === 1 ? 'ão levado' : 'ões levados'} para ${carry === 'next' ? sprintName(r.to) : 'o backlog'}.`);
      closing = false;
      await store.changed();
    } catch (e) {
      onflash(e instanceof ProjectOpError ? e.message : 'Não foi possível fechar o sprint.', 'warn');
    } finally {
      busy = false;
    }
  }
</script>

<section class="sv" use:rowNav data-testid="project-sprint">
  {#if !all.length}
    <div class="sv-empty">
      <p>Nenhum sprint neste projeto.</p>
      {#if !readOnly}<button type="button" class="ui-btn sm primary" onclick={() => oncreate?.('sprint')}>Novo sprint</button>{/if}
    </div>
  {:else}
    <header class="sv-head">
      <select class="sv-pick" bind:value={chosen} aria-label="Sprint" data-testid="sprint-select">
        {#each [...all].reverse() as s (s.path)}
          <option value={s.path}>{s.name ?? sprintName(s.path)}{s.path === store.status?.current ? ' · atual' : s.status === 'closed' ? ' · fechado' : ''}</option>
        {/each}
      </select>
      {#if data?.goal}<span class="sv-goal" title="Objetivo">{data.goal}</span>{/if}
      <span class="sv-spacer"></span>
      {#if !readOnly}
        <button type="button" class="ui-btn ghost sm" onclick={() => oncreate?.('sprint')}>Novo sprint</button>
        {#if !isClosed}<button type="button" class="ui-btn sm" onclick={() => (closing = !closing)} aria-expanded={closing} data-testid="sprint-close-toggle">Fechar sprint</button>{/if}
      {/if}
      <button type="button" class="ui-btn ghost sm" data-row onclick={(e) => open(chosen, e.metaKey || e.ctrlKey)}>Abrir quadro</button>
    </header>

    {#if closing && !isClosed && !readOnly}
      <div class="sv-close" role="group" aria-label="Fechar sprint" data-testid="sprint-close">
        <p><strong>{openCards.length}</strong> cart{openCards.length === 1 ? 'ão não concluído' : 'ões não concluídos'} ({fmtEst(sumEst(openCards))} pontos). Levar para:</p>
        <label><input type="radio" bind:group={carry} value="backlog" /> Backlog</label>
        <label class:off={!nextOptions.length}><input type="radio" bind:group={carry} value="next" disabled={!nextOptions.length} /> Próximo sprint</label>
        {#if carry === 'next' && nextOptions.length}
          <select bind:value={nextPath} aria-label="Próximo sprint">
            {#each nextOptions as s (s.path)}<option value={s.path}>{s.name ?? sprintName(s.path)}</option>{/each}
          </select>
        {/if}
        <span class="sv-spacer"></span>
        <button type="button" class="ui-btn ghost sm" onclick={() => (closing = false)}>Cancelar</button>
        <button type="button" class="ui-btn sm primary" disabled={busy} onclick={doClose} data-testid="sprint-close-run">Fechar sprint</button>
      </div>
    {/if}

    {#if error}<p class="sv-err" role="alert">{error}</p>{/if}

    {#if data}
      <div class="sv-stats">
        <div class="sv-stat"><span class="sv-k">Datas</span><span class="sv-v">{shortDate(data.status.start)} – {shortDate(data.status.end)}</span></div>
        <div class="sv-stat"><span class="sv-k">Restam</span><span class="sv-v">{isClosed ? 'fechado' : data.status.days_left !== undefined ? `${data.status.days_left} dias` : '–'}</span></div>
        <div class="sv-stat"><span class="sv-k">Concluído</span><span class="sv-v"><CountUp value={doneEst} format={(n) => fmtEst(Math.round(n * 10) / 10)} /> / {fmtEst(totalEst)}</span></div>
        {#if health}
          <div class="sv-stat"><span class="sv-k">Ritmo</span><span class="sv-v sv-health" data-state={health.state}><i aria-hidden="true"></i>{healthLabel(health.state)}</span></div>
          {#if health.scope_added > 0}<div class="sv-stat"><span class="sv-k">Escopo adicionado</span><span class="sv-v">+{fmtEst(health.scope_added)}</span></div>{/if}
        {/if}
      </div>
      <div class="sv-grid">
        <div class="sv-chart">
          <BurndownChart points={data.status.burndown ?? []} {today} label="Burndown" />
        </div>
        <div class="sv-side">
          <Meter percent={pct} label="Progresso" />
          <Meter used={row?.total_est ?? data.status.total_est} capacity={data.capacity} label="Capacidade" testid="sprint-capacity" />
          <ul class="sv-lanes" aria-label="Colunas">
            {#each data.status.lanes as l (l.title)}
              <li class:complete={l.complete}>
                <span class="sv-lane">{#if l.complete}<span class="sv-ok" aria-label="coluna de concluídos">✓</span> {/if}{l.title}</span>
                <span class="sv-lane-n">{l.cards} · {fmtEst(l.est)} pt</span>
              </li>
            {/each}
          </ul>
        </div>
      </div>
      <div class="sv-cards">
        <h4>Cartões</h4>
        <ul>
          {#each data.cards as c (c.key)}
            <li>
              <button type="button" class="sv-card" class:done={c.done} data-row data-item={c.issue ? 'issue' : 'card'} data-path={c.issue?.path} data-board={chosen} data-addr={JSON.stringify(c.addr)} data-done={c.done} data-label={c.issue?.key ?? c.title} onclick={(e) => c.issue ? open(c.issue.path, e.metaKey || e.ctrlKey) : open(chosen, e.metaKey || e.ctrlKey)} onkeydown={(e) => { if ((e.key === 'v' || e.key === 'o') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); open(c.issue?.path ?? chosen, true); } }}>
                <span class="sv-card-lane">{c.lane}</span>
                <span class="sv-card-t">{c.title}</span>
                {#if c.issue?.assignee}<span class="sv-who">@{c.issue.assignee}</span>{/if}
                <span class="sv-est">{fmtEst(c.est)}</span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    {:else if !error}
      <p class="sv-hint">Carregando…</p>
    {/if}
  {/if}
</section>

<style>
  .sv { padding: var(--sp-3) var(--sp-4) var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; }
  .sv-empty { margin: auto; display: flex; flex-direction: column; align-items: center; gap: var(--sp-2); color: var(--ink-3); }
  .sv-head { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
  .sv-pick { font: inherit; font-weight: 600; font-size: var(--text-sm); color: var(--ink-1); background: transparent; border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 3px 6px; }
  .sv-goal { color: var(--ink-2); font-size: var(--text-sm); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 40ch; }
  .sv-spacer { flex: 1; }
  .sv-close { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2) var(--sp-3); padding: var(--sp-2) var(--sp-3); border: 1px solid color-mix(in oklch, var(--color-warning) 50%, transparent); border-radius: var(--radius-md, 10px); background: color-mix(in oklch, var(--color-warning) 8%, transparent); font-size: var(--text-sm); }
  .sv-close p { margin: 0; flex: 1 1 100%; color: var(--ink-1); }
  .sv-close label { display: inline-flex; align-items: center; gap: 4px; color: var(--ink-2); }
  .sv-close label.off { opacity: 0.5; }
  .sv-close select { font: inherit; font-size: var(--text-sm); background: var(--surface-0); color: var(--ink-1); border: 1px solid var(--hairline); border-radius: var(--radius-sm); }
  .sv-err { color: var(--color-warning); font-size: var(--text-sm); margin: 0; }
  .sv-hint { color: var(--ink-3); font-size: var(--text-sm); }
  .sv-stats { display: flex; flex-wrap: wrap; gap: var(--sp-2) var(--sp-5); }
  .sv-stat { display: flex; flex-direction: column; gap: 2px; }
  .sv-k { font-size: var(--text-xs); color: var(--ink-3); }
  .sv-v { font-size: var(--text-base, 1rem); color: var(--ink-1); font-weight: 600; font-variant-numeric: tabular-nums; }
  .sv-health { display: inline-flex; align-items: center; gap: 6px; }
  .sv-health i { width: 8px; height: 8px; border-radius: 50%; background: var(--ok); }
  .sv-health[data-state='at_risk'] i { background: var(--color-warning); }
  .sv-health[data-state='behind'] i { background: var(--color-error); }
  .sv-grid { display: grid; grid-template-columns: minmax(0, 2fr) minmax(220px, 1fr); gap: var(--sp-4); align-items: start; }
  .sv-side { display: flex; flex-direction: column; gap: var(--sp-3); }
  .sv-lanes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; font-size: var(--text-sm); }
  .sv-lanes li { display: flex; justify-content: space-between; gap: var(--sp-2); padding: 4px 0; border-bottom: 1px solid var(--hairline-soft); }
  .sv-ok { color: var(--ok); font-weight: 700; }
  .sv-lane { color: var(--ink-1); }
  .sv-lane-n { color: var(--ink-3); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
  .sv-cards h4 { margin: 0 0 var(--sp-1); font-size: var(--text-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); }
  .sv-cards ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .sv-card { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: var(--sp-2); padding: 5px 8px; border-radius: var(--radius-sm); cursor: pointer; font-size: var(--text-sm); }
  .sv-card:hover { background: var(--tint-hover); }
  .sv-card:focus-visible { box-shadow: var(--focus-ring); }
  .sv-card.done .sv-card-t { color: var(--ink-3); text-decoration: line-through; }
  .sv-card-lane { font-size: var(--text-xs); color: var(--ink-3); width: 9ch; flex: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sv-card-t { flex: 1; min-width: 0; color: var(--ink-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sv-who { font-size: var(--text-xs); color: var(--ink-3); }
  .sv-est { font-size: var(--text-xs); color: var(--ink-2); font-variant-numeric: tabular-nums; }
  @media (max-width: 720px) {
    .sv { padding: var(--sp-2) var(--sp-3) var(--sp-4); }
    .sv-grid { grid-template-columns: 1fr; }
    .sv-card-lane { display: none; }
  }
</style>
