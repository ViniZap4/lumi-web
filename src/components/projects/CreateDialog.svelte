<script lang="ts">
  // Create flows of the project sheet: Novo projeto / sprint / marco /
  // épico / issue. Validates with the planners' rules first (forms.ts),
  // then runs the op; the executor's pt-BR message shows inline.
  // Enter submits; Esc cancels.
  import { onMount } from 'svelte';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import type { ProjectCreate } from '../../views/vault/workspace.svelte.ts';
  import { createEpic, createIssue, createMilestone, createProject, createSprint, ProjectOpError } from '../../lib/projects/api.ts';
  import { argsOf, CADENCES, suggestKey, validate, type CreateForm } from '../../lib/projects/forms.ts';
  import { sprintName } from '../../lib/projects/sprint-data.ts';
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';

  interface Props {
    store: ProjectStore;
    kind: ProjectCreate;
    onclose: () => void;
    oncreated: (path: string | null) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store, kind, onclose, oncreated }: Props = $props();

  const TITLES: Record<ProjectCreate, string> = { project: 'Novo projeto', sprint: 'Novo sprint', milestone: 'Novo marco', epic: 'Novo épico', issue: 'Nova issue' };
  const f = $state<CreateForm>({ cadence: '2w' });
  let keyTouched = $state(false);
  let pathTouched = $state(false);
  let errors = $state<Record<string, string>>({});
  let serverError = $state<string | null>(null);
  let busy = $state(false);
  let box = $state<HTMLFormElement | null>(null);

  const st = $derived(store.status);
  const openSprints = $derived((st?.sprints ?? []).filter((s) => s.status !== 'closed'));
  const lanesHint = $derived(kind === 'issue' ? 'Sem sprint: o cartão vai para a primeira coluna do backlog.' : '');

  $effect(() => {
    if (kind !== 'project') return;
    const name = f.name ?? '';
    if (!keyTouched) f.key = suggestKey(name);
    if (!pathTouched) f.path = name.trim() ? `Projetos/${name.trim().replace(/[\\/:*?"<>|[\]#^]+/g, '-')}` : '';
  });

  onMount(() => box?.querySelector<HTMLElement>('input, select, textarea')?.focus());

  async function submit(e?: Event): Promise<void> {
    e?.preventDefault();
    if (busy) return;
    errors = validate(kind, f);
    serverError = null;
    if (Object.keys(errors).length) {
      box?.querySelector<HTMLElement>(`[name="${Object.keys(errors)[0]}"]`)?.focus();
      return;
    }
    if (kind !== 'project' && !store.path) {
      serverError = 'Escolha um projeto primeiro.';
      return;
    }
    busy = true;
    const link = editorSettings.value.linkFormat;
    try {
      const a = argsOf(kind, f, store.dir) as never;
      let created: string | null = null;
      switch (kind) {
        case 'project': {
          const r = await createProject(store.vaultID, a);
          await store.init(r.project);
          created = r.project;
          break;
        }
        case 'sprint':
          created = (await createSprint(store.vaultID, a)).path;
          break;
        case 'milestone':
          created = (await createMilestone(store.vaultID, a)).path;
          break;
        case 'epic':
          created = (await createEpic(store.vaultID, a, link)).path;
          break;
        case 'issue': {
          const r = await createIssue(store.vaultID, a, link);
          created = r.key ? `${r.key} · ${r.path}` : r.path;
          break;
        }
      }
      oncreated(created);
    } catch (err) {
      serverError = err instanceof ProjectOpError ? err.message : 'Não foi possível criar.';
    } finally {
      busy = false;
    }
  }

  function onkey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    }
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="cd-scrim" onclick={(e) => e.target === e.currentTarget && onclose()} onkeydown={onkey}>
  <div class="cd" role="dialog" aria-modal="true" aria-label={TITLES[kind]} data-testid={`create-${kind}`}><form class="cd-form" bind:this={box} onsubmit={submit} novalidate>
    <header class="cd-head">
      <h3>{TITLES[kind]}</h3>
      {#if kind !== 'project' && store.current}<span class="cd-ctx">{store.current.key ?? ''} {store.current.title ?? store.dir}</span>{/if}
      <button type="button" class="ui-btn ghost sm icon" onclick={onclose} aria-label="Cancelar">✕</button>
    </header>

    <div class="cd-body">
      {#snippet field(name: keyof CreateForm, label: string, opts: { type?: string; placeholder?: string; wide?: boolean; hint?: string; oninput?: () => void } = {})}
        <label class="cd-f" class:wide={opts.wide}>
          <span>{label}</span>
          <input class="ui-input" name={name} type={opts.type ?? 'text'} placeholder={opts.placeholder} bind:value={f[name]} aria-invalid={!!errors[name]} oninput={opts.oninput} />
          {#if errors[name]}<em class="cd-err">{errors[name]}</em>{:else if opts.hint}<small>{opts.hint}</small>{/if}
        </label>
      {/snippet}

      {#if kind === 'project'}
        {@render field('name', 'Nome', { placeholder: 'Lumi App', wide: true })}
        {@render field('key', 'Chave', { placeholder: 'APP', hint: 'Prefixo das issues: APP-1, APP-2…', oninput: () => (keyTouched = true) })}
        <label class="cd-f"><span>Cadência</span>
          <select name="cadence" bind:value={f.cadence}>{#each CADENCES as c (c)}<option value={c}>{c.replace('w', '')} semana{c === '1w' ? '' : 's'}</option>{/each}</select>
        </label>
        {@render field('path', 'Pasta', { wide: true, oninput: () => (pathTouched = true) })}
        {@render field('owner', 'Responsável', { placeholder: 'ana' })}
      {:else if kind === 'sprint'}
        {@render field('start', 'Início', { type: 'date', hint: 'Vazio = hoje' })}
        {@render field('end', 'Fim', { type: 'date', hint: 'Vazio = início + cadência' })}
        {@render field('goal', 'Objetivo', { wide: true, placeholder: 'O que este sprint entrega' })}
        {@render field('capacity', 'Capacidade (pontos)', { placeholder: '20' })}
        {@render field('name', 'Nome', { placeholder: 'AAAA-Snn', hint: 'Vazio = semana ISO do início' })}
      {:else if kind === 'milestone'}
        {@render field('name', 'Nome', { placeholder: 'Beta', wide: true })}
        {@render field('due', 'Prazo', { type: 'date' })}
        {@render field('goal', 'Objetivo', { placeholder: 'Testadores usando o app' })}
        <label class="cd-f wide"><span>Descrição</span><textarea class="ui-input" name="description" rows="3" bind:value={f.description}></textarea></label>
      {:else if kind === 'epic'}
        {@render field('name', 'Nome', { placeholder: 'Autenticação', wide: true })}
        <label class="cd-f"><span>Marco</span>
          <select name="milestone" bind:value={f.milestone}><option value="">—</option>{#each st?.milestones ?? [] as m (m.path)}<option value={m.title}>{m.title}</option>{/each}</select>
        </label>
        {@render field('owner', 'Responsável', { placeholder: 'ana' })}
        {@render field('start', 'Início', { type: 'date' })}
        {@render field('target', 'Alvo', { type: 'date' })}
        <label class="cd-f"><span>Cor</span>
          <select name="color" bind:value={f.color}><option value="">—</option>{#each ['1', '2', '3', '4', '5', '6'] as c (c)}<option value={c}>Cor {c}</option>{/each}</select>
          {#if errors.color}<em class="cd-err">{errors.color}</em>{/if}
        </label>
      {:else}
        {@render field('title', 'Título', { placeholder: 'Exportar PDF', wide: true })}
        {@render field('est', 'Estimativa', { placeholder: '3' })}
        {@render field('assignee', 'Responsável', { placeholder: 'ana' })}
        {@render field('due', 'Prazo', { type: 'date' })}
        <label class="cd-f"><span>Prioridade</span>
          <select name="priority" bind:value={f.priority}><option value="">—</option>{#each ['p1', 'p2', 'p3', 'p4'] as p (p)}<option value={p}>{p}</option>{/each}</select>
        </label>
        <label class="cd-f"><span>Épico</span>
          <select name="epic" bind:value={f.epic}><option value="">—</option>{#each st?.epics ?? [] as ep (ep.path)}<option value={ep.title}>{ep.title}</option>{/each}</select>
        </label>
        <label class="cd-f"><span>Marco</span>
          <select name="milestone" bind:value={f.milestone}><option value="">—</option>{#each st?.milestones ?? [] as m (m.path)}<option value={m.title}>{m.title}</option>{/each}</select>
        </label>
        <label class="cd-f"><span>Sprint</span>
          <select name="sprint" bind:value={f.sprint}><option value="">Backlog</option>{#each openSprints as s (s.path)}<option value={s.path}>{s.name ?? sprintName(s.path)}</option>{/each}</select>
          <small>{f.sprint ? 'Primeira coluna do sprint.' : lanesHint}</small>
        </label>
        {@render field('labels', 'Rótulos', { placeholder: 'ui, sync', wide: true, hint: 'Separados por vírgula' })}
      {/if}
    </div>

    {#if serverError}<p class="cd-server" role="alert">{serverError}</p>{/if}
    <footer class="cd-foot">
      <button type="button" class="ui-btn ghost sm" onclick={onclose}>Cancelar</button>
      <button type="submit" class="ui-btn sm primary" disabled={busy} data-testid="create-submit">{busy ? 'Criando…' : 'Criar'}</button>
    </footer>
  </form></div>
</div>

<style>
  .cd-scrim { position: fixed; inset: 0; z-index: 270; background: var(--scrim); display: flex; justify-content: center; align-items: flex-start; padding: 10vh var(--sp-4) var(--sp-4); animation: ui-fade var(--dur-fade) var(--ease); }
  .cd { width: min(560px, 100%); max-height: 80vh; display: flex; flex-direction: column; background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-4), var(--edge-light); overflow: hidden; animation: settle-in var(--spring-bouncy-ms) var(--spring-bouncy) both; }
  .cd-form { display: flex; flex-direction: column; min-height: 0; flex: 1; }
  .cd-head { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--hairline-soft); }
  .cd-head h3 { margin: 0; font-size: var(--text-base, 1rem); color: var(--ink-1); }
  .cd-ctx { flex: 1; font-size: var(--text-xs); color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cd-body { padding: var(--sp-3); overflow: auto; display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-3); }
  .cd-f { display: flex; flex-direction: column; gap: 4px; min-width: 0; font-size: var(--text-xs); color: var(--ink-3); }
  .cd-f.wide { grid-column: 1 / -1; }
  .cd-f select { font: inherit; font-size: var(--text-sm); color: var(--ink-1); background: var(--surface-0); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 5px 6px; }
  .cd-f small { color: var(--ink-4, var(--ink-3)); }
  .cd-err { color: var(--color-error); font-style: normal; }
  .cd-server { margin: 0 var(--sp-3); color: var(--color-error); font-size: var(--text-sm); }
  .cd-foot { display: flex; justify-content: flex-end; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); border-top: 1px solid var(--hairline-soft); }
  @media (max-width: 720px) {
    .cd-scrim { padding: 0; align-items: stretch; }
    .cd { max-height: none; border-radius: 0; }
    .cd-body { grid-template-columns: 1fr; }
  }
</style>
