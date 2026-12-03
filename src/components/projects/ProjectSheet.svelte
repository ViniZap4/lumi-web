<script lang="ts">
  // The project sheet (lazy chunk; SPEC-PROJECTS §4): Projeto, Backlog,
  // Sprint, Roadmap, Issues and Relatórios over the stage, like the
  // dates sheet (SPEC-PARTE2 §2: no new navigation column). Opened by
  // Space P …, the palette and :projeto / :backlog / :sprint / :roadmap /
  // :issues / :relatorios; the create flows (Space n p/s/m/e/i) open it
  // with a dialog. Esc or q closes; 1–6 switch views from the sheet root.
  import { onDestroy, onMount, untrack } from 'svelte';
  import { notes } from '../../lib/notes.svelte.ts';
  import { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate, ProjectView } from '../../views/vault/workspace.svelte.ts';
  import ProjectHome from './ProjectHome.svelte';
  import BacklogView from './BacklogView.svelte';
  import SprintView from './SprintView.svelte';
  import RoadmapView from './RoadmapView.svelte';
  import IssuesView from './IssuesView.svelte';
  import ReportsView from './ReportsView.svelte';
  import CreateDialog from './CreateDialog.svelte';

  interface Props {
    vaultID: string;
    view: ProjectView;
    path: string | null;
    plan?: boolean;
    create?: ProjectCreate | null;
    readOnly?: boolean;
    onview: (v: ProjectView) => void;
    onpath: (p: string) => void;
    onopen: (noteID: string, split: boolean) => void;
    onclose: () => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { vaultID, view, path, plan = false, create = null, readOnly = false, onview, onpath, onopen, onclose, onflash }: Props = $props();

  const VIEWS: { id: ProjectView; label: string; key: string }[] = [
    { id: 'home', label: 'Projeto', key: 'p' },
    { id: 'backlog', label: 'Backlog', key: 'b' },
    { id: 'sprint', label: 'Sprint', key: 's' },
    { id: 'roadmap', label: 'Roadmap', key: 'r' },
    { id: 'issues', label: 'Issues', key: 'i' },
    { id: 'reports', label: 'Relatórios', key: 'g' },
  ];

  const store = new ProjectStore(untrack(() => vaultID));
  let panel = $state<HTMLDivElement | null>(null);
  let creating = $state<ProjectCreate | null>(untrack(() => create));
  $effect(() => {
    if (create) creating = create;
  });

  onMount(() => {
    void store.init(path).then(() => {
      if (!store.projects.length && !creating && !readOnly) creating = 'project';
    });
    panel?.focus({ preventScroll: true });
  });
  $effect(() => {
    if (store.path && store.path !== untrack(() => path)) onpath(store.path);
  });

  // Feed changes (any note of the book): re-read the project, debounced.
  let t: ReturnType<typeof setTimeout> | null = null;
  let seen = false;
  $effect(() => {
    void notes.list.map((n) => n.updated_at).join('|');
    if (!untrack(() => seen)) {
      seen = true;
      return;
    }
    if (t) clearTimeout(t);
    t = setTimeout(() => void store.changed(), 500);
  });
  onDestroy(() => {
    if (t) clearTimeout(t);
    store.destroy();
  });

  function onkey(e: KeyboardEvent): void {
    const tg = e.target as HTMLElement;
    const typing = tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable;
    if (e.key === 'Escape' && !creating) {
      if (typing) return;
      e.preventDefault();
      e.stopPropagation();
      onclose();
      return;
    }
    if (typing || creating) {
      e.stopPropagation();
      return;
    }
    if (e.key === 'q' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      e.stopPropagation();
      onclose();
      return;
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[1-6]$/.test(e.key)) {
      e.preventDefault();
      onview(VIEWS[Number(e.key) - 1].id);
    }
    e.stopPropagation();
  }

  function openPath(p: string | null | undefined, split = false): void {
    const id = p ? notes.list.find((n) => n.path === p)?.id : null;
    if (id) onopen(id, split);
    else onflash('Nota não encontrada neste livro.', 'warn');
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ps-scrim" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="ps" bind:this={panel} role="dialog" aria-modal="true" aria-label="Projeto" tabindex="-1" onkeydown={onkey} data-testid="project-sheet">
    <header class="ps-head">
      {#if store.projects.length > 1}
        <select class="ps-pick" aria-label="Projeto" value={store.path ?? ''} onchange={(e) => void store.select((e.currentTarget as HTMLSelectElement).value)}>
          {#each store.projects as p (p.path)}
            <option value={p.path}>{p.key ? p.key + ' · ' : ''}{p.title ?? p.path}</option>
          {/each}
        </select>
      {:else if store.current}
        <span class="ps-name">{store.current.key ? store.current.key + ' · ' : ''}{store.current.title ?? store.current.path}</span>
      {/if}
      <div class="ui-seg ps-tabs" role="tablist" aria-label="Visões do projeto">
        {#each VIEWS as v, i (v.id)}
          <button type="button" role="tab" aria-selected={view === v.id} class:active={view === v.id} onclick={() => onview(v.id)} title={`${v.label} (${i + 1} · Space P ${v.key})`} data-testid={`project-tab-${v.id}`}>{v.label}</button>
        {/each}
      </div>
      <span class="ps-spacer"></span>
      <button type="button" class="ui-btn ghost sm icon" onclick={onclose} aria-label="Fechar" title="Fechar (Esc)">✕</button>
    </header>
    <div class="ps-body">
      {#if store.error}<p class="ps-err" role="alert">{store.error}</p>{/if}
      {#if !store.loading && !store.projects.length}
        <div class="ps-empty" data-testid="project-empty">
          <p>Nenhum projeto neste livro.</p>
          {#if !readOnly}<button type="button" class="ui-btn sm primary" onclick={() => (creating = 'project')}>Novo projeto</button>{/if}
        </div>
      {:else if store.path}
        {#if view === 'home'}
          <ProjectHome {store} {readOnly} oncreate={(c) => (creating = c)} {onview} open={openPath} {onflash} />
        {:else if view === 'backlog'}
          <BacklogView {store} {readOnly} {plan} oncreate={(c) => (creating = c)} open={openPath} {onflash} />
        {:else if view === 'sprint'}
          <SprintView {store} {readOnly} oncreate={(c) => (creating = c)} open={openPath} {onflash} />
        {:else if view === 'roadmap'}
          <RoadmapView {store} {readOnly} open={openPath} {onflash} />
        {:else if view === 'issues'}
          <IssuesView {store} {readOnly} oncreate={(c) => (creating = c)} open={openPath} {onflash} />
        {:else}
          <ReportsView {store} open={openPath} {onflash} />
        {/if}
      {/if}
    </div>
  </div>
  {#if creating}
    <CreateDialog
      {store}
      kind={creating}
      onclose={() => {
        creating = null;
        panel?.focus({ preventScroll: true });
      }}
      oncreated={(p) => {
        creating = null;
        void store.changed();
        if (p) onflash('Criado: ' + p);
        panel?.focus({ preventScroll: true });
      }}
      {onflash}
    />
  {/if}
</div>

<style>
  .ps-scrim { position: fixed; inset: 0; z-index: 260; background: var(--scrim); display: flex; justify-content: center; align-items: stretch; padding: 5vh var(--sp-4) var(--sp-4); animation: ui-fade var(--dur-fade) var(--ease); }
  .ps {
    width: min(1200px, 100%);
    display: flex; flex-direction: column; min-height: 0;
    background: var(--glass-bg-strong);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--elev-4), var(--edge-light);
    overflow: hidden; outline: none;
    animation: settle-in var(--spring-bouncy-ms) var(--spring-bouncy) both;
  }
  .ps-head { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--hairline-soft); min-width: 0; }
  .ps-name { font-weight: 600; font-size: var(--text-sm); color: var(--ink-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 30ch; }
  .ps-pick { font: inherit; font-size: var(--text-sm); background: transparent; color: var(--ink-1); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 2px var(--sp-2); max-width: 30ch; }
  .ps-tabs { overflow-x: auto; scrollbar-width: none; }
  .ps-spacer { flex: 1; }
  .ps-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .ps-err { color: var(--color-warning); font-size: var(--text-sm); margin: var(--sp-2) var(--sp-4) 0; }
  .ps-empty { margin: auto; text-align: center; color: var(--ink-3); display: flex; flex-direction: column; align-items: center; gap: var(--sp-3); }
  @media (max-width: 720px) {
    .ps-scrim { padding: 0; }
    .ps { border-radius: 0; }
    .ps-head { flex-wrap: wrap; }
    .ps-tabs { order: 3; width: 100%; }
  }
</style>
