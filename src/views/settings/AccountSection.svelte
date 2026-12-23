<script lang="ts">
  // Settings → Account: the accounts on this device and sign-in.
  import { accounts } from '../../lib/accounts.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { uiState } from '../../lib/uistate.svelte.ts';
  import { serverLabel } from '../../lib/serverurl.ts';
  import { SERVER_LOCKED, accountAt } from '../../lib/fixed-server.ts';
  import { plural } from '../../lib/i18n/core.svelte.ts';
  import tf from '../../lib/i18n/catalog/fixedServer.ts';
  import type { ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';
  import { lazyComponent } from '../vault/lazy.svelte.ts';
  // Segundo fator (SPEC-ENTERPRISE §13): its own chunk, hidden per
  // account when the server answers 404 on the MFA routes.
  const MfaSection = lazyComponent(() => import('./mfa/MfaSection.svelte'));

  // Logins externos (§10.2): also hidden where the server has none.
  const IdentitiesSection = lazyComponent(() => import('./identities/IdentitiesSection.svelte'));

  const { show }: { show: ShowRow } = $props();
  const close = () => uiState.closeSettings();
</script>

<section class="group" aria-labelledby="sec-account">
  <h2 id="sec-account">{t.account.title}</h2>
  {#if show('accounts')}
    <ul class="accounts">
      {#each accounts.list as a (a.key)}
        <li>
          <span class="avatar" aria-hidden="true">{(a.display_name || a.username).slice(0, 1).toUpperCase()}</span>
          <span class="acct-main">
            <span class="acct-name">{a.display_name || a.username}</span>
            <span class="row-desc">{accountAt(a.username, serverLabel(a.server_url))}{a.remember ? t.account.remembered : t.account.tabOnly}</span>
          </span>
          {#if a.status === 'needs_login'}
            <button class="ui-btn sm" type="button" onclick={() => uiState.openSignIn(a.server_url, a.username)}>{t.account.signIn}</button>
          {:else}
            <span class="value ok">{t.account.signedIn}</span>
          {/if}
        </li>
      {/each}
    </ul>
    {#if SERVER_LOCKED && accounts.held.length}<p class="row-desc" data-testid="accounts-held">{plural(tf.held, accounts.held.length)}</p>{/if}
    <div class="row">
      <div class="row-text"><span class="row-title">{t.account.books.title}</span><span class="row-desc">{t.account.books.desc}</span></div>
      <span class="row-ctl">
        <button class="ui-btn sm" type="button" onclick={() => uiState.openAddServer()}>{t.account.books.addServer}</button>
        <button class="ui-btn sm" type="button" onclick={() => { close(); books.openPicker(); }}>{t.account.books.openBooks}</button>
      </span>
    </div>
    {#if MfaSection.current}<MfaSection.current />{/if}
    {#if IdentitiesSection.current}<IdentitiesSection.current />{/if}
  {/if}
</section>
