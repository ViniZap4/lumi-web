<script lang="ts">
  // Settings → Conta → Segundo fator: one block per signed-in account;
  // each hides itself when its server has no MFA routes (404). Lazy chunk.
  import { accounts } from '../../../lib/accounts.svelte.ts';
  import { books } from '../../../lib/books.svelte.ts';
  import { accountAt } from '../../../lib/fixed-server.ts';
  import { serverLabel } from '../../../lib/serverurl.ts';
  import MfaAccount from './MfaAccount.svelte';

  const usable = $derived(accounts.list.filter((a) => a.status === 'ok'));
</script>

{#each usable as a (a.key)}
  <MfaAccount
    client={accounts.client(a.key)}
    label={usable.length > 1 ? accountAt(a.username, serverLabel(a.server_url)) : undefined}
    onunlocked={() => void books.refreshAccount(a.key, true)}
  />
{/each}
