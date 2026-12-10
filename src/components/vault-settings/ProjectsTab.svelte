<script lang="ts">
  // Projetos: "Converter referências em caminhos" (SPEC-PROJECTS-V2 §3.4,
  // decision 4 "Option A"). `links.convert {part: frontmatter, scope:
  // book}`: the dry run lists every rewrite and the skipped values first,
  // then one changeset writes them, with "Desfazer". Lazy tab.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { sync } from '../../lib/sync.svelte.ts';
  import { notes } from '../../lib/notes.svelte.ts';
  import { hasCapability } from '../../lib/capabilities.ts';
  import { offerUndo } from '../../lib/headless-undo.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import { opsErrorText, planConvertRefs, type RefConvertPlan } from '../../lib/links-convert.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();
  const T = tb.projects;
  const SHOW = 50;

  const vid = untrack(() => vaults.selectedID ?? '');
  const readOnly = $derived(!!vid && books.isReadOnly(vid));
  const offline = $derived(sync.isOffline(books.active));
  const canEdit = $derived(hasCapability(s.myCaps, 'note.edit'));

  let plan = $state<RefConvertPlan | null>(null);
  let busy = $state<'preview' | 'apply' | null>(null);
  let error = $state<string | null>(null);

  const blocked = $derived(readOnly ? T.readOnly : !canEdit ? T.noEdit : offline ? T.offline : null);

  async function preview(): Promise<void> {
    if (!vid || busy || blocked) return;
    busy = 'preview';
    error = null;
    try {
      plan = await planConvertRefs(vid);
    } catch (e) {
      plan = null;
      error = opsErrorText(e, T.failed);
    } finally {
      busy = null;
    }
  }

  async function apply(): Promise<void> {
    if (!vid || !plan || busy || blocked) return;
    busy = 'apply';
    error = null;
    try {
      const out = await plan.apply();
      const text = fmt(T.done, { values: plural(T.values, out.result.converted) });
      if (out.changesetID) offerUndo(vid, out.changesetID, text, () => void notes.refresh());
      else toasts.push(text, 'info');
      void notes.refresh();
      plan = null;
    } catch (e) {
      error = opsErrorText(e, T.failed);
    } finally {
      busy = null;
    }
  }

  const reason = (r: string) => T.reasons[r] ?? r;
</script>

<div class="body" role="tabpanel" id="vs-panel-projects" aria-labelledby="vs-tab-projects" data-testid="projects-settings">
  <h3>{T.convertTitle}</h3>
  <p class="hint">{@html T.convertHint}</p>
  {#if blocked}
    <p class="hint warn">{blocked}</p>
  {/if}
  <div class="row-actions">
    <button class="ui-btn sm" type="button" onclick={preview} disabled={!!busy || !!blocked} data-testid="refs-preview">{busy === 'preview' ? T.previewing : T.preview}</button>
    {#if plan && plan.result.converted > 0}
      <button class="ui-btn primary sm" type="button" onclick={apply} disabled={!!busy || !!blocked} data-testid="refs-apply">{busy === 'apply' ? T.applying : T.apply}</button>
    {/if}
  </div>

  {#if plan}
    {#if plan.result.converted === 0}
      <p class="hint" data-testid="refs-nothing">{T.nothing}</p>
    {:else}
      <p class="summary" data-testid="refs-summary">{fmt(T.summary, { values: plural(T.values, plan.result.converted), notes: plural(tc.count.notes, plan.result.notes_changed) })}</p>
      <ul class="changes" data-testid="refs-changes">
        {#each plan.changes.slice(0, SHOW) as c, i (i)}
          <li class="row" tabindex="-1">
            <span class="note">{c.note}</span>
            <span class="kv"><code class="key">{c.key}</code> <code class="from">{c.from}</code> <span class="arrow" aria-hidden="true">→</span> <code class="to">{c.to}</code></span>
          </li>
        {/each}
      </ul>
      {#if plan.changes.length > SHOW}<p class="hint">{fmt(T.more, { n: plan.changes.length - SHOW })}</p>{/if}
    {/if}
    {#if plan.result.skipped.length}
      <h4>{T.skippedTitle}</h4>
      <ul class="changes skipped" data-testid="refs-skipped">
        {#each plan.result.skipped.slice(0, SHOW) as k, i (i)}
          <li class="row" tabindex="-1">
            <span class="note">{k.note}</span>
            <span class="kv"><code class="key">{k.key}</code> <code class="from">{k.text}</code> <span class="why">{reason(k.reason)}</span></span>
          </li>
        {/each}
      </ul>
      {#if plan.result.skipped.length > SHOW}<p class="hint">{fmt(T.more, { n: plan.result.skipped.length - SHOW })}</p>{/if}
    {/if}
  {/if}
  {#if error}<div class="error" role="alert">{error}</div>{/if}
</div>

<style>
  h3 { margin: 0 0 var(--sp-1); font-size: var(--text-md); }
  h4 { margin: var(--sp-3) 0 var(--sp-1); font-size: var(--text-sm); color: var(--ink-2); }
  .hint { color: var(--ink-3); font-size: var(--text-sm); margin: 0 0 var(--sp-2); line-height: 1.45; }
  .warn { color: var(--color-warning); }
  .summary { margin: 0 0 var(--sp-1); font-size: var(--text-sm); color: var(--ink-1); }
  .row-actions { display: flex; gap: var(--sp-2); align-items: center; margin-bottom: var(--sp-2); }
  .changes { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; max-height: 40vh; overflow: auto; }
  .changes .row { display: flex; flex-direction: column; gap: 2px; padding: 5px 8px; border-radius: var(--radius-sm); }
  .changes .row:hover, .changes .row:focus { background: var(--tint-hover); outline: none; }
  .note { font-size: var(--text-xs); color: var(--ink-3); overflow-wrap: anywhere; }
  .kv { font-size: var(--text-sm); display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: baseline; }
  .kv code { font-family: var(--font-mono); font-size: 0.88em; overflow-wrap: anywhere; }
  .key { color: var(--ink-2); }
  .from { color: var(--ink-3); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--ink-3) 50%, transparent); }
  .to { color: var(--color-primary); }
  .arrow { color: var(--ink-3); }
  .why { font-size: var(--text-xs); color: var(--color-warning); }
  .skipped .from { text-decoration: none; }
  .body :global(code) { font-family: var(--font-mono); font-size: 0.9em; }
</style>
