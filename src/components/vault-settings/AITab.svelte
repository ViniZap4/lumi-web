<script lang="ts">
  // IA neste livro: the book's AI policy (SPEC-AI §4.1). Members see it;
  // book admins (vault.manage) change it.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { PolicyForm, POLICY_CHOICES } from '../../lib/ai/policy-form.svelte.ts';
  import { POLICY_LABEL } from '../../lib/ai/api.ts';
  import { fmtDate } from './format.ts';
  import ta from '../../lib/i18n/catalog/ai.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();

  const vid = untrack(() => vaults.selectedID ?? '');
  const form = new PolicyForm(vid, vid ? books.clientForVault(vid) : null, () => s.canManageVault);
  void form.load();

  async function choose(el: HTMLInputElement, value: (typeof POLICY_CHOICES)[number]['value']): Promise<void> {
    const group = el.closest('fieldset');
    if (await form.set(value)) return;
    // Refused or failed: the radios show the policy in force again.
    for (const r of group?.querySelectorAll<HTMLInputElement>('input[type="radio"]') ?? []) r.checked = r.value === form.choice;
  }
</script>

<div class="body" role="tabpanel" id="vs-panel-ai" aria-labelledby="vs-tab-ai" data-testid="ai-policy">
  <h3>{ta.bookTab.title}</h3>
  <p class="hint">{@html ta.bookTab.lead}</p>

  {#if form.loading}
    <div class="placeholder">{ta.bookTab.loading}</div>
  {:else if form.unavailable}
    <div class="placeholder">{ta.bookTab.unavailable}</div>
  {:else if form.view}
    <p class="hint" data-testid="ai-policy-effective">
      {ta.bookTab.effective} <strong>{POLICY_LABEL[form.view.effective]}</strong>
      · {form.view.shared ? ta.bookTab.shared : ta.bookTab.personal}
      {#if form.view.policy && form.view.set_by_username}
        · {fmt(ta.bookTab.setBy, { who: form.view.set_by_username })}{#if form.view.set_at}{fmt(ta.bookTab.setOn, { date: fmtDate(form.view.set_at) })}{/if}
      {/if}
    </p>
    <fieldset class="choices" disabled={!s.canManageVault || form.saving}>
      <legend class="sr-only">{ta.bookTab.legend}</legend>
      {#each POLICY_CHOICES as c (c.value)}
        <label class="choice" class:on={form.choice === c.value}>
          <input
            type="radio"
            name="ai-policy"
            value={c.value}
            checked={form.choice === c.value}
            onchange={(e) => void choose(e.currentTarget, c.value)}
          />
          <span class="choice-text">
            <span class="name">{c.label}</span>
            <span class="meta">{c.desc}</span>
          </span>
        </label>
      {/each}
    </fieldset>
    {#if !s.canManageVault}
      <p class="hint" data-testid="ai-policy-readonly">{ta.bookTab.readonly}</p>
    {:else if form.view.shared && form.view.effective !== 'off'}
      <p class="hint">{ta.bookTab.banner}</p>
    {/if}
  {/if}
  {#if form.error}<div class="error" role="alert">{form.error}</div>{/if}
</div>

<style>
  .choices { border: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 2px; }
  .choices:disabled { opacity: 0.75; }
  .choice {
    display: flex;
    gap: var(--sp-3);
    align-items: flex-start;
    padding: var(--sp-2) var(--sp-3);
    border-radius: var(--radius-sm);
    cursor: pointer;
  }
  .choices:disabled .choice { cursor: default; }
  .choice.on { background: var(--tint-active); }
  .choice.on .meta { color: var(--ink-2); }
  .choice input { margin-top: 3px; accent-color: var(--color-primary); }
  .choice-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .choice-text .meta { white-space: normal; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  /* :global: copy rendered with {@html} holds <code> too. */
  .body :global(code) { font-family: var(--font-mono); font-size: 0.9em; }
</style>
