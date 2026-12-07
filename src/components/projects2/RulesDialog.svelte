<script lang="ts">
  // The project rules editor (SPEC-PROJECTS-V2 §3.6): how issues of this
  // project are born. Folder pattern, template and default values; one
  // `project.set {field: rules}` (one changeset, "Desfazer"). The executor
  // validates and re-validates at use; what it drops comes back as
  // `rule_warnings` and is shown here.
  import { onMount, tick } from 'svelte';
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import { loadNote } from '../../lib/note-content.ts';
  import { buildRules, folderPatternOk, rulesOf, setProjectRules } from '../../lib/projects2/p21ops.ts';
  import { knownLabels, parseTagList, tagsText } from '../../lib/projects2/labels.ts';
  import type { Row } from '../../lib/projects2/types.ts';
  import LabelSuggest from './LabelSuggest.svelte';
  import t from '../../lib/i18n/catalog/p21.ts';

  interface Props {
    vaultID: string;
    /** The project note's id and path (`Projetos/Web.md`). */
    noteID: string;
    path: string;
    reg: IssueRegistry;
    rows: readonly Row[];
    onclose: () => void;
    onsaved: (warnings: string[]) => void;
  }
  const { vaultID, noteID, path, reg, rows, onclose, onsaved }: Props = $props();

  let loading = $state(true);
  let busy = $state(false);
  let error = $state('');
  let warnings = $state<string[]>([]);
  let folder = $state('');
  let template = $state('');
  let type = $state('');
  let status = $state('');
  let priority = $state('');
  let labelsText = $state('');
  let parent = $state('');
  let had = $state(false);
  let root = $state<HTMLElement | null>(null);
  let labelsEl = $state<HTMLInputElement | null>(null);
  const known = $derived(knownLabels(reg, rows));

  onMount(() => {
    void (async () => {
      try {
        const fm = ((await loadNote(vaultID, noteID)).content.frontmatter as Record<string, unknown> | null) ?? {};
        const r = rulesOf(fm);
        had = !!(r.folder || r.template || r.defaults);
        folder = r.folder ?? '';
        template = r.template ?? '';
        const d = r.defaults ?? {};
        type = typeof d.type === 'string' ? d.type : '';
        status = typeof d.status === 'string' ? d.status : '';
        priority = typeof d.priority === 'string' ? d.priority : '';
        labelsText = tagsText(Array.isArray(d.labels) ? d.labels.map(String) : []);
        parent = typeof d.parent === 'string' ? d.parent : '';
      } catch {
        /* offline: an empty form; saving still validates server-side */
      }
      loading = false;
      await tick();
      root?.querySelector<HTMLInputElement>('input')?.focus();
    })();
  });

  async function save(clear = false): Promise<void> {
    if (busy) return;
    if (!clear && !folderPatternOk(folder)) return void (error = t.rules.badFolder);
    busy = true;
    error = '';
    try {
      const rules = clear ? null : buildRules({ folder, template, type, status, priority, labels: parseTagList(labelsText, reg), parent });
      warnings = await setProjectRules(vaultID, path, rules);
      onsaved(warnings);
      if (!warnings.length) onclose();
    } catch (e) {
      error = (e as Error).message || t.rules.failed;
    } finally {
      busy = false;
    }
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
    } else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
      e.preventDefault();
      void save();
    }
  }
</script>

<div class="rd-scrim" role="presentation" onmousedown={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="rd" role="dialog" aria-modal="true" aria-label={t.rules.title} tabindex="-1" bind:this={root} onkeydown={onkey} data-testid="rules-dialog">
    <h3>{t.rules.title}</h3>
    {#if loading}
      <p class="rd-muted" aria-busy="true">…</p>
    {:else}
      {#if !had}<p class="rd-muted">{t.rules.none}</p>{/if}
      <label class="rd-f"><span>{t.rules.folder}</span><input bind:value={folder} placeholder={t.rules.folderPh} spellcheck="false" autocomplete="off" aria-label={t.rules.folder} /></label>
      <p class="rd-help">{t.rules.folderHelp}</p>
      <label class="rd-f"><span>{t.rules.template}</span><input bind:value={template} placeholder={t.rules.templatePh} spellcheck="false" autocomplete="off" aria-label={t.rules.template} /></label>
      <h4>{t.rules.defaults}</h4>
      <div class="rd-grid">
        <label class="rd-f"><span>{t.rules.type}</span>
          <select bind:value={type} aria-label={t.rules.type}><option value=""></option>{#each reg.types as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</select></label>
        <label class="rd-f"><span>{t.rules.status}</span>
          <select bind:value={status} aria-label={t.rules.status}><option value=""></option>{#each reg.statuses as x (x.id)}<option value={x.id}>{x.name}</option>{/each}</select></label>
        <label class="rd-f"><span>{t.rules.priority}</span>
          <select bind:value={priority} aria-label={t.rules.priority}><option value=""></option>{#each ['p0', 'p1', 'p2', 'p3'] as x (x)}<option value={x}>{x}</option>{/each}</select></label>
      </div>
      <label class="rd-f rd-rel"><span>{t.rules.labels}</span><input bind:this={labelsEl} bind:value={labelsText} placeholder={t.rules.labelsPh} spellcheck="false" autocomplete="off" aria-label={t.rules.labels} />
        <LabelSuggest input={labelsEl} {known} {reg} onapply={(x) => (labelsText = x)} /></label>
      <label class="rd-f"><span>{t.rules.parent}</span><input bind:value={parent} placeholder={t.rules.parentPh} spellcheck="false" autocomplete="off" aria-label={t.rules.parent} /></label>
      {#if warnings.length}
        <div class="rd-warn" role="status" data-testid="rule-warnings"><strong>{t.rules.warnings}</strong><ul>{#each warnings as w (w)}<li>{w}</li>{/each}</ul></div>
      {/if}
      {#if error}<p class="rd-err" role="alert">{error}</p>{/if}
    {/if}
    <div class="rd-actions">
      {#if had}<button type="button" class="ui-btn ghost sm" disabled={busy} onclick={() => void save(true)}>{t.rules.clear}</button>{/if}
      <span class="rd-sp"></span>
      <button type="button" class="ui-btn ghost sm" onclick={onclose}>{t.rules.cancel}</button>
      <button type="button" class="ui-btn sm primary" disabled={busy || loading} onclick={() => void save()} data-testid="rules-save">{t.rules.save}</button>
    </div>
  </div>
</div>

<style>
  .rd-scrim { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; background: color-mix(in oklch, black 38%, transparent); }
  .rd { width: min(32rem, calc(100vw - 2rem)); max-height: calc(100vh - 3rem); overflow: auto; background: var(--surface-0); border: 1px solid var(--hairline); border-radius: var(--radius-lg, 12px); padding: var(--sp-4); box-shadow: var(--shadow-3, 0 18px 50px rgb(0 0 0 / 0.3)); outline: none; display: flex; flex-direction: column; gap: var(--sp-2); }
  h3 { margin: 0; font-size: var(--text-md); }
  h4 { margin: var(--sp-2) 0 0; font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); color: var(--ink-3); }
  .rd-f { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--text-sm); }
  .rd-f span { width: 9ch; flex: none; color: var(--ink-3); font-size: var(--text-xs); }
  .rd-f input, .rd-f select { flex: 1; min-width: 0; font: inherit; font-size: var(--text-sm); background: var(--surface-1); color: var(--ink-1); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 3px var(--sp-2); }
  .rd-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: var(--sp-2); }
  .rd-grid .rd-f span { width: auto; }
  .rd-rel { position: relative; }
  .rd-help, .rd-muted { margin: 0; font-size: var(--text-xs); color: var(--ink-3); }
  .rd-err { margin: 0; color: var(--color-warning); font-size: var(--text-sm); }
  .rd-warn { font-size: var(--text-sm); border-left: 2px solid var(--color-warning); padding: 2px var(--sp-2); }
  .rd-warn ul { margin: 2px 0 0; padding-left: 1.2em; }
  .rd-actions { display: flex; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); }
  .rd-sp { flex: 1; }
</style>
