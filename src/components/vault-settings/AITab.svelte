<script lang="ts">
  // IA neste livro: the book's AI policy (SPEC-AI §4.1). Members see it;
  // book admins (vault.manage) change it.
  import { untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { PolicyForm, POLICY_CHOICES } from '../../lib/ai/policy-form.svelte.ts';
  import { POLICY_LABEL } from '../../lib/ai/api.ts';
  import { fmtDate } from './format.ts';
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
  <h3>IA neste livro</h3>
  <p class="hint">
    Agentes de IA (como o Claude Code com <code>lumi mcp</code>) agem sempre como a pessoa que criou o token,
    nunca acima do papel dela neste livro. A política abaixo é o teto para todos os membros. O lumi não roda
    IA no navegador; cada pessoa ainda precisa dar o próprio consentimento.
  </p>

  {#if form.loading}
    <div class="placeholder">Carregando…</div>
  {:else if form.unavailable}
    <div class="placeholder">Este servidor ainda não tem a camada de IA.</div>
  {:else if form.view}
    <p class="hint" data-testid="ai-policy-effective">
      Em vigor: <strong>{POLICY_LABEL[form.view.effective]}</strong>
      · {form.view.shared ? 'livro compartilhado' : 'livro pessoal'}
      {#if form.view.policy && form.view.set_by_username}
        · definida por {form.view.set_by_username}{#if form.view.set_at}{` em ${fmtDate(form.view.set_at)}`}{/if}
      {/if}
    </p>
    <fieldset class="choices" disabled={!s.canManageVault || form.saving}>
      <legend class="sr-only">Política de IA</legend>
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
      <p class="hint" data-testid="ai-policy-readonly">Só administradores do livro mudam a política de IA.</p>
    {:else if form.view.shared && form.view.effective !== 'off'}
      <p class="hint">Todos os membros veem um aviso de que a IA está ativada neste livro.</p>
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
  .choice input { margin-top: 3px; accent-color: var(--color-primary); }
  .choice-text { display: flex; flex-direction: column; gap: 2px; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  code { font-family: var(--font-mono); font-size: 0.9em; }
</style>
