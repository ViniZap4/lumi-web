<script lang="ts">
  // Invites: active and past invite links, and the create form.
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
  import { fmtDate, isInviteActive, inviteStateLabel, inviteStateText } from './format.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s }: { s: VaultSettingsController } = $props();
</script>

<div class="body" role="tabpanel" id="vs-panel-invites" aria-labelledby="vs-tab-invites">
  {#if !s.canInvite}
    <div class="placeholder">{tb.invites.noPermission}</div>
  {:else}
    <div class="invite-bar">
      <button class="primary" type="button" onclick={s.openCreateForm}>{tb.invites.new}</button>
      {#if s.lastCreatedURL}
        <div class="created-row">
          <input class="select" readonly value={s.lastCreatedURL} />
          <button class="link" type="button" onclick={() => s.copyURL(s.lastCreatedURL!)}>
            {Date.now() - s.copiedAt < 2000 ? tb.common.copied : tb.common.copy}
          </button>
        </div>
      {/if}
    </div>

    {#if s.createOpen}
      <form class="create-form" onsubmit={s.submitInvite}>
        <div class="form-row">
          <label>
            {tb.common.role}
            <select class="select" bind:value={s.inviteRoleID} disabled={s.inviteSubmitting}>
              {#each vaultMembers.roles as r (r.id)}
                <option value={r.id}>{r.name}</option>
              {/each}
            </select>
          </label>
          <label>
            {tb.invites.maxUses}
            <input
              class="input"
              type="number"
              min="1"
              max="1000"
              bind:value={s.inviteMaxUses}
              disabled={s.inviteSubmitting}
            />
          </label>
          <label>
            {tb.invites.expiresAt}
            <input
              class="input"
              type="datetime-local"
              bind:value={s.inviteExpiresAt}
              disabled={s.inviteSubmitting}
            />
          </label>
        </div>
        <label>
          {tb.invites.emailHint}
          <input
            class="input"
            type="text"
            placeholder="alice@example.com"
            bind:value={s.inviteEmailHint}
            disabled={s.inviteSubmitting}
          />
        </label>
        {#if s.inviteError}<div class="error">{s.inviteError}</div>{/if}
        <div class="form-actions">
          <button class="primary" type="submit" disabled={s.inviteSubmitting || !s.inviteRoleID}>
            {s.inviteSubmitting ? '…' : tb.invites.create}
          </button>
          <button class="link" type="button" onclick={s.closeCreateForm} disabled={s.inviteSubmitting}>
            {tb.common.cancel}
          </button>
        </div>
      </form>
    {/if}

    {#if s.rowError}<div class="error">{s.rowError}</div>{/if}

    {#if vaultMembers.invites.length === 0}
      <div class="placeholder">{tb.invites.none}</div>
    {:else}
      <ul class="rows">
        {#each vaultMembers.invites as inv (inv.token)}
          <li tabindex="-1" class="row" class:inactive={!isInviteActive(inv)}>
            <div class="row-main">
              <div class="name">
                <span class="badge state-{inviteStateLabel(inv)}">{inviteStateText(inviteStateLabel(inv))}</span>
                {inv.email_hint || tb.invites.noEmail}
              </div>
              <div class="meta">
                {fmt(tb.invites.meta, { used: inv.use_count, max: inv.max_uses, expires: fmtDate(inv.expires_at), created: fmtDate(inv.created_at) })}
              </div>
            </div>
            <div class="row-actions">
              {#if isInviteActive(inv)}
                <button class="link danger" type="button" onclick={() => s.onRevoke(inv)}>{tb.common.revoke}</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>
