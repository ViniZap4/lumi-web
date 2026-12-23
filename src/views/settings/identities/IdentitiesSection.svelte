<script lang="ts">
  // Settings → Conta → Logins externos: one block per signed-in account; each hides itself when there is nothing to show.
  import { accounts } from '../../../lib/accounts.svelte.ts';
  import { accountAt } from '../../../lib/fixed-server.ts';
  import { serverLabel } from '../../../lib/serverurl.ts';
  import IdentitiesAccount from './IdentitiesAccount.svelte';

  const usable = $derived(accounts.list.filter((a) => a.status === 'ok'));
</script>

{#each usable as a (a.key)}
  <IdentitiesAccount client={accounts.client(a.key)} label={usable.length > 1 ? accountAt(a.username, serverLabel(a.server_url)) : undefined} />
{/each}
