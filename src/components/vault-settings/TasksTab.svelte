<script lang="ts">
  // Tarefas (SPEC-PROJECTS §2.1): the book's task statuses — symbol,
  // name, type, next (the click cycle), icon and colour — with a preview
  // of each marker. Book admins (vault.manage) edit; others read. Saved
  // through PATCH /settings `task_statuses` (`[]` restores the defaults).
  // Lazy tab.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { ApiError } from '../../lib/types.ts';
  import { getBookSettings, patchBookSettings } from '../../lib/dates/settings-api.ts';
  import { STATUS_TYPES, TASK_MODIFIERS, type TaskStatus } from '@lumi/lfm/status';
  import { ensureStatusStyles, iconSVG, STATUS_ICONS, STATUS_ICON_LABEL, STATUS_TONES, STATUS_TONE_LABEL } from '../../lib/task-status-icons.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { TYPE_LABEL, cloneDefaults, moveRow, newRow, registryError, removeRow, renameSymbol, symLabel } from './task-statuses-form.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();

  ensureStatusStyles();
  const vid = untrack(() => vaults.selectedID ?? '');
  const client = vid ? books.clientForVault(vid) : null;

  let rows = $state<TaskStatus[]>(cloneDefaults());
  let saved = $state<string>(JSON.stringify(cloneDefaults()));
  let custom = $state(false);
  let loading = $state(true);
  /** Only a successful read may be edited: saving over an unread book would replace its statuses. */
  let loaded = $state(false);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let ok = $state(false);

  const msg = (e: unknown, fallback: string) => (e instanceof ApiError ? (e.body?.message_pt ?? e.body?.message ?? e.message) : fallback);

  async function load(): Promise<void> {
    if (!client || !vid) {
      loading = false;
      return;
    }
    try {
      const v = await getBookSettings(client, vid);
      const list = v.task_statuses?.length ? v.task_statuses.map((x) => ({ ...x })) : cloneDefaults();
      rows = list;
      saved = JSON.stringify(list);
      custom = !!v.task_statuses_custom;
      loaded = true;
    } catch (e) {
      error = msg(e, tb.common.readError);
    } finally {
      loading = false;
    }
  }
  void load();

  const invalid = $derived(registryError(rows));
  const dirty = $derived(JSON.stringify(rows) !== saved);
  $effect(() => s.hold?.(() => (dirty ? 'edits' : null)));
  const editable = $derived(loaded && s.canManageVault && !saving);

  function set(i: number, patch: Partial<TaskStatus>): void {
    ok = false;
    if (patch.symbol !== undefined) {
      const sym = [...patch.symbol].slice(-1).join('') || ' ';
      rows = renameSymbol(rows, i, sym);
      return;
    }
    rows = rows.map((r, k) => (k === i ? { ...r, ...patch } : r));
  }

  async function save(list: TaskStatus[] | []): Promise<void> {
    if (!client || !loaded || !s.canManageVault) return;
    saving = true;
    ok = false;
    try {
      const v = await patchBookSettings(client, vid, { task_statuses: list });
      const eff = v.task_statuses?.length ? v.task_statuses.map((x) => ({ ...x })) : cloneDefaults();
      rows = eff;
      saved = JSON.stringify(eff);
      custom = v.task_statuses_custom ?? list.length > 0;
      taskStatuses.store(vid, v.task_statuses ?? null, custom);
      error = null;
      ok = true;
    } catch (e) {
      error = msg(e, tb.common.saveError);
    } finally {
      saving = false;
    }
  }

  const toneOf = (t: string | undefined) => (t && STATUS_TONES.includes(t) ? t : 'muted');
</script>

<div class="body" role="tabpanel" id="vs-panel-tasks" data-no-draft aria-labelledby="vs-tab-tasks" data-testid="tasks-settings">
  <h3>{tb.tasks.title}</h3>
  <p class="hint">{@html tb.tasks.hint}</p>
  {#if loading}
    <div class="placeholder">{tb.common.loading}</div>
  {:else if !loaded}
    <div class="error" role="alert" data-testid="tasks-read-error">{error ?? tb.common.readError}</div>
  {:else}
    <div class="table" role="table" aria-label={tb.tasks.table}>
      <div class="tr th" role="row">
        <span role="columnheader">{tb.tasks.preview}</span><span role="columnheader">{tb.tasks.symbol}</span><span role="columnheader">{tb.tasks.name}</span><span role="columnheader">{tb.tasks.type}</span>
        <span role="columnheader">{tb.tasks.next}</span><span role="columnheader">{tb.tasks.icon}</span><span role="columnheader">{tb.tasks.tone}</span><span role="columnheader"><span class="sr">{tb.tasks.actions}</span></span>
      </div>
      {#each rows as r, i (i)}
        <div class="tr" role="row" data-testid="task-status-row">
          <span class="preview" role="cell" title={`[${r.symbol}] ${r.name}`}>
            {#if r.symbol === ' ' || r.symbol === 'x'}
              <span class="box" class:on={r.symbol === 'x'} aria-hidden="true"></span>
            {:else}
              <span class="ic md-st-t-{toneOf(r.tone)}" class:dim={r.type === 'CANCELLED'}>{@html iconSVG(r.icon ?? 'circle', 15)}</span>
            {/if}
            <code>[{symLabel(r.symbol)}]</code>
          </span>
          <span role="cell"><input class="ui-input sym" value={r.symbol === ' ' ? '' : r.symbol} placeholder="␠" maxlength="2" disabled={!editable} aria-label={fmt(tb.tasks.rowSymbol, { n: i + 1 })} oninput={(e) => set(i, { symbol: (e.currentTarget as HTMLInputElement).value })} /></span>
          <span role="cell"><input class="ui-input" value={r.name} maxlength="40" disabled={!editable} aria-label={fmt(tb.tasks.rowName, { n: i + 1 })} oninput={(e) => set(i, { name: (e.currentTarget as HTMLInputElement).value })} /></span>
          <span role="cell"><select class="ui-input" value={r.type} disabled={!editable} aria-label={fmt(tb.tasks.rowType, { n: i + 1 })} onchange={(e) => set(i, { type: (e.currentTarget as HTMLSelectElement).value })}>
            {#each STATUS_TYPES as t (t)}<option value={t}>{TYPE_LABEL[t]}</option>{/each}
          </select></span>
          <span role="cell"><select class="ui-input" value={r.next} disabled={!editable} aria-label={fmt(tb.tasks.rowNext, { n: i + 1 })} onchange={(e) => set(i, { next: (e.currentTarget as HTMLSelectElement).value })}>
            {#each rows as o (o.symbol)}<option value={o.symbol}>[{symLabel(o.symbol)}] {o.name}</option>{/each}
          </select></span>
          <span role="cell"><select class="ui-input" value={r.icon ?? 'circle'} disabled={!editable} aria-label={fmt(tb.tasks.rowIcon, { n: i + 1 })} onchange={(e) => set(i, { icon: (e.currentTarget as HTMLSelectElement).value })}>
            {#each STATUS_ICONS as ic (ic)}<option value={ic}>{STATUS_ICON_LABEL[ic] ?? ic}</option>{/each}
          </select></span>
          <span role="cell"><select class="ui-input" value={toneOf(r.tone)} disabled={!editable} aria-label={fmt(tb.tasks.rowTone, { n: i + 1 })} onchange={(e) => set(i, { tone: (e.currentTarget as HTMLSelectElement).value })}>
            {#each STATUS_TONES as t (t)}<option value={t}>{STATUS_TONE_LABEL[t]}</option>{/each}
          </select></span>
          <span class="acts" role="cell">
            {#if s.canManageVault}
              <button class="ui-btn ghost sm icon" type="button" disabled={!editable || i === 0} onclick={() => (rows = moveRow(rows, i, -1))} aria-label={tb.tasks.up} title={tb.tasks.up}>↑</button>
              <button class="ui-btn ghost sm icon" type="button" disabled={!editable || i === rows.length - 1} onclick={() => (rows = moveRow(rows, i, 1))} aria-label={tb.tasks.down} title={tb.tasks.down}>↓</button>
              <button class="ui-btn ghost sm icon" type="button" disabled={!editable || r.symbol === ' ' || r.symbol === 'x'} onclick={() => (rows = removeRow(rows, i))} aria-label={tb.tasks.remove} title={r.symbol === ' ' || r.symbol === 'x' ? tb.tasks.required : tb.tasks.remove}>✕</button>
            {/if}
          </span>
        </div>
      {/each}
    </div>
    <p class="hint">
      {tb.tasks.modifiers} {#each TASK_MODIFIERS as m (m.symbol)}<code>[x{m.symbol}]</code> {m.name.toLowerCase()}{m.symbol === '*' ? '' : ' · '}{/each}{tb.tasks.modifiersTail}
    </p>
    {#if invalid}<div class="error" role="alert" data-testid="task-status-error">{invalid}</div>{/if}
    {#if s.canManageVault}
      <div class="row-actions">
        <button class="ui-btn sm" type="button" disabled={!editable || rows.length >= 64} onclick={() => (rows = [...rows, newRow(rows)])} data-testid="task-status-add">{tb.tasks.add}</button>
        <span class="spacer"></span>
        <button class="ui-btn ghost sm" type="button" disabled={!editable || (!custom && !dirty)} onclick={() => void save([])} data-testid="task-status-reset">{tb.tasks.reset}</button>
        <button class="ui-btn primary sm" type="button" disabled={!editable || !dirty || !!invalid} onclick={() => void save(rows)} data-testid="task-status-save">{saving ? tb.common.saving : tb.common.save}</button>
        {#if ok && !dirty}<span class="ok">{tb.common.saved}</span>{/if}
      </div>
    {:else}
      <p class="hint">{tb.tasks.adminsOnly}</p>
    {/if}
  {/if}
  {#if error && loaded}<div class="error" role="alert">{error}</div>{/if}
</div>

<style>
  h3 { margin: 0 0 var(--sp-1); font-size: var(--text-md); }
  .hint { color: var(--ink-3); font-size: var(--text-sm); margin: 0 0 var(--sp-2); line-height: 1.45; }
  .table { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--sp-2); overflow-x: auto; }
  .tr { display: grid; grid-template-columns: 4.5rem 3.5rem minmax(8rem, 1.2fr) minmax(8.75rem, 1fr) minmax(11rem, 1.2fr) minmax(8.5rem, 1fr) minmax(8.5rem, 1fr) 6rem; gap: 6px; align-items: center; min-width: 61.5rem; }
  /* Narrower: the columns give way first. */
  @media (max-width: 1360px) {
    .tr { grid-template-columns: 3.75rem 2.75rem minmax(6.5rem, 1.2fr) minmax(8rem, 1fr) minmax(7.5rem, 1.1fr) minmax(6.5rem, 1fr) minmax(6.5rem, 1fr) 6rem; min-width: 50.5rem; }
  }
  /* Too narrow for them all: it scrolls inside its own box, and the edge
     fades to say so. The padding keeps the last column clear of the fade. */
  @media (max-width: 1000px) {
    .table { mask-image: linear-gradient(to right, #000 calc(100% - var(--sp-5)), transparent); }
    .tr { min-width: calc(50.5rem + var(--sp-5)); padding-right: var(--sp-5); }
  }
  .th { font-size: var(--text-xs); color: var(--ink-3); padding: 0 0 2px; }
  .th span { white-space: nowrap; }
  .tr .ui-input { width: 100%; min-width: 0; padding: 3px 6px; font-size: var(--text-sm); }
  .sym { text-align: center; font-family: var(--font-mono); }
  .preview { display: inline-flex; align-items: center; gap: 6px; }
  .preview code { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--ink-3); white-space: pre; }
  .ic { display: inline-grid; place-content: center; color: var(--st-tone, var(--ink-3)); }
  .ic.dim { opacity: 0.6; }
  .box { width: 14px; height: 14px; border-radius: 4px; border: 1.5px solid color-mix(in srgb, var(--md-list-marker, var(--ink-3)) 70%, transparent); }
  .box.on { background: var(--color-primary); border-color: var(--color-primary); }
  .acts { display: inline-flex; gap: 2px; justify-content: flex-end; }
  .row-actions { display: flex; gap: var(--sp-2); align-items: center; flex-wrap: wrap; }
  .spacer { flex: 1; }
  .ok { color: var(--ok); font-size: var(--text-sm); }
  .error { color: var(--color-error); font-size: var(--text-sm); margin: 0 0 var(--sp-2); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  /* :global: copy rendered with {@html} holds <code> too. */
  .body :global(code) { font-family: var(--font-mono); font-size: 0.9em; }
</style>
