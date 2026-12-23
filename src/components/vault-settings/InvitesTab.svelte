<script lang="ts">
  // Invites: active and past invite links, and the create form.
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
  import { fmtDate, fmtMoment, isInviteActive, inviteStateLabel, inviteStateText } from './format.ts';
  import { takeFocus } from './focus.ts';
  import RowQuestion from './RowQuestion.svelte';
  import RoleSelect from './RoleSelect.svelte';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s, embedded = false }: { s: VaultSettingsController; embedded?: boolean } = $props();
</script>

<div class={embedded ? 'embedded' : 'body'}>
  {#if !s.canInvite}
    <div class="placeholder">{tb.invites.noPermission}</div>
  {:else}
    <div class="invite-bar">
      <button class="primary" type="button" onclick={s.openCreateForm}>{tb.invites.new}</button>
      {#if s.lastCreatedURL}
        <div class="created-row">
          <input class="select" readonly value={s.lastCreatedURL} aria-label={tb.invites.link} data-testid="invite-link" use:takeFocus={true} onfocus={(e) => e.currentTarget.select()} />
          <button class="link" type="button" onclick={() => s.copyURL(s.lastCreatedURL!)}>
            {Date.now() - s.copiedAt < 2000 ? tb.common.copied : tb.invites.copyLink}
          </button>
        </div>
      {/if}
    </div>
    <p class="hint made" aria-live="polite">{s.lastCreatedURL ? tb.invites.made : ''}</p>

    {#if s.createOpen}
      <form class="create-form" onsubmit={s.submitInvite}>
        <div class="form-row">
          <label>
            {tb.common.role}
            <RoleSelect autofocus bind:value={s.inviteRoleID} roles={vaultMembers.roles} disabled={s.inviteSubmitting} />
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
          <!-- Without a role it stays reachable, so the reason is heard; the handler sends nothing. -->
          <button
            class="primary"
            type="submit"
            disabled={s.inviteSubmitting}
            aria-disabled={!s.inviteRoleID}
            aria-describedby={s.inviteRoleID ? undefined : 'vs-invite-why'}
          >
            {s.inviteSubmitting ? '…' : tb.invites.create}
          </button>
          <button class="link" type="button" onclick={s.closeCreateForm} disabled={s.inviteSubmitting}>
            {tb.common.cancel}
          </button>
        </div>
        {#if !s.inviteRoleID}<p class="why" id="vs-invite-why">{tb.common.roleFirst}</p>{/if}
      </form>
    {/if}

    {#if s.rowError}<div class="error">{s.rowError}</div>{/if}

    {#if vaultMembers.invites.length === 0}
      <div class="placeholder">{tb.invites.none}</div>
    {:else}
      <ul class="rows">
        {#each vaultMembers.invites as inv (inv.token)}
          {@const asking = s.pendingRevokeInvite?.token === inv.token && isInviteActive(inv)}
          <li tabindex="-1" class="row" class:asking class:inactive={!isInviteActive(inv)} data-testid="invite-row">
            <div class="row-main">
              <div class="name">
                <span class="badge state-{inviteStateLabel(inv)}">{inviteStateText(inviteStateLabel(inv))}</span>
                {inv.email_hint || tb.invites.noEmail}
              </div>
              <div class="meta" title={fmt(tb.invites.meta, { used: inv.use_count, max: inv.max_uses, expires: fmtMoment(inv.expires_at), created: fmtMoment(inv.created_at) })}>
                {fmt(tb.invites.meta, { used: inv.use_count, max: inv.max_uses, expires: fmtDate(inv.expires_at), created: fmtDate(inv.created_at) })}
              </div>
            </div>
            <div class="row-actions">
              {#if asking}
                <RowQuestion text={tb.invites.revokeAsk} yes={tb.common.revokeYes} busy={s.sending} onyes={() => void s.confirmRevokeInvite()} onno={() => (s.pendingRevokeInvite = null)} />
              {:else if isInviteActive(inv)}
                <button class="link danger" type="button" onclick={() => { if (!s.sending) s.pendingRevokeInvite = inv; }}>{tb.common.revoke}</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>
