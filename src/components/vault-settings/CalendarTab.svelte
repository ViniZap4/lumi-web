<script lang="ts">
  // Calendário (SPEC-DATES §5, §6): the book's daily-note settings
  // (folder, file-name format, template, timezone; book admins change
  // them) and the user's calendar subscriptions (lpc_ tokens: create →
  // the URL is shown once, list, revoke). Lazy tab.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { ApiError } from '../../lib/types.ts';
  import { formatDaily, dailyPath } from '../../lib/ops/dates.ts';
  import {
    ZONES,
    createCalendar,
    feedURLs,
    getBookSettings,
    listCalendars,
    patchBookSettings,
    revokeCalendar,
    validDailyFormat,
    type BookSettings,
    type CalendarToken,
  } from '../../lib/dates/settings-api.ts';
  import { todayLocal } from '../../lib/dates/when.ts';
  import { fmtDate } from './format.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();

  const vid = untrack(() => vaults.selectedID ?? '');
  const client = vid ? books.clientForVault(vid) : null;
  const today = todayLocal();

  let settings = $state<BookSettings | null>(null);
  let folder = $state('');
  let format = $state('');
  let template = $state('');
  let timezone = $state('');
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let saved = $state(false);

  let tokens = $state<CalendarToken[]>([]);
  let tokName = $state('');
  let tokBooks = $state<Set<string>>(new Set(vid ? [vid] : []));
  let created = $state<{ https: string; webcal: string } | null>(null);
  let tokError = $state<string | null>(null);
  let copied = $state<string | null>(null);

  const msg = (e: unknown, fallback: string) =>
    e instanceof ApiError ? (e.status === 404 ? 'Este servidor ainda não tem calendários (lumi-ops 1.2).' : (e.body?.message_pt ?? e.body?.message ?? e.message)) : fallback;

  async function load(): Promise<void> {
    if (!client || !vid) return;
    loading = true;
    try {
      const v = await getBookSettings(client, vid);
      settings = v;
      folder = v.daily?.folder ?? '';
      format = v.daily?.format || 'YYYY-MM-DD';
      template = v.daily?.template ?? '';
      timezone = v.timezone || 'America/Sao_Paulo';
      error = null;
    } catch (e) {
      error = msg(e, 'Não foi possível ler os ajustes do livro.');
    }
    try {
      tokens = (await listCalendars(client)).filter((t) => !t.revoked_at);
    } catch (e) {
      tokError = msg(e, 'Não foi possível listar os calendários.');
    } finally {
      loading = false;
    }
  }
  void load();

  const formatOK = $derived(validDailyFormat(format));
  const example = $derived(formatOK ? dailyPath(today, { folder, format }) : '');
  const dirty = $derived(
    !!settings &&
      (folder !== (settings.daily?.folder ?? '') || format !== (settings.daily?.format || 'YYYY-MM-DD') || template !== (settings.daily?.template ?? '') || timezone !== settings.timezone),
  );

  async function save(): Promise<void> {
    if (!client || !formatOK || !s.canManageVault) return;
    saving = true;
    saved = false;
    try {
      const daily = { folder: folder.trim().replace(/^\/+|\/+$/g, ''), format: format.trim(), ...(template.trim() ? { template: template.trim() } : {}) };
      settings = await patchBookSettings(client, vid, { timezone: timezone.trim(), daily });
      error = null;
      saved = true;
    } catch (e) {
      error = msg(e, 'Não foi possível salvar.');
    } finally {
      saving = false;
    }
  }

  async function create(): Promise<void> {
    if (!client || !tokBooks.size) return;
    tokError = null;
    try {
      const r = await createCalendar(client, tokName.trim() || (vaults.selected?.name ?? 'lumi'), [...tokBooks]);
      created = feedURLs(client.serverUrl, r.path);
      tokens = [r.calendar, ...tokens];
      tokName = '';
    } catch (e) {
      tokError = msg(e, 'Não foi possível criar o calendário.');
    }
  }

  async function revoke(t: CalendarToken): Promise<void> {
    if (!client) return;
    try {
      await revokeCalendar(client, t.id);
      tokens = tokens.filter((x) => x.id !== t.id);
    } catch (e) {
      tokError = msg(e, 'Não foi possível revogar.');
    }
  }

  async function copy(text: string, which: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      copied = which;
      setTimeout(() => copied === which && (copied = null), 1800);
    } catch {
      tokError = 'Não foi possível copiar: selecione o texto e copie.';
    }
  }

  function toggleBook(id: string): void {
    const n = new Set(tokBooks);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    tokBooks = n;
  }
  const bookName = (id: string) => vaults.list.find((v) => v.id === id)?.name ?? id.slice(0, 8);
</script>

<div class="body" role="tabpanel" id="vs-panel-calendar" aria-labelledby="vs-tab-calendar" data-testid="calendar-settings">
  <h3>Nota do dia</h3>
  <p class="hint">Onde <kbd>Space d h</kbd> (Hoje) e o calendário criam a nota de cada dia. Vale para todos os membros deste livro.</p>
  {#if loading}
    <div class="placeholder">Carregando…</div>
  {:else if settings}
    <fieldset class="grid" disabled={!s.canManageVault || saving}>
      <label><span>Pasta</span><input class="ui-input" bind:value={folder} placeholder="Diário" /></label>
      <label><span>Formato do nome</span><input class="ui-input" bind:value={format} placeholder="YYYY-MM-DD" aria-invalid={!formatOK} /></label>
      <label><span>Modelo</span><input class="ui-input" bind:value={template} placeholder="Modelos/Diário.md (opcional)" /></label>
      <label><span>Fuso horário</span>
        <input class="ui-input" bind:value={timezone} list="lumi-zones" placeholder="America/Sao_Paulo" />
        <datalist id="lumi-zones">{#each ZONES as z (z)}<option value={z}></option>{/each}</datalist>
      </label>
    </fieldset>
    <p class="hint">
      {#if formatOK}Hoje: <code>{example}</code> · <code>YYYY</code> ano, <code>MM</code>/<code>M</code> mês, <code>DD</code>/<code>D</code> dia, <code>[texto]</code> literal, <code>/</code> cria subpastas. No modelo, <code>{'{{date}}'}</code>, <code>{'{{date:DD/MM/YYYY}}'}</code> e <code>{'{{title}}'}</code> são trocados ({formatDaily(today, 'DD/MM/YYYY')}).
      {:else}<span class="warn">O formato precisa ter ano, mês e dia.</span>{/if}
    </p>
    {#if s.canManageVault}
      <div class="row-actions">
        <button class="ui-btn primary sm" type="button" onclick={save} disabled={!dirty || !formatOK || saving} data-testid="daily-save">{saving ? 'Salvando…' : 'Salvar'}</button>
        {#if saved && !dirty}<span class="ok">Salvo.</span>{/if}
      </div>
    {:else}
      <p class="hint">Só administradores do livro mudam estes ajustes.</p>
    {/if}
  {/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}

  <h3>Assinar no calendário</h3>
  <p class="hint">
    Um endereço privado que o Apple Calendar, o Google Agenda ou o Outlook assinam. Ele compartilha <strong>só os títulos e as datas</strong>
    dos itens com data dos livros escolhidos (nada do texto das notas, tags ou pessoas). Quem tiver o endereço vê esses títulos: revogue quando não usar mais.
  </p>
  {#if created}
    <div class="created" data-testid="calendar-created">
      <p><strong>Copie agora:</strong> o endereço não será mostrado de novo.</p>
      <div class="url"><code>{created.https}</code><button class="ui-btn sm" type="button" onclick={() => copy(created!.https, 'https')}>{copied === 'https' ? 'Copiado' : 'Copiar'}</button></div>
      <div class="url"><code>{created.webcal}</code><button class="ui-btn sm" type="button" onclick={() => copy(created!.webcal, 'webcal')}>{copied === 'webcal' ? 'Copiado' : 'Copiar webcal://'}</button></div>
      <button class="ui-btn ghost sm" type="button" onclick={() => (created = null)}>Pronto</button>
    </div>
  {/if}
  <div class="new">
    <input class="ui-input" bind:value={tokName} placeholder="Nome (ex.: Trabalho)" aria-label="Nome do calendário" />
    <div class="books" role="group" aria-label="Livros">
      {#each vaults.list as v (v.id)}
        <label class="chk"><input type="checkbox" checked={tokBooks.has(v.id)} onchange={() => toggleBook(v.id)} /> {v.name}</label>
      {/each}
    </div>
    <button class="ui-btn sm" type="button" onclick={create} disabled={!tokBooks.size} data-testid="calendar-create">Criar endereço</button>
  </div>
  {#if tokens.length}
    <ul class="tokens">
      {#each tokens as t (t.id)}
        <li class="row">
          <span class="name">{t.name || 'Calendário'} <code>{t.prefix}…</code></span>
          <span class="meta">{t.books.map(bookName).join(', ')} · criado {fmtDate(t.created_at)}{#if t.last_used_at} · usado {fmtDate(t.last_used_at)}{/if}</span>
          <button class="ui-btn danger sm" type="button" onclick={() => revoke(t)}>Revogar</button>
        </li>
      {/each}
    </ul>
  {:else if !loading}
    <p class="hint">Nenhum calendário assinado.</p>
  {/if}
  {#if tokError}<div class="error" role="alert">{tokError}</div>{/if}
</div>

<style>
  h3 { margin: var(--sp-3) 0 var(--sp-1); font-size: var(--text-md); }
  h3:first-child { margin-top: 0; }
  .hint { color: var(--ink-3); font-size: var(--text-sm); margin: 0 0 var(--sp-2); line-height: 1.45; }
  .warn { color: var(--color-warning); }
  .grid { border: 0; padding: 0; margin: 0 0 var(--sp-2); display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--sp-2); }
  .grid label { display: flex; flex-direction: column; gap: 4px; font-size: var(--text-xs); color: var(--ink-3); }
  .row-actions { display: flex; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
  .ok { color: var(--color-success); font-size: var(--text-sm); }
  .created { border: 1px solid var(--accent-line); background: var(--accent-wash); border-radius: var(--radius); padding: var(--sp-2) var(--sp-3); display: flex; flex-direction: column; gap: 6px; margin-bottom: var(--sp-2); }
  .created p { margin: 0; font-size: var(--text-sm); }
  .url { display: flex; gap: 6px; align-items: center; }
  .url code { flex: 1; min-width: 0; overflow-wrap: anywhere; font-size: var(--text-xs); background: var(--surface-0); padding: 4px 6px; border-radius: var(--radius-xs); user-select: all; }
  .new { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
  .new .ui-input { max-width: 220px; }
  .books { display: flex; flex-wrap: wrap; gap: 4px 10px; flex: 1; }
  .chk { display: inline-flex; gap: 4px; align-items: center; font-size: var(--text-sm); }
  .tokens { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .tokens .row { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center; padding: 6px 8px; border-radius: var(--radius-sm); }
  .tokens .row:hover { background: var(--tint-hover); }
  .tokens .meta { grid-column: 1; font-size: var(--text-xs); color: var(--ink-3); }
  .tokens .ui-btn { grid-column: 2; grid-row: 1 / span 2; }
  code { font-family: var(--font-mono); font-size: 0.9em; }
</style>
