<script lang="ts">
  // Calendário (SPEC-DATES §5, §6): the book's daily-note settings
  // (folder, file-name format, template, timezone; book admins change
  // them) and the user's calendar subscriptions (lpc_ tokens: create →
  // the URL is shown once, list, revoke). Lazy tab.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { ApiError } from '../../lib/types.ts';
  import { isNoAnswer } from '../../lib/api.ts';
  import { errorMessage } from '../../lib/error-message.ts';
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
  import RowQuestion from './RowQuestion.svelte';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt, locale } from '../../lib/i18n/core.svelte.ts';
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
    isNoAnswer(e) ? errorMessage(e) : e instanceof ApiError ? (e.status === 404 ? tb.calendar.noServer : ((locale() === 'pt-BR' ? e.body?.message_pt : undefined) ?? e.body?.message ?? e.message)) : fallback;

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
      error = msg(e, tb.common.readError);
    }
    try {
      tokens = (await listCalendars(client)).filter((t) => !t.revoked_at);
    } catch (e) {
      tokError = msg(e, tb.calendar.listError);
    } finally {
      loading = false;
    }
  }
  void load();

  const formatOK = $derived(validDailyFormat(format));
  const example = $derived(formatOK ? dailyPath(today, { folder, format }) : '');
  const dirty = $derived(
    !!settings &&
      (folder !== (settings.daily?.folder ?? '') || format !== (settings.daily?.format || 'YYYY-MM-DD') || template !== (settings.daily?.template ?? '') || timezone !== (settings.timezone || 'America/Sao_Paulo')),
  );

  let taken = $state(false);
  $effect(() => s.hold?.(() => (created && !taken ? 'token' : dirty ? 'edits' : null)));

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
      error = msg(e, tb.common.saveError);
    } finally {
      saving = false;
    }
  }

  let creating = $state(false);
  /** Goes up with every change: a list asked for before it is out of date. */
  let changes = 0;
  async function create(): Promise<void> {
    if (!client || !tokBooks.size || creating) return;
    tokError = null;
    creating = true;
    changes++;
    try {
      const r = await createCalendar(client, tokName.trim() || (vaults.selected?.name ?? 'lumi'), [...tokBooks]);
      taken = false;
      created = feedURLs(client.serverUrl, r.path);
      tokens = [r.calendar, ...tokens];
      tokName = '';
    } catch (e) {
      tokError = msg(e, tb.calendar.createError);
    } finally {
      creating = false;
    }
  }

  /** The address whose row asks before it is revoked. */
  let asked = $state<string | null>(null);
  let revoking = $state(false);
  async function revoke(t: CalendarToken): Promise<void> {
    if (!client || revoking) return;
    revoking = true;
    const at = ++changes;
    tokError = null;
    try {
      await revokeCalendar(client, t.id);
      tokens = tokens.filter((x) => x.id !== t.id);
    } catch (e) {
      tokError = msg(e, tb.calendar.revokeError);
      if (isNoAnswer(e)) void listCalendars(client).then((all) => { if (at === changes) tokens = all.filter((x) => !x.revoked_at); }, () => {});
    } finally {
      revoking = false;
      asked = null;
    }
  }

  async function copy(text: string, which: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      copied = which;
      taken = true;
      setTimeout(() => copied === which && (copied = null), 1800);
    } catch {
      tokError = tb.calendar.copyError;
    }
  }

  function toggleBook(id: string): void {
    const n = new Set(tokBooks);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    tokBooks = n;
  }
  /** HTML-escape a value placed into {@html} copy. */
  const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const bookName = (id: string) => vaults.list.find((v) => v.id === id)?.name ?? id.slice(0, 8);
</script>

<div class="body" role="tabpanel" id="vs-panel-calendar" aria-labelledby="vs-tab-calendar" data-testid="calendar-settings">
  <h3>{tb.calendar.daily}</h3>
  <p class="hint">{@html tb.calendar.dailyHint}</p>
  {#if loading}
    <div class="placeholder">{tb.common.loading}</div>
  {:else if settings}
    <fieldset class="grid" data-no-draft disabled={!s.canManageVault || saving}>
      <label><span>{tb.calendar.folder}</span><input class="ui-input" bind:value={folder} placeholder={tb.calendar.folderPlaceholder} /></label>
      <label><span>{tb.calendar.format}</span><input class="ui-input" bind:value={format} placeholder="YYYY-MM-DD" aria-invalid={!formatOK} /></label>
      <label><span>{tb.calendar.template}</span><input class="ui-input" bind:value={template} placeholder={tb.calendar.templatePlaceholder} /></label>
      <label><span>{tb.calendar.timezone}</span>
        <input class="ui-input" bind:value={timezone} list="lumi-zones" placeholder="America/Sao_Paulo" />
        <datalist id="lumi-zones">{#each ZONES as z (z)}<option value={z}></option>{/each}</datalist>
      </label>
    </fieldset>
    <p class="hint">
      {#if formatOK}{@html fmt(tb.calendar.formatHelp, { example: esc(example), sample: esc(formatDaily(today, 'DD/MM/YYYY')) })}
      {:else}<span class="warn">{tb.calendar.formatBad}</span>{/if}
    </p>
    {#if s.canManageVault}
      <div class="row-actions">
        <button class="ui-btn primary sm" type="button" onclick={save} disabled={!dirty || !formatOK || saving} data-testid="daily-save">{saving ? tb.common.saving : tb.common.save}</button>
        {#if saved && !dirty}<span class="ok">{tb.common.saved}</span>{/if}
      </div>
    {:else}
      <p class="hint">{tb.common.adminsOnly}</p>
    {/if}
  {/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}

  <h3>{tb.calendar.subscribe}</h3>
  <p class="hint">{@html tb.calendar.subscribeHint}</p>
  {#if created}
    <div class="created" data-testid="calendar-created">
      <p>{@html tb.calendar.copyNow}</p>
      <div class="url"><code>{created.https}</code><button class="ui-btn sm" type="button" onclick={() => copy(created!.https, 'https')}>{copied === 'https' ? tb.calendar.copied : tb.calendar.copy}</button></div>
      <div class="url"><code>{created.webcal}</code><button class="ui-btn sm" type="button" onclick={() => copy(created!.webcal, 'webcal')}>{copied === 'webcal' ? tb.calendar.copied : tb.calendar.copyWebcal}</button></div>
      <button class="ui-btn ghost sm" type="button" onclick={() => (created = null)}>{tb.calendar.done}</button>
    </div>
  {/if}
  <div class="new">
    <input class="ui-input" bind:value={tokName} placeholder={tb.calendar.namePlaceholder} aria-label={tb.calendar.nameLabel} />
    <div class="books" role="group" aria-label={tb.calendar.books}>
      {#each vaults.list as v (v.id)}
        <label class="chk"><input type="checkbox" checked={tokBooks.has(v.id)} onchange={() => toggleBook(v.id)} /> {v.name}</label>
      {/each}
    </div>
    <button class="ui-btn sm" type="button" onclick={create} disabled={!tokBooks.size} aria-disabled={creating} data-testid="calendar-create">{tb.calendar.create}</button>
  </div>
  {#if tokens.length}
    <ul class="tokens">
      {#each tokens as t (t.id)}
        <li tabindex="-1" class="row" class:asking={asked === t.id} data-testid="calendar-row">
          <span class="name">{t.name || tb.calendar.fallbackName} <code>{t.prefix}…</code></span>
          <span class="meta">{fmt(tb.calendar.meta, { books: t.books.map(bookName).join(', '), created: fmtDate(t.created_at) })}{#if t.last_used_at}{fmt(tb.calendar.used, { date: fmtDate(t.last_used_at) })}{/if}</span>
          {#if asked === t.id}
            <!-- svelte-ignore a11y_no_static_element_interactions -->
            <div class="asks" onkeydown={(e) => { if (e.key === 'Escape' && !revoking) { e.preventDefault(); e.stopPropagation(); asked = null; } }}>
              <RowQuestion text={tb.calendar.revokeAsk} yes={tb.common.revokeYes} busy={revoking} onyes={() => void revoke(t)} onno={() => (asked = null)} />
            </div>
          {:else}
            <button class="ui-btn danger sm revoke" type="button" onclick={() => { if (!revoking) asked = t.id; }}>{tb.common.revoke}</button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else if !loading}
    <p class="hint">{tb.calendar.none}</p>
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
  .chk { display: inline-flex; min-height: 24px; gap: 6px; align-items: center; font-size: var(--text-sm); }
  .tokens { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .tokens .row { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: center; padding: 6px 8px; border-radius: var(--radius-sm); }
  .tokens .row:hover { background: var(--tint-hover); }
  .tokens .meta { grid-column: 1; font-size: var(--text-xs); color: var(--ink-3); }
  .tokens .asks { grid-column: 1 / -1; }
  .tokens .revoke { grid-column: 2; grid-row: 1 / span 2; }
  /* :global: copy rendered with {@html} holds <code> too. */
  .body :global(code) { font-family: var(--font-mono); font-size: 0.9em; }
</style>
