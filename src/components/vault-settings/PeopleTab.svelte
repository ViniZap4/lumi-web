<script lang="ts">
  // Pessoas (SPEC-LIVROS-SERVIDORES §4): members with role chip and since-when,
  // role change (select), inline remove confirm, invite links, owner transfer.
  import { auth } from '../../lib/auth.svelte.ts';
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
  import { fmtDate, fmtMoment } from './format.ts';
  import { takeFocus } from './focus.ts';
  import InvitesTab from './InvitesTab.svelte';
  import { lazyComponent } from '../../views/vault/lazy.svelte.ts';
  // SPEC-ENTERPRISE §6.1: lazy, off the settings chunk.
  const GroupGrants = lazyComponent(() => import('./GroupGrants.svelte'));
  import { vaults } from '../../lib/vaults.svelte.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
</script>

<div class="body" role="tabpanel" id="vs-panel-people" aria-labelledby="vs-tab-people">
  {#if s.rowError}<div class="error">{s.rowError}</div>{/if}
  {#if vaultMembers.members.length === 0 && !vaultMembers.loading}
    <div class="placeholder">{tb.members.none}</div>
  {:else}
    <ul class="rows">
      {#each vaultMembers.members as m (m.user_id)}
        <li tabindex="-1" class="row" data-testid="person-row" class:asking={s.pendingRemove?.user_id === m.user_id} class:self={m.user_id === auth.user?.id}>
          <div class="row-main">
            <div class="name">
              {m.display_name || m.username}
              {#if m.user_id === s.ownerID}<span class="badge owner">{tb.members.owner}</span>{/if}
              {#if m.user_id === auth.user?.id}<span class="badge">{tb.members.you}</span>{/if}
            </div>
            <div class="meta" title={fmt(tb.members.joined, { user: m.username, date: fmtMoment(m.joined_at) })}>{fmt(tb.members.joined, { user: m.username, date: fmtDate(m.joined_at) })}</div>
          </div>
          <div class="row-actions">
            {#if m.user_id === s.ownerID}
              <!-- Owner row: no role-change, no remove. The server
                   would 409 owner_protected anyway; explain instead. -->
              <span
                class="role-readonly"
                title={tb.members.ownerTitle}
              >{fmt(tb.members.protected, { role: m.role_name })}</span>
            {:else}
              {@const leaving = s.pendingRemove?.user_id === m.user_id}
              {#if leaving}
                <!-- The question takes the place of the controls: the whole name fits. -->
              {:else if s.canManageMembers && vaultMembers.roles.length > 0}
                <select
                  class="select"
                  value={m.role_id}
                  onchange={(e) => s.onChangeRole(m, e)}
                  aria-label={tb.common.role}
                >
                  {#each vaultMembers.roles as r (r.id)}
                    <option value={r.id}>{r.name}</option>
                  {/each}
                </select>
              {:else}
                <span class="role-readonly" data-testid="role-chip">{m.role_name}</span>
              {/if}
              {#if s.canManageMembers && m.user_id !== auth.user?.id}
                {#if leaving}
                  <span class="ask" role="alert">{fmt(tb.members.removeAsk, { name: m.display_name || m.username })}</span>
                  <button
                    type="button"
                    class="link danger"
                    data-testid="remove-yes"
                    onclick={s.confirmRemove}
                  >{tb.members.removeYes}</button>
                  <button type="button" class="link" use:takeFocus onclick={() => (s.pendingRemove = null)}>{tb.common.cancel}</button>
                {:else}
                  <button
                    type="button"
                    class="link danger"
                    onclick={() => (s.pendingRemove = m)}
                  >{tb.common.remove}</button>
                {/if}
              {/if}
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  {#if !s.canManageMembers}<p class="hint">{tb.members.noManage}</p>{/if}

  {#if vaults.selectedID && GroupGrants.current}
    {#key vaults.selectedID}<GroupGrants.current vaultID={vaults.selectedID} canManage={s.canManageMembers} roles={vaultMembers.roles} />{/key}
  {/if}

  <h3>{tb.members.inviteTitle}</h3>
  <InvitesTab {s} embedded />

  {#if s.iAmOwner}
    <div class="owner-zone">
      <h3>{tb.members.transfer.title}</h3>
      <p class="hint">{tb.members.transfer.hint}</p>
      {#if s.transferCandidates.length === 0}
        <p class="hint">{tb.members.transfer.noCandidates}</p>
      {:else}
        <div class="form-actions">
          <select
            class="select"
            bind:value={s.transferTargetID}
            disabled={s.transferSubmitting}
            aria-label={tb.members.transfer.newOwner}
          >
            <option value="" disabled>{tb.members.transfer.pick}</option>
            {#each s.transferCandidates as m (m.user_id)}
              <option value={m.user_id}>{m.display_name || m.username} (@{m.username})</option>
            {/each}
          </select>
          <button
            class="primary danger"
            type="button"
            disabled={s.transferSubmitting || !s.transferTargetID}
            onclick={s.openTransferConfirm}
          >{tb.members.transfer.action}</button>
        </div>
      {/if}
      {#if s.transferError}<div class="error">{s.transferError}</div>{/if}
    </div>
  {/if}
</div>
