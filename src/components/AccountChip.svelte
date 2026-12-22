<script lang="ts">
  // The current account, `@user server`, next to the book (top bar and
  // Início). A click opens the account switcher, like `Space u`.
  import { accounts } from '../lib/accounts.svelte.ts';
  import { books } from '../lib/books.svelte.ts';
  import { offline } from '../lib/offline.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import { serverLabel } from '../lib/serverurl.ts';
  import { SERVER_LOCKED, accountAt } from '../lib/fixed-server.ts';
  import { fmt } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/accountSwitch.ts';

  const a = $derived(accounts.get(books.activeAccountKey() ?? ''));
  const unsent = $derived(accounts.list.some((x) => offline.hasUnsent(x)));
  const expired = $derived(a?.status === 'needs_login');
  const label = $derived(
    a ? [fmt(t.chip, { account: accountAt('@' + a.username, serverLabel(a.server_url), ' ') }), expired && t.chipExpired, unsent && t.unsent].filter(Boolean).join(' · ') : '',
  );
</script>

{#if a}
  <button class="acct" class:expired type="button" onclick={() => (uiState.accountSwitcher = true)} title={label} aria-label={label} aria-haspopup="dialog" aria-expanded={uiState.accountSwitcher} data-testid="account-chip">
    <span class="who"><span class="user">@{a.username}</span>{#if !SERVER_LOCKED}<span class="server">{serverLabel(a.server_url)}</span>{/if}</span>
    {#if unsent}<span class="mark" data-testid="account-unsent" aria-hidden="true"></span>{/if}
    <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>
{/if}

<style>
  .acct {
    flex: 0 1 auto; min-width: 0; max-width: 260px; height: 28px; display: inline-flex; align-items: center; gap: 6px; padding: 0 8px;
    border: 1px solid transparent; border-radius: var(--radius); background: transparent; color: var(--ink-3); font: inherit; font-size: var(--text-xs); cursor: pointer;
    transition: background var(--dur-tap) var(--ease);
  }
  .acct:hover, .acct[aria-expanded='true'] { background: var(--tint-hover); }
  .acct.expired { border-color: var(--color-warning); }
  .who { display: flex; gap: 6px; min-width: 0; }
  .user { color: var(--ink-2); font-weight: 550; }
  .user, .server { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .mark { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--color-warning); }
  svg { flex: none; }
  @media (max-width: 720px) {
    .acct { max-width: 38vw; padding: 0 4px; }
    .who { flex-direction: column; gap: 0; line-height: 1.15; text-align: left; }
    .server { font-size: var(--text-2xs); }
  }
</style>
