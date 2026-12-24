<script lang="ts">
  // Settings → Conta → Segundo fator for one account (SPEC-ENTERPRISE
  // §13): status, TOTP enrolment (the seed as grouped text + copy + the
  // otpauth link; no QR generator in the deps), recovery codes shown once
  // (copy / .txt download, never stored), regenerate and remove behind
  // the shared 428 step-up form. Hidden when the server answers 404.
  import { takeFocus } from '../../../components/vault-settings/focus.ts';
  import { onMount, tick } from 'svelte';
  import { ApiError } from '../../../lib/types.ts';
  import { isNoAnswer } from '../../../lib/api.ts';
  import { errorMessage } from '../../../lib/error-message.ts';
  import { describe } from '../../../lib/auth-second.ts';
  import StepUpForm from '../../../components/security/StepUpForm.svelte';
  import {
    beginTotp, cleanCode, confirmTotp, groupSecret, mfaStatus, regenerateCodes, removeFactor, safeOtpauth, stepUp,
    type MfaClient, type MfaStatus, type TotpEnrolment,
  } from '../../../lib/mfa/api.ts';
  import tm from '../../../lib/i18n/catalog/mfa.ts';
  import { fmt, formatDate, plural } from '../../../lib/i18n/core.svelte.ts';

  interface Props {
    client: MfaClient;
    /** "user @ server", shown when there is more than one account. */
    label?: string;
    /** A restricted session became full (refresh the account's books). */
    onunlocked?: () => void;
    /** Clipboard (a fake in tests). */
    copy?: (text: string) => Promise<void>;
  }
  const { client, label, onunlocked, copy = (s) => navigator.clipboard.writeText(s) }: Props = $props();

  let status = $state<MfaStatus | null>(null);
  let hidden = $state(false);
  let loading = $state(true);
  let error = $state<string | null>(null);
  let notice = $state('');
  let busy = $state(false);
  let enrol = $state<TotpEnrolment | null>(null);
  let code = $state('');
  let codes = $state<string[] | null>(null);
  let confirmRemove = $state<string | null>(null);
  let stepUpRetry = $state<(() => Promise<void>) | null>(null);
  let copiedWhat = $state<'secret' | 'codes' | null>(null);
  let codeEl: HTMLInputElement | undefined = $state();
  let codesEl: HTMLElement | undefined = $state();
  let enrolBtn: HTMLButtonElement | undefined = $state();

  const restricted = $derived(status?.restricted === 'mfa_enrolment');
  const enrolled = $derived((status?.factors.length ?? 0) > 0);
  const totp = $derived(status?.factors.filter((f) => f.kind === 'totp') ?? []);
  const day = (iso: string): string => formatDate(iso, { day: '2-digit', month: 'short', year: 'numeric' }) || iso;

  async function load(): Promise<void> {
    try {
      const s = await mfaStatus(client);
      if (!s) hidden = true;
      else status = s;
    } catch (e) {
      error = message(e);
    } finally {
      loading = false;
    }
  }
  onMount(() => void load());

  function message(e: unknown): string {
    if (isNoAnswer(e)) return errorMessage(e);
    const c = e instanceof ApiError ? e.code : '';
    return c in tm.err ? tm.err[c as keyof typeof tm.err] : describe(e);
  }

  /** Runs an action; a 428 opens the step-up form, which retries it. */
  async function run(fn: () => Promise<void>): Promise<void> {
    if (busy) return;
    busy = true;
    error = null;
    notice = '';
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.status === 428) stepUpRetry = () => run(fn);
      else error = message(e);
    } finally {
      busy = false;
    }
  }

  async function start(): Promise<void> {
    await run(async () => {
      enrol = await beginTotp(client);
      code = '';
    });
    // After the run: the input is disabled while busy and cannot take focus.
    await tick();
    if (enrol) codeEl?.focus();
  }

  const confirm = (e: Event) => {
    e.preventDefault();
    const c = cleanCode(code);
    if (!enrol || c.length !== 6) return;
    const id = enrol.id;
    const wasRestricted = restricted;
    code = '';
    return run(async () => {
      const got = await confirmTotp(client, id, c);
      enrol = null;
      if (got?.length) await showCodes(got);
      await load();
      if (wasRestricted) {
        notice = tm.unlocked;
        onunlocked?.();
      }
    });
  };

  const regenerate = () => run(async () => {
    await showCodes(await regenerateCodes(client));
    await load();
  });

  const remove = (id: string) =>
    run(async () => {
      try {
        await removeFactor(client, id);
      } catch (e) {
        if (isNoAnswer(e)) {
          // It may be done: the list says, and stays when it can't be read.
          confirmRemove = null;
          void mfaStatus(client).then((s) => { if (s) status = s; }, () => {});
        }
        throw e;
      }
      confirmRemove = null;
      notice = tm.removed;
      await load();
    });

  async function showCodes(list: string[]): Promise<void> {
    codes = list;
    await tick();
    codesEl?.focus();
  }

  function forgetCodes(): void {
    codes = null;
    copiedWhat = null;
    void tick().then(() => enrolBtn?.focus());
  }

  async function doCopy(text: string, what: 'secret' | 'codes'): Promise<void> {
    try {
      await copy(text);
      copiedWhat = what;
    } catch {
      /* clipboard denied: the text stays selectable */
    }
  }

  function codesText(): string {
    return [fmt(tm.fileHeader, { account: label ?? '' }), '', ...(codes ?? [])].join('\n') + '\n';
  }

  function download(): void {
    if (typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(new Blob([codesText()], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'lumi-recovery-codes.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function cancelEnrol(): void {
    enrol = null;
    code = '';
  }

  function onEsc(e: KeyboardEvent, fn: () => void): void {
    if (e.key === 'Escape') {
      e.stopPropagation();
      e.preventDefault();
      fn();
    }
  }
</script>

{#if !hidden && (loading || status || error)}
  <div class="mfa" data-testid="mfa-account" aria-busy={busy || loading}>
    <h3>{label ? fmt(tm.titleFor, { account: label }) : tm.title}</h3>
    {#if loading}
      <p class="row-desc">{tm.loading}</p>
    {:else if status}
      {#if restricted}<p class="banner warn" role="alert" data-testid="mfa-restricted">{tm.restricted}</p>{/if}
      <p class="row-desc">{tm.lead}</p>
      <p class="state" data-testid="mfa-status">
        <span class="dot" class:on={enrolled} aria-hidden="true"></span>
        {enrolled ? tm.on : tm.off}
        {#if status.required}<span class="req" data-testid="mfa-required">{tm.required}</span>{/if}
      </p>

      {#each totp as f (f.id)}
        <div class="row factor" data-testid="mfa-factor">
          <div class="row-text">
            <span class="row-title">{f.name || tm.factor}</span>
            <span class="row-desc">{fmt(tm.added, { date: day(f.created_at) })} · {f.last_used_at ? fmt(tm.lastUsed, { date: day(f.last_used_at) }) : tm.neverUsed}</span>
          </div>
          <span class="row-ctl">
            {#if confirmRemove === f.id}
              <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
              <span class="confirm" role="alert" data-testid="mfa-remove-confirm" onkeydown={(e) => onEsc(e, () => (confirmRemove = null))}>
                <span>{tm.removeConfirm}</span>
                <button class="ui-btn ghost sm" type="button" use:takeFocus onclick={() => (confirmRemove = null)}>{tm.no}</button>
                <button class="ui-btn sm danger" type="button" disabled={busy} onclick={() => remove(f.id)}>{tm.yes}</button>
              </span>
            {:else}
              <button class="ui-btn ghost sm" type="button" disabled={busy} onclick={() => (confirmRemove = f.id)}>{tm.remove}</button>
            {/if}
          </span>
        </div>
      {/each}

      {#if enrolled}
        <div class="row">
          <div class="row-text"><span class="row-desc" data-testid="mfa-recovery-left">{plural(tm.recoveryLeft, status.recovery_remaining)}</span></div>
          <span class="row-ctl"><button class="ui-btn sm" type="button" disabled={busy} onclick={regenerate}>{tm.regenerate}</button></span>
        </div>
      {/if}

      {#if codes}
        <div class="box codes" data-testid="mfa-codes" role="status" tabindex="-1" bind:this={codesEl}>
          <p class="row-title">{tm.codesTitle}</p>
          <p class="row-desc">{tm.codesLead}</p>
          <ol class="code-list">{#each codes as c, i (i)}<li><code>{c}</code></li>{/each}</ol>
          <div class="actions">
            <button class="ui-btn sm" type="button" onclick={() => doCopy(codes!.join('\n'), 'codes')}>{copiedWhat === 'codes' ? tm.copied : tm.copy}</button>
            <button class="ui-btn sm" type="button" onclick={download}>{tm.download}</button>
            <button class="ui-btn ghost sm" type="button" onclick={forgetCodes}>{tm.done}</button>
          </div>
        </div>
      {/if}

      {#if enrol}
        {@const link = safeOtpauth(enrol.otpauth_uri)}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <form class="box" data-testid="mfa-enrol" onsubmit={confirm} onkeydown={(e) => onEsc(e, cancelEnrol)}>
          <p class="row-desc">{tm.enrolLead}</p>
          <div class="secret">
            <span class="row-title">{tm.secret}</span>
            <code data-testid="mfa-secret">{groupSecret(enrol.secret)}</code>
            <button class="ui-btn sm" type="button" onclick={() => doCopy(enrol!.secret, 'secret')}>{copiedWhat === 'secret' ? tm.copied : tm.copy}</button>
          </div>
          {#if link}<a class="link" href={link} data-testid="mfa-otpauth">{tm.openLink}</a>{/if}
          <div class="actions">
            <label class="code-field"><span>{tm.code}</span>
            <input
              bind:this={codeEl}
              class="ui-input code"
              type="text"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="7"
              bind:value={code}
              disabled={busy}
            />
            </label>
            <button class="ui-btn sm" type="submit" disabled={busy || cleanCode(code).length !== 6}>{tm.confirm}</button>
            <button class="ui-btn ghost sm" type="button" onclick={cancelEnrol}>{tm.cancel}</button>
          </div>
        </form>
      {:else if !enrolled}
        {#if status.enrolment_available}
          <div class="actions">
            <button bind:this={enrolBtn} class="ui-btn sm" type="button" disabled={busy} onclick={start} data-testid="mfa-enrol-start">{tm.enrol}</button>
          </div>
        {:else}
          <p class="row-desc" data-testid="mfa-unavailable">{tm.unavailable}</p>
        {/if}
      {/if}

      {#if stepUpRetry}
        <StepUpForm
          send={(b) => stepUp(client, b)}
          ondone={() => { const r = stepUpRetry; stepUpRetry = null; void r?.(); }}
          oncancel={() => (stepUpRetry = null)}
        />
      {/if}
    {/if}
    {#if error}<p class="err" role="alert" data-testid="mfa-error">{error}</p>{/if}
    <p class="row-desc" aria-live="polite" data-testid="mfa-notice">{notice}</p>
  </div>
{/if}

<style>
  .mfa h3 { font-size: var(--text-md); font-weight: 600; margin: var(--sp-4) 0 var(--sp-2); }
  .state { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); margin: var(--sp-2) 0; font-size: var(--text-sm); }
  .dot { box-sizing: border-box; width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid var(--ink-3); }
  .dot.on { border-color: var(--color-success); background: var(--color-success); }
  .req { color: var(--color-warning); }
  .banner { padding: var(--sp-2) var(--sp-3); border-radius: var(--radius); font-size: var(--text-sm); }
  .banner.warn { background: color-mix(in oklch, var(--color-warning) 14%, transparent); border: 1px solid color-mix(in oklch, var(--color-warning) 40%, var(--hairline)); }
  .factor { border-bottom: 1px solid var(--hairline); }
  .confirm { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--text-sm); }
  /* The way out is first, and lies where the button was: at the right edge. */
  .confirm .danger { order: 1; }
  .confirm .ghost { order: 2; }
  .box { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3); margin: var(--sp-2) 0; border: 1px solid var(--hairline); border-radius: var(--radius); }
  .codes { border-color: color-mix(in oklch, var(--color-primary) 45%, var(--hairline)); }
  .codes:focus-visible { outline: 2px solid var(--color-primary); outline-offset: 2px; }
  .code-list { display: grid; grid-template-columns: repeat(2, max-content); gap: 4px var(--sp-4); margin: 0; padding-left: var(--sp-4); font-family: var(--font-mono); }
  .secret { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
  .secret code { font-family: var(--font-mono); letter-spacing: 0.05em; user-select: all; overflow-wrap: anywhere; padding: 4px 6px; }
  .link { font-size: var(--text-sm); color: var(--color-primary); }
  .actions { display: flex; flex-wrap: wrap; gap: var(--sp-2); align-items: center; }
  .code-field { display: grid; gap: 4px; font-size: var(--text-xs); color: var(--ink-2); }
  .code-field + .ui-btn, .code-field ~ .ui-btn { align-self: end; }
  .code { font-family: var(--font-mono); letter-spacing: 0.1em; width: 160px; height: 30px; }
  .err { color: var(--color-error); font-size: var(--text-sm); }
  [data-testid='mfa-notice']:empty { display: none; }
</style>
