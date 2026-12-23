<script lang="ts">
  // Pastas (SPEC-TEMPLATES §3): the book's templates folder and its
  // folder rules — a rule names, fills and shapes every note created in
  // its folder (explorer `a`, palette, a link to a missing note, task and
  // card promotion, agents). Longest folder wins; one folder may be the
  // default target of "Transformar em nota". Book admins edit them; the
  // server validates (422 shown inline on the rule it names). Lazy tab.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { ApiError } from '../../lib/types.ts';
  import { dirOf } from '../../lib/notetree.ts';
  import { getBookSettings, patchBookSettings, type FolderRuleSetting } from '../../lib/dates/settings-api.ts';
  import { DEFAULT_TEMPLATES_FOLDER, localNow, normalizeTemplateSettings, ruleFileName, TemplateSettingsError, type FolderRule } from '../../lib/ops/template-render.ts';
  import { createExampleTemplates, listTemplates, opMessage, setTemplateConfig, type TemplateEntry } from '../../lib/templates/templates.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';
  import { lazyComponent } from '../../views/vault/lazy.svelte.ts';
  // "Estilo das pastas" (SPEC-CORES-TIPOS §7): its own chunk.
  const FolderStylesSection = lazyComponent(() => import('./FolderStylesSection.svelte'));
  import { kinds, type KindSettingsWire } from '../../lib/kind-index.svelte.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();

  const vid = untrack(() => vaults.selectedID ?? '');
  const client = vid ? books.clientForVault(vid) : null;

  interface RuleRow {
    key: number;
    folder: string;
    template: string;
    name: string;
    kind: '' | 'note' | 'board' | 'canvas';
    promote: boolean;
  }
  let seq = 0;
  const toRow = (r: FolderRuleSetting | FolderRule): RuleRow => ({
    key: ++seq,
    folder: r.folder ?? '',
    template: r.template ?? '',
    name: r.name ?? '',
    kind: (r.kind ?? '') as RuleRow['kind'],
    promote: !!r.promote_target,
  });

  let supported = $state(true);
  let loading = $state(true);
  /** Only a successful read may be edited: saving over an unread book would erase its rules. */
  let loaded = $state(false);
  let saving = $state(false);
  let saved = $state(false);
  let error = $state<string | null>(null);
  /** The rule a server / local refusal names (-1 = the folder / list). */
  let errorRule = $state<number | null>(null);
  let folder = $state(DEFAULT_TEMPLATES_FOLDER);
  let rows = $state<RuleRow[]>([]);
  let original = $state('');
  let templates = $state<TemplateEntry[]>([]);
  let tplError = $state<string | null>(null);

  const canEdit = $derived(loaded && s.canManageVault && !books.isReadOnly(vid));
  const folders = $derived([...new Set(notes.list.map((n) => dirOf(n.path || n.id + '.md')).filter(Boolean).flatMap((d) => d.split('/').map((_, i, a) => a.slice(0, i + 1).join('/'))))].sort((a, b) => a.localeCompare(b, 'pt-BR')));

  const wire = (): { folder: string; rules: FolderRule[] } => ({
    folder: folder.trim(),
    rules: rows.map((r) => ({
      folder: r.folder,
      ...(r.template.trim() ? { template: r.template.trim() } : {}),
      ...(r.name.trim() ? { name: r.name.trim() } : {}),
      ...(r.kind ? { kind: r.kind } : {}),
      ...(r.promote ? { promote_target: true } : {}),
    })),
  });
  const snapshot = () => JSON.stringify(wire());
  const dirty = $derived(loaded && !loading && snapshot() !== original);
  $effect(() => s.hold?.(() => (dirty ? 'edits' : null)));

  /** Local check with the shared normaliser (the server runs the same). */
  const local = $derived.by((): { rule: number; message: string } | null => {
    try {
      const w = wire();
      normalizeTemplateSettings(w.folder, w.rules);
      return null;
    } catch (e) {
      return e instanceof TemplateSettingsError ? { rule: e.rule, message: reason(e.message) } : { rule: -1, message: String(e) };
    }
  });

  /** The normaliser's / server's English reasons, in the UI language. */
  function reason(msg: string): string {
    const m = /^rule (\d+): (.*)$/.exec(msg);
    const what = m ? m[2] : msg;
    const out = (tb.folders.reasons as Record<string, string>)[what] ?? what;
    return m ? fmt(tb.folders.rule, { n: m[1], reason: out }) : out;
  }

  async function load(): Promise<void> {
    if (!client || !vid) return;
    loading = true;
    try {
      const v = await getBookSettings(client, vid);
      // The same answer carries the folder styles (SPEC-CORES-TIPOS §7).
      kinds.configure(vid, v as KindSettingsWire);
      supported = v.templates !== undefined || v.rules !== undefined;
      folder = v.templates?.folder || DEFAULT_TEMPLATES_FOLDER;
      rows = (v.rules ?? []).map(toRow);
      original = snapshot();
      error = null;
      loaded = true;
    } catch (e) {
      error = e instanceof ApiError ? (e.body?.message_pt ?? e.message) : tb.common.readError;
    } finally {
      loading = false;
    }
    void loadTemplates();
  }
  async function loadTemplates(): Promise<void> {
    try {
      templates = (await listTemplates(vid)).templates ?? [];
      tplError = null;
    } catch (e) {
      tplError = opMessage(e, tb.folders.listError);
    }
  }
  void load();

  async function save(): Promise<void> {
    if (!client || !canEdit || local) return;
    saving = true;
    saved = false;
    error = null;
    errorRule = null;
    try {
      const w = wire();
      const v = await patchBookSettings(client, vid, { templates: { folder: w.folder }, rules: w.rules as FolderRuleSetting[] });
      folder = v.templates?.folder || w.folder || DEFAULT_TEMPLATES_FOLDER;
      rows = (v.rules ?? w.rules).map(toRow);
      original = snapshot();
      setTemplateConfig(vid, { folder, rules: wire().rules });
      saved = true;
      void loadTemplates();
    } catch (e) {
      const raw = e instanceof ApiError ? (e.body?.message ?? e.body?.message_pt ?? e.message) : tb.common.saveError;
      const m = /rule (\d+):/.exec(raw);
      errorRule = m ? Number(m[1]) - 1 : -1;
      error = e instanceof ApiError && e.status === 422 ? reason(raw.replace(/^.*?(rule \d+: .*)$/, '$1')) : (e instanceof ApiError ? (e.body?.message_pt ?? raw) : raw);
    } finally {
      saving = false;
    }
  }

  function add(): void {
    rows = [...rows, { key: ++seq, folder: '', template: '', name: '', kind: '', promote: false }];
  }
  function remove(i: number): void {
    rows = rows.filter((_, j) => j !== i);
  }
  function setPromote(i: number): void {
    rows = rows.map((r, j) => ({ ...r, promote: j === i ? !r.promote : false }));
  }

  async function examples(): Promise<void> {
    saving = true;
    try {
      await createExampleTemplates(vid, folder.trim() || DEFAULT_TEMPLATES_FOLDER, new Set(templates.map((t) => t.path)));
      await notes.refresh();
      await loadTemplates();
    } catch (e) {
      tplError = opMessage(e, tb.folders.examplesError);
    } finally {
      saving = false;
    }
  }

  const now = localNow();
  const exampleName = (pattern: string) =>
    ruleFileName(pattern, { title: tb.folders.sampleTitle, date: now.slice(0, 10), time: now.slice(11), book: vaults.selected?.name ?? '' }) + '.md';
  const ruleErr = (i: number) => (local && local.rule === i ? local.message : errorRule === i ? error : null);
</script>

<div class="body" role="tabpanel" id="vs-panel-folders" data-no-draft aria-labelledby="vs-tab-folders" data-testid="folders-settings">
  <h3>{tb.folders.templates}</h3>
  <p class="hint">{@html tb.folders.templatesHint}</p>
  {#if loading}
    <div class="placeholder">{tb.common.loading}</div>
  {:else if !loaded}
    <div class="error" role="alert" data-testid="folders-read-error">{error ?? tb.common.readError}</div>
  {:else}
    {#if !supported}<p class="warn">{tb.folders.unsupported}</p>{/if}
    <fieldset class="tplrow" disabled={!canEdit || saving}>
      <label><span>{tb.folders.templatesFolder}</span>
        <input class="ui-input" bind:value={folder} list="lumi-folders" placeholder={tb.folders.templatesFolderPlaceholder} aria-invalid={local?.rule === -1} data-testid="templates-folder" />
      </label>
      <span class="count">{plural(tb.folders.count, templates.length)}</span>
      {#if !templates.length && canEdit}
        <button class="ui-btn sm" type="button" onclick={examples} data-testid="folders-examples">{tb.folders.examples}</button>
      {/if}
    </fieldset>
    {#if tplError}<p class="hint warn" title={tplError} data-testid="templates-failed">{tb.folders.listError} <button type="button" class="ui-link" onclick={() => void loadTemplates()}>{tb.modal.retry}</button></p>{/if}
    {#if local?.rule === -1 || errorRule === -1}<p class="error" role="alert">{local?.rule === -1 ? local.message : error}</p>{/if}

    <h3>{tb.folders.rules}</h3>
    <p class="hint">{tb.folders.rulesHint}</p>
    <datalist id="lumi-folders">{#each folders as f (f)}<option value={f}></option>{/each}</datalist>
    {#if rows.length}
      <ul class="rules">
        {#each rows as r, i (r.key)}
          {@const err = ruleErr(i)}
          <li class="rule" class:bad={!!err} data-testid="folder-rule">
            <fieldset disabled={!canEdit || saving}>
              <label class="a-folder"><span>{tb.folders.folder}</span><input class="ui-input" bind:value={r.folder} list="lumi-folders" placeholder={tb.folders.wholeBook} aria-label={fmt(tb.folders.ruleFolder, { n: i + 1 })} /></label>
              <label class="a-tpl"><span>{tb.folders.template}</span>
                <select class="ui-input" bind:value={r.template} aria-label={fmt(tb.folders.ruleTemplate, { n: i + 1 })}>
                  <option value="">{tb.folders.noTemplate}</option>
                  {#each templates as t (t.path)}<option value={t.path}>{t.name}{t.kind !== 'markdown' ? ` (${t.kind === 'board' ? tb.folders.kindBoard : tb.folders.kindCanvas})` : ''}</option>{/each}
                  {#if r.template && !templates.some((t) => t.path === r.template)}<option value={r.template}>{r.template}</option>{/if}
                </select>
              </label>
              <label class="a-name"><span>{tb.folders.fileName}</span>
                <input class="ui-input mono" bind:value={r.name} placeholder={'{{title}}'} aria-label={fmt(tb.folders.ruleName, { n: i + 1 })} />
                {#if r.name.trim()}<small class="example">{tb.folders.example} <code>{exampleName(r.name)}</code></small>{/if}
              </label>
              <label class="a-kind"><span>{tb.folders.kind}</span>
                <select class="ui-input" bind:value={r.kind} aria-label={fmt(tb.folders.ruleKind, { n: i + 1 })}>
                  <option value="">{tb.folders.fromTemplate}</option>
                  <option value="note">{tb.folders.note}</option>
                  <option value="board">{tb.folders.kindBoard}</option>
                  <option value="canvas">{tb.folders.kindCanvas}</option>
                </select>
              </label>
              <label class="chk a-promote" title={tb.folders.promoteTitle}><input type="checkbox" checked={r.promote} onchange={() => setPromote(i)} /> {tb.folders.promote}</label>
              <button class="ui-btn ghost sm icon a-del" type="button" onclick={() => remove(i)} aria-label={fmt(tb.folders.removeRule, { n: i + 1 })} title={tb.folders.remove}>×</button>
            </fieldset>
            {#if err}<p class="error" role="alert">{err}</p>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="hint">{tb.folders.none}</p>
    {/if}
    {#if canEdit}
      <div class="row-actions">
        <button class="ui-btn sm" type="button" onclick={add} disabled={rows.length >= 50 || saving} data-testid="folders-add">{tb.folders.addRule}</button>
        <button class="ui-btn primary sm" type="button" onclick={save} disabled={!dirty || !!local || saving} data-testid="folders-save">{saving ? tb.common.saving : tb.common.save}</button>
        {#if saved && !dirty}<span class="ok">{tb.common.saved}</span>{/if}
      </div>
    {:else}
      <p class="hint">{tb.common.adminsOnly}</p>
    {/if}
    {#if error && errorRule == null}<div class="error" role="alert">{error}</div>{/if}
    {#if FolderStylesSection.current}<FolderStylesSection.current vaultID={vid} {canEdit} />{/if}
  {/if}
</div>

<style>
  h3 { margin: var(--sp-3) 0 var(--sp-1); font-size: var(--text-md); }
  h3:first-child { margin-top: 0; }
  .hint { color: var(--ink-3); font-size: var(--text-sm); margin: 0 0 var(--sp-2); line-height: 1.45; }
  .warn { color: var(--color-warning); font-size: var(--text-sm); }
  .error { color: var(--color-error); font-size: var(--text-sm); margin: 4px 0 0; }
  .ok { color: var(--color-success); font-size: var(--text-sm); }
  .tplrow { border: 0; padding: 0; margin: 0 0 var(--sp-2); display: flex; gap: var(--sp-2); align-items: flex-end; flex-wrap: wrap; }
  .tplrow label, .rule label { display: flex; flex-direction: column; gap: 4px; font-size: var(--text-xs); color: var(--ink-3); }
  .count { font-size: var(--text-sm); color: var(--ink-3); padding-bottom: 6px; }
  .rules { list-style: none; margin: 0 0 var(--sp-2); padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .rule { border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 8px 10px; }
  .rule.bad { border-color: var(--color-error); }
  .rule fieldset {
    border: 0; padding: 0; margin: 0; display: grid; gap: 6px 8px; align-items: end;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.8fr) auto;
    grid-template-areas: 'folder tpl kind del' 'name name promote promote';
  }
  .a-folder { grid-area: folder; }
  .a-tpl { grid-area: tpl; }
  .a-kind { grid-area: kind; }
  .a-del { grid-area: del; align-self: end; }
  .a-name { grid-area: name; }
  .a-promote { grid-area: promote; align-self: start; padding-top: 22px; }
  .rule .ui-input { width: 100%; min-width: 0; }
  .rule .chk { flex-direction: row; align-items: center; gap: 4px; font-size: var(--text-xs); white-space: nowrap; }
  .example { color: var(--ink-3); font-size: var(--text-xs); overflow-wrap: anywhere; }
  .mono { font-family: var(--font-mono); }
  .row-actions { display: flex; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
  /* :global: copy rendered with {@html} holds <code> too. */
  .body :global(code) { font-family: var(--font-mono); font-size: 0.9em; }
  @media (max-width: 720px) {
    .rule fieldset { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; grid-template-areas: 'folder tpl del' 'kind kind kind' 'name name name' 'promote promote promote'; }
    .a-promote { padding-top: 0; }
  }
</style>
