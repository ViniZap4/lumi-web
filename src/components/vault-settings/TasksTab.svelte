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
  import { STATUS_TYPES, TASK_MODIFIERS, type TaskStatus } from '../../lib/ops/status.ts';
  import { ensureStatusStyles, iconSVG, STATUS_ICONS, STATUS_ICON_LABEL, STATUS_TONES, STATUS_TONE_LABEL } from '../../lib/task-status-icons.ts';
  import { taskStatuses } from '../../lib/task-statuses.svelte.ts';
  import { TYPE_LABEL, cloneDefaults, moveRow, newRow, registryError, removeRow, renameSymbol, symLabel } from './task-statuses-form.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();

  ensureStatusStyles();
  const vid = untrack(() => vaults.selectedID ?? '');
  const client = vid ? books.clientForVault(vid) : null;

  let rows = $state<TaskStatus[]>(cloneDefaults());
  let saved = $state<string>(JSON.stringify(cloneDefaults()));
  let custom = $state(false);
  let loading = $state(true);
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
    } catch (e) {
      error = msg(e, 'Não foi possível ler os ajustes do livro.');
    } finally {
      loading = false;
    }
  }
  void load();

  const invalid = $derived(registryError(rows));
  const dirty = $derived(JSON.stringify(rows) !== saved);
  const editable = $derived(s.canManageVault && !saving);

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
    if (!client || !s.canManageVault) return;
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
      error = msg(e, 'Não foi possível salvar.');
    } finally {
      saving = false;
    }
  }

  const toneOf = (t: string | undefined) => (t && STATUS_TONES.includes(t) ? t : 'muted');
</script>

<div class="body" role="tabpanel" id="vs-panel-tasks" aria-labelledby="vs-tab-tasks" data-testid="tasks-settings">
  <h3>Marcações de tarefa</h3>
  <p class="hint">
    Cada marcação <code>[ ]</code> é um status. Clique numa marcação para avançar para o “próximo”; botão direito (ou toque longo, ou <kbd>g s</kbd> no editor) abre a lista.
    <kbd>x</kbd> conclui e reabre. Vale para todos os membros deste livro; o Obsidian lê as de um caractere.
  </p>
  {#if loading}
    <div class="placeholder">Carregando…</div>
  {:else}
    <div class="table" role="table" aria-label="Marcações">
      <div class="tr th" role="row">
        <span role="columnheader">Prévia</span><span role="columnheader">Símbolo</span><span role="columnheader">Nome</span><span role="columnheader">Tipo</span>
        <span role="columnheader">Próximo</span><span role="columnheader">Ícone</span><span role="columnheader">Cor</span><span role="columnheader"><span class="sr">Ações</span></span>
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
          <span role="cell"><input class="ui-input sym" value={r.symbol === ' ' ? '' : r.symbol} placeholder="␠" maxlength="2" disabled={!editable} aria-label={`Símbolo da linha ${i + 1}`} oninput={(e) => set(i, { symbol: (e.currentTarget as HTMLInputElement).value })} /></span>
          <span role="cell"><input class="ui-input" value={r.name} maxlength="40" disabled={!editable} aria-label={`Nome da linha ${i + 1}`} oninput={(e) => set(i, { name: (e.currentTarget as HTMLInputElement).value })} /></span>
          <span role="cell"><select class="ui-input" value={r.type} disabled={!editable} aria-label={`Tipo da linha ${i + 1}`} onchange={(e) => set(i, { type: (e.currentTarget as HTMLSelectElement).value })}>
            {#each STATUS_TYPES as t (t)}<option value={t}>{TYPE_LABEL[t]}</option>{/each}
          </select></span>
          <span role="cell"><select class="ui-input" value={r.next} disabled={!editable} aria-label={`Próximo da linha ${i + 1}`} onchange={(e) => set(i, { next: (e.currentTarget as HTMLSelectElement).value })}>
            {#each rows as o (o.symbol)}<option value={o.symbol}>[{symLabel(o.symbol)}] {o.name}</option>{/each}
          </select></span>
          <span role="cell"><select class="ui-input" value={r.icon ?? 'circle'} disabled={!editable} aria-label={`Ícone da linha ${i + 1}`} onchange={(e) => set(i, { icon: (e.currentTarget as HTMLSelectElement).value })}>
            {#each STATUS_ICONS as ic (ic)}<option value={ic}>{STATUS_ICON_LABEL[ic] ?? ic}</option>{/each}
          </select></span>
          <span role="cell"><select class="ui-input" value={toneOf(r.tone)} disabled={!editable} aria-label={`Cor da linha ${i + 1}`} onchange={(e) => set(i, { tone: (e.currentTarget as HTMLSelectElement).value })}>
            {#each STATUS_TONES as t (t)}<option value={t}>{STATUS_TONE_LABEL[t]}</option>{/each}
          </select></span>
          <span class="acts" role="cell">
            {#if s.canManageVault}
              <button class="ui-btn ghost sm icon" type="button" disabled={!editable || i === 0} onclick={() => (rows = moveRow(rows, i, -1))} aria-label="Subir" title="Subir">↑</button>
              <button class="ui-btn ghost sm icon" type="button" disabled={!editable || i === rows.length - 1} onclick={() => (rows = moveRow(rows, i, 1))} aria-label="Descer" title="Descer">↓</button>
              <button class="ui-btn ghost sm icon" type="button" disabled={!editable || r.symbol === ' ' || r.symbol === 'x'} onclick={() => (rows = removeRow(rows, i))} aria-label="Remover" title={r.symbol === ' ' || r.symbol === 'x' ? '[ ] e [x] são obrigatórias' : 'Remover'}>✕</button>
            {/if}
          </span>
        </div>
      {/each}
    </div>
    <p class="hint">
      Modificadores (só se você escolher): {#each TASK_MODIFIERS as m (m.symbol)}<code>[x{m.symbol}]</code> {m.name.toLowerCase()}{m.symbol === '*' ? '' : ' · '}{/each}. O clique troca o status e mantém o modificador.
    </p>
    {#if invalid}<div class="error" role="alert" data-testid="task-status-error">{invalid}</div>{/if}
    {#if s.canManageVault}
      <div class="row-actions">
        <button class="ui-btn sm" type="button" disabled={!editable || rows.length >= 64} onclick={() => (rows = [...rows, newRow(rows)])} data-testid="task-status-add">Adicionar marcação</button>
        <span class="spacer"></span>
        <button class="ui-btn ghost sm" type="button" disabled={!editable || (!custom && !dirty)} onclick={() => void save([])} data-testid="task-status-reset">Restaurar padrão</button>
        <button class="ui-btn primary sm" type="button" disabled={!editable || !dirty || !!invalid} onclick={() => void save(rows)} data-testid="task-status-save">{saving ? 'Salvando…' : 'Salvar'}</button>
        {#if ok && !dirty}<span class="ok">Salvo.</span>{/if}
      </div>
    {:else}
      <p class="hint">Só administradores do livro mudam as marcações.</p>
    {/if}
  {/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</div>

<style>
  h3 { margin: 0 0 var(--sp-1); font-size: var(--text-md); }
  .hint { color: var(--ink-3); font-size: var(--text-sm); margin: 0 0 var(--sp-2); line-height: 1.45; }
  .table { display: flex; flex-direction: column; gap: 2px; margin-bottom: var(--sp-2); overflow-x: auto; }
  .tr { display: grid; grid-template-columns: 4.5rem 3rem minmax(8rem, 1.4fr) minmax(7rem, 1fr) minmax(8rem, 1fr) minmax(6.5rem, 1fr) minmax(6.5rem, 1fr) 6rem; gap: 6px; align-items: center; min-width: 52rem; }
  .th { font-size: var(--text-xs); color: var(--ink-3); padding: 0 0 2px; }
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
  code { font-family: var(--font-mono); font-size: 0.9em; }
</style>
