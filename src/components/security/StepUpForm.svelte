<script lang="ts">
  // Inline step-up (SPEC-ENTERPRISE §13.4): a privilege action answered
  // 428 step_up_required → the password (and the factor, when the server
  // asks for it with 401 mfa_required) → POST /api/auth/step-up → the
  // caller retries within 5 minutes. Nothing is kept: fields clear on
  // every try.
  import { onMount, tick } from 'svelte';
  import { ApiError } from '../../lib/types.ts';
  import { describe } from '../../lib/auth-second.ts';
  import ts from '../../lib/i18n/catalog/sso.ts';

  interface Props {
    /** POST /api/auth/step-up on the right account. */
    send: (body: { password: string; method?: 'totp' | 'recovery'; code?: string }) => Promise<unknown>;
    ondone: () => void;
    oncancel: () => void;
  }
  const { send, ondone, oncancel }: Props = $props();

  let password = $state('');
  let code = $state('');
  let needCode = $state(false);
  let method = $state<'totp' | 'recovery'>('totp');
  let error = $state<string | null>(null);
  let busy = $state(false);
  let pwEl: HTMLInputElement | undefined = $state();
  let codeEl: HTMLInputElement | undefined = $state();

  onMount(() => void tick().then(() => pwEl?.focus()));

  async function submit(e: Event): Promise<void> {
    e.preventDefault();
    if (busy || !password) return;
    busy = true;
    error = null;
    const body = { password, ...(needCode && code ? { method, code: code.replace(/\s+/g, '') } : {}) };
    code = '';
    try {
      await send(body);
      password = '';
      ondone();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'mfa_required') {
        needCode = true;
        const m = (err.body as { methods?: unknown }).methods;
        if (Array.isArray(m) && !m.includes('totp') && m.includes('recovery')) method = 'recovery';
      } else {
        password = '';
        error = describe(err);
      }
    } finally {
      busy = false;
      // The fields were disabled while sending: back to the one to fill.
      const next = (): void => (needCode && password ? codeEl : pwEl)?.focus();
      void tick().then(next);
    }
  }
</script>

<form class="step-up" onsubmit={submit} data-testid="step-up">
  <span class="lead">{ts.stepUp.lead}</span>
  <input bind:this={pwEl} class="ui-input" type="password" autocomplete="current-password" aria-label={ts.stepUp.password} placeholder={ts.stepUp.password} bind:value={password} disabled={busy} />
  {#if needCode}
    <input bind:this={codeEl} class="ui-input code" type="text" inputmode={method === 'totp' ? 'numeric' : 'text'} autocomplete="one-time-code" aria-label={method === 'totp' ? ts.second.code : ts.second.recovery} placeholder={method === 'totp' ? ts.second.code : ts.second.recovery} bind:value={code} disabled={busy} />
  {/if}
  <button type="submit" class="ui-btn sm" disabled={busy || !password || (needCode && !code)}>{ts.second.confirm}</button>
  <button type="button" class="ui-btn ghost sm" onclick={oncancel}>{ts.stepUp.cancel}</button>
  {#if error}<div class="err" role="alert">{error}</div>{/if}
</form>

<style>
  .step-up { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); }
  .lead { flex-basis: 100%; color: var(--ink-2); font-size: var(--text-sm); }
  .ui-input { max-width: 16rem; }
  .code { font-family: var(--font-mono); letter-spacing: 0.1em; max-width: 10rem; }
  .err { flex-basis: 100%; color: var(--color-error); font-size: var(--text-sm); }
</style>
