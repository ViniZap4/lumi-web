<script lang="ts">
  // The template picker (SPEC-TEMPLATES §6.2), lazy:
  //   new    — "Nova nota a partir de modelo…": a name, the template list
  //            with a live preview (placeholders rendered with today's
  //            date), the final path (the folder's rule names it);
  //   insert — "Inserir modelo…": the list and preview; Enter inserts at
  //            the caret;
  //   choose — a template for a promotion; "Padrão da pasta" first.
  // ↑/↓ (Ctrl-n/Ctrl-p, j/k outside the inputs) move, Enter picks, Esc
  // closes. An empty templates folder offers "Criar modelos de exemplo".
  import { onMount, onDestroy, tick } from 'svelte';
  import { captureFocus, isTextTarget, trapTab } from '../lib/list-keys.ts';
  import { vaults } from '../lib/vaults.svelte.ts';
  import { books } from '../lib/books.svelte.ts';
  import { localNow, matchRule, renderTemplate, ruleFileName, sanitizeFileName } from '../lib/ops/template-render.ts';
  import {
    createExampleTemplates,
    listTemplates,
    opMessage,
    templateConfig,
    type TemplateConfig,
    type TemplateEntry,
  } from '../lib/templates/templates.ts';
  import type { TemplateDialogState } from '../views/vault/templates.svelte.ts';
  import { fmt } from '../lib/i18n/core.svelte.ts';
  import tt from '../lib/i18n/catalog/templates.ts';
  import tc from '../lib/i18n/catalog/common.ts';

  interface Props {
    state: TemplateDialogState;
    onpick: (t: TemplateEntry | null, name: string, folder: string) => Promise<string | null>;
    onclose: () => void;
  }
  const { state: dlg, onpick, onclose }: Props = $props();

  const restoreFocus = captureFocus();
  let panelEl = $state<HTMLElement | null>(null);
  let nameEl = $state<HTMLInputElement | null>(null);
  let filterEl = $state<HTMLInputElement | null>(null);

  // svelte-ignore state_referenced_locally
  const vid = dlg.vaultID;
  // svelte-ignore state_referenced_locally
  let folder = $state(dlg.mode === 'new' ? dlg.folder : '');
  let name = $state('');
  let filter = $state('');
  let cursor = $state(0);
  let loading = $state(true);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let list = $state<TemplateEntry[]>([]);
  let tplFolder = $state('Modelos');
  let cfg = $state<TemplateConfig | null>(null);

  const readOnly = $derived(books.isReadOnly(vid));
  const title = $derived(
    dlg.mode === 'new' ? tt.dialog.titleNew : dlg.mode === 'insert' ? tt.dialog.titleInsert : dlg.title,
  );
  /** "Sem modelo" (new) / "Padrão da pasta" (choose) is row 0. */
  const noneLabel = $derived(dlg.mode === 'new' ? tt.dialog.noneNew : dlg.mode === 'choose' ? tt.dialog.noneChoose : null);

  const shown = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    const xs = list.filter((t) => dlg.mode !== 'insert' || t.kind === 'markdown').filter((t) => dlg.mode !== 'choose' || t.kind === 'markdown');
    return q ? xs.filter((t) => t.name.toLowerCase().includes(q) || (t.preview ?? '').toLowerCase().includes(q)) : xs;
  });
  type Row = { t: TemplateEntry | null; label: string };
  const rows = $derived<Row[]>([...(noneLabel && !filter.trim() ? [{ t: null, label: noneLabel }] : []), ...shown.map((t) => ({ t, label: t.name }))]);
  const cur = $derived(rows[Math.min(cursor, rows.length - 1)] ?? null);

  async function load(): Promise<void> {
    loading = true;
    try {
      const [l, c] = await Promise.all([listTemplates(vid), templateConfig(vid)]);
      list = l.templates ?? [];
      tplFolder = l.folder || c.folder;
      cfg = c;
      error = null;
    } catch (e) {
      error = opMessage(e, tt.err.list);
    } finally {
      loading = false;
    }
  }
  void load();

  const today = localNow();
  const vars = $derived({
    title: name.trim() || tt.dialog.sampleTitle,
    date: today.slice(0, 10),
    time: today.slice(11),
    book: vaults.list.find((v) => v.id === vid)?.name ?? '',
    folder,
    source: dlg.mode === 'choose' ? tt.dialog.sampleSource : '',
    task: dlg.mode === 'choose' ? tt.dialog.sampleTask : '',
  });
  const preview = $derived.by(() => {
    const t = cur?.t;
    if (!t) return null;
    if (t.kind === 'canvas') return tt.dialog.canvasNoPreview;
    return renderTemplate(t.preview ?? '', vars).text;
  });
  /** The rule that names a new note in `folder`. */
  const rule = $derived(cfg ? cfg.rules[matchRule(cfg.rules, folder, cfg.folder)] ?? null : null);
  const finalPath = $derived.by(() => {
    if (dlg.mode !== 'new') return '';
    const typed = name.trim();
    if (!typed) return '';
    const base = rule?.name ? ruleFileName(rule.name, { ...vars, title: typed }) : sanitizeFileName(typed) || typed;
    const kind = cur?.t?.kind ?? (cur?.t ? 'markdown' : rule?.kind === 'canvas' ? 'canvas' : 'markdown');
    return (folder ? folder.replace(/\/+$/, '') + '/' : '') + base + (kind === 'canvas' ? '.canvas' : '.md');
  });

  async function pick(row: Row | null = cur): Promise<void> {
    if (busy || !row) return;
    if (dlg.mode === 'insert' && !row.t) return;
    busy = true;
    error = await onpick(row.t, name, folder);
    busy = false;
  }

  async function examples(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const n = await createExampleTemplates(vid, tplFolder, new Set(list.map((t) => t.path)));
      await load();
      error = n ? null : tt.dialog.examplesExist;
    } catch (e) {
      error = opMessage(e, tt.dialog.examplesFailed);
    } finally {
      busy = false;
    }
  }

  function move(n: number): void {
    if (!rows.length) return;
    cursor = Math.max(0, Math.min(rows.length - 1, cursor + n));
    void tick().then(() => panelEl?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }));
  }

  function onKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (trapTab(e, panelEl)) return;
    const text = isTextTarget(e.target);
    if (e.key === 'Escape' || (e.key === 'q' && !text && !e.ctrlKey && !e.metaKey)) {
      e.preventDefault();
      onclose();
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n') || (!text && e.key === 'j')) {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p') || (!text && e.key === 'k')) {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      void pick();
    } else if (e.key === '/' && !text) {
      e.preventDefault();
      filterEl?.focus();
    }
  }
  $effect(() => {
    void filter;
    cursor = 0;
  });
  onMount(() => {
    (dlg.mode === 'new' ? nameEl : filterEl)?.focus();
  });
  onDestroy(() => restoreFocus());
</script>

<div class="overlay" role="presentation" onclick={onclose}>
  <div
    class="panel"
    role="dialog"
    aria-modal="true"
    aria-labelledby="tpl-dlg-title"
    tabindex="-1"
    bind:this={panelEl}
    onclick={(e) => e.stopPropagation()}
    onkeydown={onKey}
    data-testid="template-dialog"
  >
    <h2 id="tpl-dlg-title">{title}</h2>
    {#if dlg.mode === 'new'}
      <div class="fields">
        <label class="grow"><span>{tt.dialog.name}</span><input class="ui-input" bind:this={nameEl} bind:value={name} placeholder={tt.dialog.namePlaceholder} data-testid="template-name" /></label>
        <label><span>{tt.dialog.folder}</span><input class="ui-input" bind:value={folder} placeholder={tt.dialog.folderPlaceholder} /></label>
      </div>
      {#if finalPath}
        <p class="path" data-testid="template-path">→ <code>{finalPath}</code>{#if rule}<span class="rule"> · {fmt(tt.dialog.rule, { folder: rule.folder || tt.root })}</span>{/if}</p>
      {/if}
    {/if}
    <input class="ui-input filter" data-no-draft bind:this={filterEl} bind:value={filter} placeholder={fmt(tt.dialog.filterPlaceholder, { folder: tplFolder })} aria-label={tt.dialog.filter} />
    <div class="body">
      <ul class="list" role="listbox" aria-label={tt.dialog.list}>
        {#if loading}
          <li class="empty">{tt.dialog.loading}</li>
        {:else}
          {#each rows as r, i (r.t?.path ?? '∅')}
            <li
              role="option"
              aria-selected={i === cursor}
              class:none={!r.t}
              onclick={() => { cursor = i; }}
              ondblclick={() => void pick(r)}
              onkeydown={() => {}}
              data-testid="template-row"
            >
              <span class="name">{r.label}</span>
              {#if r.t && r.t.kind !== 'markdown'}<span class="kind">{r.t.kind === 'board' ? tt.dialog.kindBoard : tt.dialog.kindCanvas}</span>{/if}
            </li>
          {/each}
          {#if !shown.length}
            <li class="empty">
              {filter.trim() ? tt.dialog.noMatch : fmt(tt.dialog.empty, { folder: tplFolder })}
              {#if !filter.trim() && !readOnly}
                <button class="ui-btn sm" type="button" onclick={examples} disabled={busy} data-testid="template-examples">{tt.dialog.examples}</button>
                <small>{tt.dialog.examplesList}</small>
              {/if}
            </li>
          {/if}
        {/if}
      </ul>
      <div class="preview" aria-live="polite" data-testid="template-preview">
        {#if preview != null}
          <pre>{preview}</pre>
        {:else if cur && !cur.t}
          <p class="hint">{dlg.mode === 'new' ? tt.dialog.noneNewHint : tt.dialog.noneChooseHint}</p>
        {:else}
          <p class="hint">{tt.dialog.pickHint}</p>
        {/if}
      </div>
    </div>
    <p class="hint small"><code>{'{{title}}'}</code> <code>{'{{date}}'}</code> <code>{'{{date:DD/MM}}'}</code> <code>{'{{time}}'}</code> <code>{'{{cursor}}'}</code> {tt.dialog.placeholdersHint}</p>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button class="ui-btn ghost sm" type="button" onclick={onclose}>{tc.action.cancel}</button>
      <button class="ui-btn primary sm" type="button" onclick={() => void pick()} disabled={busy || !cur || (dlg.mode === 'insert' && !cur?.t) || (dlg.mode === 'new' && !name.trim())} data-testid="template-ok">
        {dlg.mode === 'new' ? tc.action.create : dlg.mode === 'insert' ? tt.dialog.insert : tt.dialog.promote}
      </button>
    </div>
  </div>
</div>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-overlay-bg) 55%, rgba(0, 0, 0, 0.45));
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 300;
    padding: 16px;
  }
  .panel {
    background: var(--color-background);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: 12px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
    width: min(760px, 100%);
    max-height: min(86vh, 680px);
    display: flex;
    flex-direction: column;
    padding: 18px 20px 14px;
    font-family: var(--font-ui);
    outline: none;
    gap: 8px;
  }
  h2 { margin: 0; font-size: 16px; font-weight: 650; }
  .fields { display: flex; gap: 8px; flex-wrap: wrap; }
  .fields label { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; color: var(--ink-3, var(--color-text-dim)); min-width: 160px; }
  .fields .grow { flex: 1; }
  .path { margin: 0; font-size: 12.5px; color: var(--ink-2, var(--color-text)); overflow-wrap: anywhere; }
  .path .rule { color: var(--ink-3, var(--color-text-dim)); }
  .filter { width: 100%; }
  .body { display: grid; grid-template-columns: minmax(180px, 2fr) 3fr; gap: 10px; min-height: 220px; flex: 1; overflow: hidden; }
  .list { list-style: none; margin: 0; padding: 4px; overflow: auto; border: 1px solid var(--color-border); border-radius: 8px; }
  .list li[role='option'] { display: flex; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 13.5px; }
  .list li[aria-selected='true'] { background: var(--accent-wash, color-mix(in srgb, var(--color-primary) 14%, transparent)); color: var(--color-text); }
  .list li.none .name { font-style: italic; color: var(--ink-2, var(--color-text)); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kind { font-size: 11px; color: var(--ink-3, var(--color-text-dim)); border: 1px solid var(--color-border); border-radius: 999px; padding: 0 6px; }
  .empty { padding: 10px 8px; font-size: 13px; color: var(--ink-3, var(--color-text-dim)); display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
  .preview { border: 1px solid var(--color-border); border-radius: 8px; padding: 10px 12px; overflow: auto; background: var(--surface-1, transparent); }
  .preview pre { margin: 0; font-family: var(--font-mono); font-size: 12.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .hint { margin: 0; color: var(--ink-3, var(--color-text-dim)); font-size: 12.5px; line-height: 1.5; }
  .small { font-size: 11.5px; }
  code { font-family: var(--font-mono); font-size: 0.92em; }
  .error { color: var(--color-error); font-size: 12.5px; margin: 0; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; }
  @media (max-width: 560px) {
    .body { grid-template-columns: 1fr; grid-template-rows: minmax(120px, 1fr) minmax(120px, 1fr); }
  }
</style>
