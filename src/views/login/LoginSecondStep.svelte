<script lang="ts">
  // The second step of a sign-in (SPEC-ENTERPRISE §13.3, §9.3 step 5):
  // - `mfa`: a password login answered mfa_required → a TOTP or recovery
  //   code finishes it (POST /api/auth/mfa/verify);
  // - `sso-link`: an SSO login whose identity must be linked to an
  //   existing account → that account's username and password;
  // - `sso-mfa`: an SSO login that still needs a lumi factor.
  // Codes are never logged or kept: the field is cleared on every try.
  import { onMount, tick } from 'svelte';
  import { ApiError } from '../../lib/types.ts';
  import { auth } from '../../lib/auth.svelte.ts';
  import { verifyMfa, type MfaChallenge } from '../../lib/auth-second.ts';
  import PasswordField from './PasswordField.svelte';
  import t from '../../lib/i18n/catalog/auth.ts';
  import ts from '../../lib/i18n/catalog/sso.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    /** A password login's factor step; null = the pending SSO step. */
    challenge: MfaChallenge | null;
    ondone: (accountKey: string) => void;
    oncancel: () => void;
    /** The whole form is gone (this step alone also goes when it ends itself). */
    left?: () => boolean;
  }
  const { challenge, ondone, oncancel, left = () => false }: Props = $props();
  const kind = $derived<'mfa' | 'sso-link' | 'sso-mfa'>(challenge ? 'mfa' : auth.ssoPending?.need === 'mfa' ? 'sso-mfa' : 'sso-link');
  const methods = $derived(challenge ? challenge.methods : auth.ssoPending?.methods ?? ['totp', 'recovery']);
  const error = $derived(auth.lastError);
  let busy = $state(false);
  let cancelled = false;

  async function onsubmit(v: { username?: string; password?: string; method: 'totp' | 'recovery'; code?: string }): Promise<void> {
    busy = true;
    let again = '';
    try {
      const key = challenge ? await verifyMfa(challenge, v.method, v.code ?? '') : await (await import('../../lib/sso-return.ts')).finishSsoPending(v);
      ondone(key);
    } catch (e) {
      // A dead or used token cannot be retried: back to the start.
      // (The SSO factor step ends itself and keeps its message.)
      if (e instanceof ApiError && (e.code === 'mfa_token_invalid' || e.code === 'invalid_mfa_token')) oncancel();
      // The fields were disabled while sending: back to the one to correct.
      again = kind === 'sso-link' && !(e instanceof ApiError && e.code.startsWith('mfa_')) ? 'lumi-2-password' : 'lumi-2-code';
    } finally {
      busy = false;
      // Left while waiting: its failure is not said in the next form. A step
      // that ended itself keeps its message.
      if (left() || cancelled) auth.lastError = null;
      if (again) void tick().then(() => document.getElementById(again)?.focus());
    }
  }

  const hasTotp = $derived(methods.includes('totp'));
  const hasRecovery = $derived(methods.includes('recovery'));
  /** WebAuthn-only accounts: the browser flow is not here yet. */
  const noCodeMethod = $derived(kind !== 'sso-link' && !hasTotp && !hasRecovery);
  let method = $state<'totp' | 'recovery'>('totp');
  let code = $state('');
  let username = $state('');
  let password = $state('');

  $effect(() => {
    if (!hasTotp && hasRecovery) method = 'recovery';
  });

  onMount(() => {
    void tick().then(() => document.getElementById(kind === 'sso-link' ? 'lumi-2-username' : 'lumi-2-code')?.focus());
  });

  function submit(e: Event): void {
    e.preventDefault();
    if (busy) return;
    const v = { username, password, method, code };
    code = '';
    password = '';
    void onsubmit(v);
  }
</script>

<form class="second" onsubmit={submit} data-testid="login-second-step">
  <p class="lead">
    {kind === 'mfa' || kind === 'sso-mfa' ? ts.second.mfaLead : auth.ssoPending?.provider ? fmt(ts.second.linkLeadNamed, { name: auth.ssoPending.provider }) : ts.second.linkLead}
  </p>
  {#if kind === 'sso-link'}
    <div class="field">
      <label class="ui-label" for="lumi-2-username">{t.login.username}</label>
      <input id="lumi-2-username" class="ui-input" type="text" autocomplete="username" autocapitalize="off" spellcheck="false" bind:value={username} disabled={busy} required />
    </div>
    <div class="field">
      <label class="ui-label" for="lumi-2-password">{t.login.password}</label>
      <PasswordField id="lumi-2-password" autocomplete="current-password" bind:value={password} disabled={busy} />
    </div>
  {/if}
  {#if noCodeMethod}
    <p class="hint" role="alert">{ts.second.noMethod}</p>
  {:else}
    <div class="field">
      <label class="ui-label" for="lumi-2-code">{method === 'recovery' ? ts.second.recovery : ts.second.code}{#if kind === 'sso-link'}{' '}<span class="opt">{t.login.optional}</span>{/if}</label>
      <input
        id="lumi-2-code"
        class="ui-input code"
        type="text"
        inputmode={method === 'totp' ? 'numeric' : 'text'}
        autocomplete="one-time-code"
        autocapitalize="off"
        spellcheck="false"
        maxlength={method === 'totp' ? 6 : 11}
        placeholder={method === 'totp' ? '123456' : 'xxxxx-xxxxx'}
        bind:value={code}
        disabled={busy}
        required={kind !== 'sso-link'}
      />
    </div>
    {#if hasTotp && hasRecovery}
      <button type="button" class="ui-link switch" onclick={() => (method = method === 'totp' ? 'recovery' : 'totp')}>
        {method === 'totp' ? ts.second.useRecovery : ts.second.useTotp}
      </button>
    {/if}
  {/if}
  {#if error}<div class="login-error" role="alert">{error}</div>{/if}
  <button class="ui-btn primary submit" type="submit" disabled={busy || noCodeMethod}>{busy ? t.login.signingIn : ts.second.confirm}</button>
  <button class="ui-btn ghost" type="button" onclick={() => { cancelled = true; oncancel(); }}>{t.login.cancel}</button>
</form>

<style>
  .second { display: flex; flex-direction: column; gap: var(--sp-3); }
  .lead { margin: 0; color: var(--ink-2); font-size: var(--text-sm); }
  .field { display: flex; flex-direction: column; gap: var(--sp-1); }
  @media (hover: none) and (pointer: coarse) { .submit { height: 44px; } }
  .code { font-family: var(--font-mono); letter-spacing: 0.15em; }
  .switch { align-self: flex-start; }
  .hint { margin: 0; color: var(--ink-3); font-size: var(--text-sm); }
  .opt { color: var(--ink-3); font-weight: 400; }
  .login-error { color: var(--color-error); font-size: var(--text-sm); }
</style>
