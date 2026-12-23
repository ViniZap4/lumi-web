<script lang="ts">
  // The role of someone who already has one: the choice is held and the row
  // asks. No key press changes what a person may do by itself.
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  interface Props {
    s: VaultSettingsController;
    /** The person, unique in the page: user id or member key. */
    id: string;
    name: string;
    role: string;
    roleName: string;
    onconfirm: () => void;
  }
  const { s, id, name, role, roleName, onconfirm }: Props = $props();
  const held = $derived(s.heldRole?.key === id ? s.heldRole : null);
</script>

<select class="select" value={s.roleShown(id, role)} disabled={s.roleSending} onchange={(e) => s.holdRole(id, name, role, roleName, e)} aria-label={tb.common.role}>
  {#each vaultMembers.roles as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
</select>
{#if held}
  <div class="question">
  <span class="ask" role="status" data-testid="role-ask">{fmt(tb.members.roleAsk, { name, from: held.from, to: held.to.name })}</span>
  <span class="answers">
    <button type="button" class="ui-btn ghost sm" disabled={s.roleSending} onclick={() => (s.heldRole = null)}>{tb.common.cancel}</button>
    <button type="button" class="ui-btn sm" data-testid="role-yes" disabled={s.roleSending} onclick={onconfirm}>{tb.members.roleYes}</button>
  </span>
  </div>
{/if}
