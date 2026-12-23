<script lang="ts">
  // Sign-in / sign-up / invite, now per SERVER (SPEC-LIVROS §5 "Adicionar
  // servidor"). Used full-screen when there is no account on this
  // device, and embedded in a modal for "Adicionar servidor…" and for
  // re-entering an account that "Precisa entrar".
  import { onDestroy, onMount, untrack, tick } from 'svelte';
  import { auth, describeError, type ProbeResult } from '../lib/auth.svelte.ts';
  import { ApiError } from '../lib/types.ts';
  import type { MfaChallenge } from '../lib/auth-second.ts';
  import { lazyComponent } from './vault/lazy.svelte.ts';
  // SPEC-ENTERPRISE §9.3, §13.3: lazy, off this chunk.
  const SecondStep = lazyComponent(() => import('./login/LoginSecondStep.svelte'));
  const SsoButtons = lazyComponent(() => import('./login/SsoButtons.svelte'));
  import { vaults } from '../lib/vaults.svelte.ts';
  import { DEFAULT_SERVER_URL } from '../lib/api.ts';
  import { FIXED_SERVER, SERVER_LOCKED } from '../lib/fixed-server.ts';
  import tf from '../lib/i18n/catalog/fixedServer.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { isInsecure, normalizeServerUrl, sameServer, serverLabel } from '../lib/serverurl.ts';
  import PasswordField from './login/PasswordField.svelte';
  import t from '../lib/i18n/catalog/auth.ts';

  interface Props {
    embedded?: boolean;
    presetServer?: string | null;
    presetUsername?: string | null;
    ondone?: (accountKey: string) => void;
    oncancel?: () => void;
  }
  const { embedded = false, presetServer = null, presetUsername = null, ondone, oncancel }: Props = $props();

  type Mode = 'signin' | 'signup';
  let mode = $state<Mode>('signin');

  function initialServer(): string {
    // One server for good: no field, no address, no choice (LUMI-365).
    if (SERVER_LOCKED) return FIXED_SERVER ?? '';
    if (presetServer) return presetServer;
    if (DEFAULT_SERVER_URL) return DEFAULT_SERVER_URL;
    try {
      return location.origin;
    } catch {
      return '';
    }
  }

  let serverInput = $state(initialServer());
  let probe = $state<ProbeResult | null>(null);
  let probedFor = $state<string | null>(null);
  let probing = $state(false);
  let cancelBtn = $state<HTMLButtonElement | null>(null);
  // The address the person left the field with: one still being typed is
  // never contacted.
  let named = $state(untrack(() => serverInput.trim()));
  // Initial value only (the modal remounts per account).
  let username = $state(untrack(() => presetUsername ?? ''));
  let password = $state('');
  let displayName = $state('');
  let tosVersion = $state('');
  let privacyVersion = $state('');
  let consentAccepted = $state(false);
  // Owner decision 22/11/2026: unchecked by default (token only in
  // this tab). Checked → IndexedDB, sealed with the device key.
  let remember = $state(false);
  let submitting = $state(false);
  let httpWarningHidden = $state(false);

  // The consent fields show once the server says it requires them
  // (400 consent_required); an account made with an invite always needs them.
  let showConsent = $state(false);
  /** Another server, other terms: an acceptance is never carried over. */
  function dropConsent(): void {
    tosVersion = privacyVersion = '';
    consentAccepted = showConsent = false;
  }

  // Our own words for an empty field, not the browser's bubble.
  type Field = 'server' | 'username' | 'password';
  let missing = $state<Field[]>([]);
  const filled = (f: Field): void => {
    if (missing.includes(f)) missing = missing.filter((x) => x !== f);
  };

  // Invite acceptance: read ?invite=<token> off the URL on mount.
  let inviteToken = $state<string | null>(null);
  const consentShown = $derived(mode === 'signup' && (showConsent || !!inviteToken));

  // Signup policy (GET /api/info `registration`) of the server that
  // answered at `url`. It only counts while the field still names that
  // server; no answer means unknown, and the view stays as it always was.
  let policy = $state<{ url: string; closed: boolean } | null>(null);
  const serverKey = $derived(keyOf(serverInput));
  // The server that says it finds an organization's sign-in (`sso_find`).
  let findsOrg = $state<string | null>(null);
  const closed = $derived(!inviteToken && !!policy?.closed && policy.url === serverKey);
  let card = $state<HTMLElement | null>(null);

  // SPEC-ENTERPRISE §13.3: a password login that asked for a second factor.
  let mfa = $state<MfaChallenge | null>(null);

  function cancelSecondStep(): void {
    mfa = null;
    auth.ssoPending = null;
    auth.lastError = null;
  }

  onMount(() => {
    // What is said already stays: the answer of a provider (lib/sso-return.ts)
    // may be there before this form. It goes on send, on a switch, on leaving.
    try {
      const params = new URLSearchParams(window.location.search);
      const t = params.get('invite');
      if (t && t.trim()) {
        inviteToken = t.trim();
        mode = 'signup';
      }
    } catch {
      // ignore — non-browser env or weird URL
    }
    void tick().then(focusField);
  });

  /** Keyboard first: land on the first field that still needs input. */
  function focusField(): void {
    const els = ['lumi-server-url', 'lumi-username', 'lumi-password']
      .map((id) => document.getElementById(id) as HTMLInputElement | null)
      .filter((el) => el && !el.disabled);
    (els.find((el) => !el!.value) ?? els.at(-1))?.focus();
  }

  /** Sending disabled the fields, so the focus is gone: back to what needs
   *  correcting, its text selected, so typing replaces it. */
  async function focusFault(id: string): Promise<void> {
    await tick();
    const el = [id, 'lumi-password'].map((i) => document.getElementById(i) as HTMLInputElement | null).find((x) => x && !x.disabled);
    el?.focus();
    el?.select();
  }

  // Learn the policy of the server the view opens with, quietly: no note,
  // no error, no layout change unless it turns out to be closed. Another
  // one is asked when the field is left (`runProbe`).
  onMount(() => {
    if (serverKey) void (SERVER_LOCKED ? runProbe() : ask(named));
  });

  // Closing removes the tabs and the signup fields: go to sign-in and
  // keep the focus in the form when it was on one of them.
  $effect.pre(() => {
    if (!closed) return;
    // What was typed for a new account is not a password to sign in with.
    if (untrack(() => mode) === 'signup') password = '';
    mode = 'signin';
    const held = !!card?.contains(document.activeElement);
    void tick().then(() => {
      if (held && !card?.contains(document.activeElement)) focusField();
    });
  });

  /** ←/→ (and h/l) switch the Sign in / Create account tabs. */
  function onTabsKey(e: KeyboardEvent): void {
    const next = e.key === 'ArrowRight' || e.key === 'l';
    const prev = e.key === 'ArrowLeft' || e.key === 'h';
    if (!next && !prev) return;
    e.preventDefault();
    setMode(mode === 'signin' ? 'signup' : 'signin');
    void tick().then(() => document.getElementById(`login-tab-${mode}`)?.focus());
  }

  function clearInviteFromURL(): void {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore
    }
  }

  const serverWrong = $derived(!probing && (missing.includes('server') || (!!probe && !probe.ok)));
  // "Algo deu errado… (not_found)": the code is for whoever helps, in small.
  const saidParts = $derived(/^(.*) \(([a-z0-9_]+)\)$/s.exec(auth.lastError ?? ''));
  const said = $derived(saidParts?.[1] ?? auth.lastError);
  const saidCode = $derived(saidParts?.[2] ?? '');

  const HTTP_WARN_KEY = (u: string) => `lumi.httpWarningHidden.${u}`;

  function keyOf(input: string): string | null {
    try {
      return normalizeServerUrl(input);
    } catch {
      return null;
    }
  }

  // One /api/info read per server, shared by the quiet policy read, the
  // blur probe and the submit. Failures are not kept, so they retry.
  let flight: { key: string; answer: Promise<ProbeResult> } | null = null;

  function ask(input: string, fresh = false): Promise<ProbeResult> {
    const url = keyOf(input);
    const key = url ?? input;
    if (!fresh && flight?.key === key) return flight.answer;
    const mine = { key, answer: auth.probeServer(input) };
    flight = mine;
    void mine.answer.then((r) => {
      if (flight !== mine) return; // another server, or a newer read
      if (!r.ok) flight = null;
      else if (url) {
        findsOrg = r.info?.sso_find === true ? url : null;
        // The server of a followed organization link finds none: the code goes.
        if (findsOrg === null && sameServer(uiState.orgServer, url)) uiState.orgCode = null;
      }
      const shut = closedIn(r);
      if (url && shut != null) policy = { url, closed: shut };
    });
    return mine.answer;
  }

  /** What an answer says of signing up without an invite (null: nothing). */
  function closedIn(r: ProbeResult): boolean | null {
    const reg = r.ok ? r.info?.registration : null;
    return reg == null || reg === '' ? null : reg !== 'open' && reg !== true;
  }

  /** Leaving the field means its address: not when the window itself lost
   *  the focus, nor on the way out (some browsers blur a field as it is
   *  removed, before this view knows it is closing). */
  function onServerBlur(e: FocusEvent): void {
    if (!serverInput.trim() || !document.hasFocus()) return;
    if (cancelBtn && e.relatedTarget === cancelBtn) return;
    queueMicrotask(() => alive && void runProbe());
  }

  /** The server refused a signup, or said so (`known`) before it was sent. */
  function onRegistrationClosed(input: string, known = false): void {
    const url = keyOf(input);
    if (url) policy = { url, closed: true };
    password = '';
    auth.lastError = describeError(new ApiError(403, { error: 'registration_closed' }));
    if (!known) void ask(input, true);
  }

  async function runProbe(fresh = false): Promise<ProbeResult> {
    const input = serverInput.trim();
    named = input;
    if (!fresh && probe && probedFor === input && (!SERVER_LOCKED || probe.ok)) return probe;
    probing = true;
    try {
      const r = await ask(input, fresh);
      if (serverInput.trim() !== input) return r; // the field moved on
      probe = r;
      probedFor = input;
      if (r.ok) {
        try {
          httpWarningHidden = localStorage.getItem(HTTP_WARN_KEY(r.serverUrl)) === '1';
        } catch {
          httpWarningHidden = false;
        }
      }
      return r;
    } finally {
      if (serverInput.trim() === input) probing = false;
    }
  }

  /** "Tentar de novo": the button stays while asking, so the focus does too. */
  async function retry(): Promise<void> {
    if (probing) return;
    if ((await runProbe()).ok) void tick().then(focusField);
  }
  // A followed organization link is for signing in, not for a new account.
  $effect(() => {
    if (uiState.orgCode !== null && !inviteToken) mode = 'signin';
  });
  let alive = true;
  onDestroy(() => {
    auth.lastError = null;
    alive = false;
    uiState.orgCode = null;
    uiState.otherServer = false;
  });

  function hideHttpWarning(): void {
    if (!probe?.ok) return;
    httpWarningHidden = true;
    try {
      localStorage.setItem(HTTP_WARN_KEY(probe.serverUrl), '1');
    } catch {
      // ignore
    }
  }

  async function onSubmit(e: Event): Promise<void> {
    e.preventDefault();
    if (submitting) return;
    const empty: [Field, boolean][] = [['server', !SERVER_LOCKED && !serverInput.trim()], ['username', !username.trim()], ['password', !password]];
    missing = empty.filter(([, no]) => no).map(([f]) => f);
    if (missing.length) {
      const first = missing[0]!;
      document.getElementById(first === 'server' ? 'lumi-server-url' : `lumi-${first}`)?.focus();
      return;
    }
    submitting = true;
    auth.lastError = null;
    // What the person asked for: a policy answer may switch `mode` below.
    const asked = mode;
    // And what they wrote: nothing is read from the form after the wait.
    const [server, invite, keep] = [serverInput.trim(), inviteToken, remember];
    const who = { username: username.trim(), password };
    const name = displayName.trim() || who.username;
    const consent =
      tosVersion && privacyVersion && consentAccepted
        ? { tos_version: tosVersion, privacy_version: privacyVersion, accepted_at: new Date().toISOString() }
        : undefined;
    let refused = false;
    /** The field to correct after a failure. */
    let fault = '';
    let second: { serverUrl: string; publicKey: string | null } | null = null;
    try {
      // An account is created on what the server says now.
      const p = await runProbe(asked === 'signup' && !invite);
      if (!p.ok) fault = 'lumi-server-url';
      if (!p.ok || !alive) return;
      if (asked === 'signup' && !invite && closedIn(p)) {
        refused = true;
        onRegistrationClosed(server, true);
        return;
      }
      const serverUrl = p.serverUrl;
      const publicKey = p.info?.public_key ?? null;
      second = { serverUrl, publicKey };
      const signupBody = { serverUrl, remember: keep, publicKey, ...who, display_name: name, consent };

      if (invite) {
        // Invite flow — either consume during signup, or sign in and
        // then redeem against the same token. Either way we end up
        // joined to the invite's vault, so refresh and open it.
        let joinedVaultID: string;
        let key: string;
        if (asked === 'signup') {
          const r = await auth.signUpViaInvite(invite, signupBody);
          joinedVaultID = r.vaultID;
          key = r.accountKey;
        } else {
          key = await auth.signIn({ serverUrl, ...who, remember: keep, publicKey });
          const r = await auth.acceptInvite(invite, key);
          joinedVaultID = r.vaultID;
        }
        clearInviteFromURL();
        inviteToken = null;
        await vaults.load();
        vaults.select(joinedVaultID);
        ondone?.(key);
        return;
      }

      const key =
        asked === 'signin'
          ? await auth.signIn({ serverUrl, ...who, remember: keep, publicKey })
          : await auth.signUp(signupBody);
      password = '';
      if (asked === 'signin') void import('../lib/mfa/api.ts').then((m) => m.openIfRestricted(key));
      ondone?.(key);
    } catch (e) {
      // auth.lastError is already populated; a second factor shows its step.
      const code = e instanceof ApiError ? e.code : '';
      fault = code === 'username_taken' ? 'lumi-username' : code === 'network_error' ? 'lumi-server-url' : 'lumi-password';
      if (code === 'consent_required') {
        showConsent = true;
        fault = 'lumi-tos';
      }
      if (e instanceof Error && (e as { code?: string }).code === 'mfa_required' && second) {
        mfa = (await import('../lib/auth-second.ts')).mfaChallenge(e, { ...second, remember: keep });
        password = '';
        fault = '';
      }
      if (asked === 'signup' && !invite && e instanceof ApiError && e.code === 'registration_closed') {
        refused = true;
        onRegistrationClosed(server);
      }
    } finally {
      submitting = false;
      // Left while waiting: its failure is not said under another account.
      if (!alive) auth.lastError = null;
      if (refused) void tick().then(focusField);
      else if (fault && alive) void focusFault(fault);
    }
  }

  function setMode(m: Mode): void {
    mode = m;
    missing = [];
    auth.lastError = null;
  }
</script>

<div class="login-view" class:embedded>
  <div class="card" bind:this={card}>
    {#if !embedded}
      <header class="head">
        <span class="ui-wordmark brand"><span class="mark"></span>lumi</span>
        <p class="subtitle">{t.login.subtitle}</p>
      </header>
    {:else}
      <h2 class="embedded-title">{presetUsername ? t.login.signInTitle : t.login.addServer}</h2>
    {/if}

    {#if SERVER_LOCKED && uiState.otherServer}
      <div class="invite-banner" role="status" data-testid="other-server">{tf.otherServer}</div>
    {/if}
    {#if inviteToken}
      <div class="invite-banner">
        {t.login.inviteA} <strong>{t.login.createAccount}</strong> {t.login.inviteB}
        <strong>{t.login.signIn}</strong> {t.login.inviteC}
      </div>
    {/if}

    {#if mfa || auth.ssoPending}
      {#if SecondStep.current}
        <SecondStep.current challenge={mfa} ondone={(k: string) => { mfa = null; password = ''; ondone?.(k); }} oncancel={cancelSecondStep} left={() => !alive} />
      {/if}
    {:else}
    {#if closed}
    <p class="closed-note" role="status" data-testid="signup-closed">{t.login.signupClosed}</p>
    {:else}
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div class="ui-seg mode-tabs" role="tablist" aria-label={t.login.tabsLabel} onkeydown={onTabsKey}>
      <button
        class:active={mode === 'signin'}
        role="tab"
        id="login-tab-signin"
        tabindex={mode === 'signin' ? 0 : -1}
        aria-selected={mode === 'signin'}
        disabled={submitting}
        onclick={() => setMode('signin')}
        type="button"
      >{t.login.signIn}</button>
      <button
        class:active={mode === 'signup'}
        role="tab"
        id="login-tab-signup"
        tabindex={mode === 'signup' ? 0 : -1}
        aria-selected={mode === 'signup'}
        disabled={submitting}
        onclick={() => setMode('signup')}
        type="button"
      >{t.login.createAccount}</button>
    </div>
    {/if}

    <form class="login-form" onsubmit={onSubmit} novalidate>
      {#if SERVER_LOCKED}
        {#if probe && !probe.ok}
          <div class="login-error" role="alert" data-testid="server-unreachable">
            {tf.unreachable} <button type="button" class="ui-link" onclick={() => void retry()}>{tf.retry}</button>
          </div>
        {/if}
      {:else}
      <div class="field">
        <label class="ui-label" for="lumi-server-url">{t.login.server}</label>
        <input
          id="lumi-server-url"
          type="text"
          class="ui-input mono"
          autocapitalize="off"
          spellcheck="false"
          placeholder={t.login.serverPlaceholder}
          autocomplete="url"
          inputmode="url"
          bind:value={serverInput}
          onblur={onServerBlur}
          oninput={() => { probe = null; probedFor = null; probing = false; dropConsent(); filled('server'); }}
          aria-invalid={serverWrong ? 'true' : undefined}
          aria-describedby={serverWrong ? 'lumi-server-err' : undefined}
          disabled={submitting || !!presetServer}
          required
        />
        {#if probing}
          <div class="server-note"><span class="dot pulse"></span>{t.login.probing}</div>
        {:else if missing.includes('server')}
          <div class="field-error" id="lumi-server-err" role="alert">{t.url.empty}</div>
        {:else if probe && !probe.ok}
          <div class="field-error" id="lumi-server-err" role="alert">{probe.error}</div>
          {#if probe.admin}
            <details class="for-admin"><summary>{t.probe.forAdmin}</summary>{probe.admin}</details>
          {/if}
        {:else if probe && probe.ok}
          <div class="server-note ok" data-testid="server-info">
            <span class="dot"></span>
            {#if probe.info?.name}{probe.info.name}{:else}{serverLabel(probe.serverUrl)}{/if}
            {#if probe.info?.version}<span class="ver">v{probe.info.version}</span>{/if}
            {#if !probe.info}{t.login.noInfo}{/if}
          </div>
          {#if probe.warning}<div class="server-warn">{probe.warning}</div>{/if}
          {#if isInsecure(probe.serverUrl) && !httpWarningHidden}
            <div class="server-warn" role="note">
              {t.login.insecure}
              <button type="button" class="ui-link" onclick={hideHttpWarning}>{t.login.hide}</button>
            </div>
          {/if}
        {/if}
      </div>
      {/if}

      <div class="field">
        <label class="ui-label" for="lumi-username">{t.login.username}</label>
        <input
          id="lumi-username"
          type="text"
          class="ui-input"
          placeholder={t.login.username}
          autocomplete="username"
          autocapitalize="off"
          spellcheck="false"
          bind:value={username}
          oninput={() => filled('username')}
          disabled={submitting}
          aria-invalid={missing.includes('username') ? 'true' : undefined}
          aria-describedby={missing.includes('username') ? 'lumi-username-err' : undefined}
          required
        />
        {#if missing.includes('username')}<div class="field-error" id="lumi-username-err" role="alert">{t.login.needUsername}</div>{/if}
      </div>
      {#if mode === 'signup'}
        <div class="field">
          <label class="ui-label" for="lumi-display">{t.login.displayName} <span class="opt">{t.login.optional}</span></label>
          <input
            id="lumi-display"
            type="text"
            class="ui-input"
            placeholder={t.login.displayNamePlaceholder}
            autocomplete="name"
            bind:value={displayName}
            disabled={submitting}
          />
        </div>
      {/if}
      <div class="field">
        <label class="ui-label" for="lumi-password">{t.login.password}</label>
        <PasswordField
          id="lumi-password"
          autocomplete={mode === 'signin' ? 'current-password' : 'new-password'}
          bind:value={password}
          oninput={() => filled('password')}
          disabled={submitting}
          describedby={missing.includes('password') ? 'lumi-password-err' : undefined}
        />
        {#if missing.includes('password')}<div class="field-error" id="lumi-password-err" role="alert">{t.login.needPassword}</div>{/if}
      </div>

      {#if consentShown}
          <input
            id="lumi-tos"
            type="text"
            class="ui-input"
            placeholder={t.login.tosPlaceholder}
            aria-label={t.login.tosLabel}
            bind:value={tosVersion}
            disabled={submitting}
          />
          <input
            type="text"
            class="ui-input"
            placeholder={t.login.privacyPlaceholder}
            aria-label={t.login.privacyLabel}
            bind:value={privacyVersion}
            disabled={submitting}
          />
          <label class="consent">
            <input type="checkbox" bind:checked={consentAccepted} disabled={submitting} />
            {t.login.consent}
          </label>
      {/if}

      <label class="remember">
        <input type="checkbox" class="ui-switch" bind:checked={remember} disabled={submitting} />
        <span>
          <span class="remember-title">{t.login.remember}</span>
          <span class="remember-hint">
            {remember ? t.login.rememberOn : t.login.rememberOff}
          </span>
        </span>
      </label>

      {#if auth.lastError}
        <div class="login-error" role="alert">{said}{#if saidCode}{' '}<small class="err-code">{saidCode}</small>{/if}</div>
      {/if}

      <button class="ui-btn primary submit" type="submit" disabled={submitting}>
        {#if submitting}
          {mode === 'signin' ? t.login.signingIn : t.login.creatingAccount}
        {:else if inviteToken && mode === 'signup'}
          {t.login.createAndJoin}
        {:else if inviteToken && mode === 'signin'}
          {t.login.signInAndJoin}
        {:else if mode === 'signin'}
          {t.login.signIn}
        {:else}
          {t.login.createAccount}
        {/if}
      </button>
      {#if oncancel}
        <!-- Pressed, it does not take the focus: that would leave the server field. -->
        <button class="ui-btn ghost cancel" type="button" bind:this={cancelBtn} onmousedown={(e) => e.preventDefault()} onclick={oncancel}>{t.login.cancel}</button>
      {/if}
    </form>
    {#if mode === 'signin' && !inviteToken && SsoButtons.current && (!SERVER_LOCKED || probe?.ok)}
      <SsoButtons.current server={serverInput.trim() === named ? named : ''} {remember} disabled={submitting} find={findsOrg !== null && findsOrg === serverKey} probe={runProbe} onbusy={(b: boolean) => (submitting = b)} />
    {/if}
    {/if}
  </div>
  {#if !embedded}
    <footer class="foot">{t.login.footer}</footer>
  {/if}
</div>

<style>
  .login-view {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100vh;
    min-height: 100dvh;
    padding: var(--sp-6) var(--sp-4);
    background:
      radial-gradient(60rem 30rem at 50% -10%, var(--tint-primary), transparent 70%),
      var(--color-background);
    color: var(--color-text);
    overflow-y: auto;
  }
  .login-view.embedded {
    min-height: 0;
    padding: var(--sp-5);
    background: none;
  }
  .card {
    width: 100%;
    max-width: 360px;
    display: flex;
    flex-direction: column;
    gap: var(--sp-4);
  }
  .head {
    order: -2;
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    margin-bottom: var(--sp-2);
  }
  .brand { font-size: 22px; }
  .brand :global(.mark) { width: 18px; height: 18px; border-radius: 5px; }
  .subtitle {
    color: var(--color-text-dim);
    font-size: var(--text-sm);
  }
  .embedded-title {
    font-size: var(--text-lg);
    font-weight: 600;
  }
  .mode-tabs { align-self: stretch; }
  .mode-tabs button { flex: 1; }
  /* As tall as the tabs it replaces (24 + 4 + 2 px): the form stays put. */
  .closed-note {
    display: flex;
    align-items: center;
    min-height: 30px;
    color: var(--ink-2);
    font-size: var(--text-sm);
  }
  .login-form {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .opt { font-weight: 400; opacity: 0.7; }
  .mono { font-family: var(--font-mono); font-size: var(--text-sm); }
  .server-note {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--color-text-dim);
    font-size: var(--text-xs);
  }
  .server-note .ver { font-family: var(--font-mono); opacity: 0.8; }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-text-dim);
    flex: none;
  }
  .server-note.ok .dot { background: var(--color-primary); }
  .pulse { animation: pulse 1s ease-in-out infinite alternate; }
  @keyframes pulse { to { opacity: 0.3; } }
  .server-warn {
    color: var(--color-warning);
    font-size: var(--text-xs);
  }
  .remember {
    display: flex;
    gap: var(--sp-3);
    align-items: flex-start;
    padding: var(--sp-3);
    border-radius: var(--radius);
    border: 1px solid var(--hairline);
    cursor: pointer;
  }
  .remember .ui-switch { margin-top: 2px; }
  .remember > span { display: flex; flex-direction: column; gap: 2px; }
  .remember-title { font-size: var(--text-sm); font-weight: 500; }
  .remember-hint {
    color: var(--color-text-dim);
    font-size: var(--text-xs);
  }
  .consent {
    display: flex;
    gap: var(--sp-2);
    align-items: center;
    color: var(--color-text-dim);
    font-size: var(--text-sm);
  }
  .submit { height: 36px; margin-top: var(--sp-1); font-size: var(--text-md); }
  @media (hover: none) and (pointer: coarse) {
    /* 16 px: a smaller field makes the phone zoom in. */
    .card :global(.ui-input) { height: 40px; font-size: var(--text-lg); }
    .mode-tabs button { min-height: 40px; }
    .closed-note { min-height: 46px; }
    .submit { height: 44px; }
  }
  .cancel { align-self: center; }
  .login-error {
    color: var(--color-error);
    font-size: var(--text-sm);
  }
  .err-code { margin-left: var(--sp-2); color: var(--ink-3); font-size: var(--text-2xs); }
  .field-error { color: var(--color-error); font-size: var(--text-xs); }
  .for-admin { color: var(--ink-3); font-size: var(--text-xs); }
  .for-admin summary { cursor: pointer; }
  .invite-banner {
    padding: var(--sp-3);
    background: var(--tint-primary);
    border: 1px solid color-mix(in srgb, var(--color-primary) 35%, transparent);
    border-radius: var(--radius);
    font-size: var(--text-sm);
    line-height: 1.5;
  }
  .foot {
    margin-top: var(--sp-6);
    font-size: var(--text-xs);
    color: var(--color-text-dim);
  }
</style>
