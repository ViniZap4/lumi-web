<script lang="ts">
  // Federation: links with other servers, federation invites (replica / mirror / publish) and federated members.
  import { vaultMembers } from '../../lib/vaultmembers.svelte.ts';
  import { federation } from '../../lib/federation.svelte.ts';
  import { federationRowView, waitsForResume } from '../../lib/federation-view.ts';
  import { fmtDate, isFedInviteActive, fedInviteStateLabel, inviteStateText } from './format.ts';
  import { takeFocus } from './focus.ts';
  import MemberRole from './MemberRole.svelte';
  import RowQuestion from './RowQuestion.svelte';
  import RoleSelect from './RoleSelect.svelte';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import { publishConsentText, publishScope } from '../../lib/publish.ts';
  import t from '../../lib/i18n/catalog/syncPanel.ts';
  import FederationResume from './FederationResume.svelte';
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s, ready = true }: { s: VaultSettingsController; ready?: boolean } = $props();

  /** What is still missing for a new federated member, in words. */
  const fedMissing = $derived(!s.fedMemberRoleID ? tb.common.roleFirst : !s.fedMemberKey.trim() ? tb.federation.keyFirst : '');
</script>

<div class="body" role="tabpanel" id="vs-panel-federation" aria-labelledby="vs-tab-federation">
  {#if federation.loading}
    <div class="placeholder">{tb.common.loading}</div>
  {:else if !ready}
    <div class="error">{federation.lastError}</div>
  {:else}
    {#if federation.lastError}<div class="error">{federation.lastError}</div>{/if}
    {#if s.fedRowError}<div class="error" role="alert">{s.fedRowError}</div>{/if}

    <h3>{tb.federation.servers}</h3>
    <p class="hint">{tb.federation.serversHint}</p>
    {#if federation.federations.length === 0}
      <div class="placeholder">{tb.federation.noneServers}</div>
    {:else}
      <ul class="rows">
        {#each federation.federations as f (f.id)}
          {@const fv = federationRowView(f)}
          <li tabindex="-1" class="row" class:inactive={f.status !== 'active'} data-testid="federation-row" id="fed-row-{f.id}">
            <div class="row-main">
              <div class="name addr">{f.peer_url}</div>
              <div class="chips-line">
                <span class="badge fed-{f.role}">{fv.role}</span>
                <span class="badge">{fv.mode}</span>
                <span class="badge state-{f.status}">{fv.status}</span>
              </div>
              {#each fv.lines as line (line)}<div class="meta">{line}</div>{/each}
              <div class="meta">
                {fmt(tb.federation.linked, { date: fmtDate(f.created_at) })}{#if f.revoked_at}{fmt(tb.federation.revokedOn, { date: fmtDate(f.revoked_at) })}{/if}
              </div>
              {#if fv.warning}<div class="error" role="alert" data-testid="erasure-lagging">{fv.warning}</div>{/if}
              {#if s.resumingFederation === f.id && waitsForResume(f)}<FederationResume link={f} onclose={s.closeResume} />{/if}
            </div>
            <div class="row-actions">
              {#if s.canFederate && waitsForResume(f) && s.resumingFederation !== f.id}
                <button class="link" type="button" onclick={() => { s.fedRowError = null; s.resumingFederation = f.id; }}>{t.federation.resumeEllipsis}</button>
              {/if}
              {#if s.canFederate && f.status === 'active'}
                <button
                  class="link danger"
                  type="button"
                  onclick={() => (s.pendingRevokeFederation = f)}
                >{tb.federation.revokeEllipsis}</button>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    <h3 class="fed-section">{tb.federation.invites}</h3>
    {#if !s.canFederate}
      <p class="hint">{@html tb.federation.noPermission}</p>
    {:else}
      <p class="hint">{@html tb.federation.warning}</p>
      <div class="invite-bar">
        <button class="primary" type="button" onclick={s.openFedInviteForm}>{tb.federation.newInvite}</button>
        {#if s.lastFedInviteToken}
          <div class="created-row">
            <input class="select" readonly value={s.lastFedInviteToken} aria-label={tb.federation.token} use:takeFocus={true} onfocus={(e) => e.currentTarget.select()} />
            <button class="link" type="button" onclick={() => s.copyFedToken(s.lastFedInviteToken!)}>
              {Date.now() - s.fedTokenCopiedAt < 2000 ? tb.common.copied : tb.common.copy}
            </button>
          </div>
        {/if}
      </div>
      {#if s.lastFedInviteToken}
        <p class="hint token-once" role="status">{tb.federation.tokenOnce}</p>
      {/if}

      {#if s.fedInviteOpen}
        <form class="create-form" onsubmit={s.submitFedInvite}>
          <label>
            {tb.federation.followerURL}
            <input
              class="input"
              type="url"
              use:takeFocus
              placeholder="https://other-server.example"
              bind:value={s.fedInviteServerHint}
              disabled={s.fedInviteSubmitting}
            />
          </label>
          <fieldset class="fed-mode">
            <legend>{tb.federation.mode}</legend>
            <label class="inline"><input type="radio" name="fed-mode" value="replica" bind:group={s.fedInviteMode} disabled={s.fedInviteSubmitting} /> {tb.federation.replica}</label>
            <label class="inline"><input type="radio" name="fed-mode" value="mirror" bind:group={s.fedInviteMode} disabled={s.fedInviteSubmitting} data-testid="fed-mode-mirror" /> {tb.federation.mirror}</label>
          </fieldset>
          {#if s.fedInviteMode === 'mirror'}
            <fieldset class="fed-publish" data-testid="fed-publish">
              <legend>{tb.federation.publishing}</legend>
              {#if !s.canManageVault}
                <p class="hint">{@html tb.federation.publishNeedsManage}</p>
              {:else}
                <label class="inline"><input type="checkbox" bind:checked={s.fedPublish} disabled={s.fedInviteSubmitting} data-testid="fed-publish-allow" /> {tb.federation.publishAllow}</label>
                {#if s.fedPublish}
                  <label class="inline"><input type="radio" name="fed-scope" value="flagged" bind:group={s.fedPublishScope} /> {tb.federation.scopeFlagged}</label>
                  <label class="inline"><input type="radio" name="fed-scope" value="all" bind:group={s.fedPublishScope} /> {tb.federation.scopeAll}</label>
                  <label class="inline"><input type="radio" name="fed-scope" value="folder" bind:group={s.fedPublishScope} /> {tb.federation.scopeFolder}
                    <input class="input sm" type="text" placeholder="blog/" bind:value={s.fedPublishFolder} disabled={s.fedPublishScope !== 'folder'} aria-label={tb.federation.folderLabel} /></label>
                  <label class="inline"><input type="checkbox" bind:checked={s.fedPublishIndex} data-testid="fed-publish-index" /> {tb.federation.index}</label>
                  <p class="consent-text" data-testid="fed-publish-consent-text">{publishConsentText(publishScope(s.fedPublishScope, s.fedPublishFolder) ?? 'flagged', s.fedPublishIndex)}</p>
                  <label class="inline consent"><input type="checkbox" bind:checked={s.fedPublishConsent} data-testid="fed-publish-consent" /> {tb.federation.consent}</label>
                {/if}
              {/if}
            </fieldset>
          {/if}
          <label>
            {tb.federation.expiresOptional}
            <input
              class="input"
              type="datetime-local"
              bind:value={s.fedInviteExpiresAt}
              disabled={s.fedInviteSubmitting}
            />
          </label>
          {#if s.fedInviteError}<div class="error">{s.fedInviteError}</div>{/if}
          <div class="form-actions">
            <button
              class="primary"
              type="submit"
              disabled={s.fedInviteSubmitting}
              aria-disabled={!s.fedInviteMode}
              aria-describedby={s.fedInviteMode ? undefined : 'vs-fedinvite-why'}
            >
              {s.fedInviteSubmitting ? '…' : tb.federation.create}
            </button>
            <button class="link" type="button" onclick={s.closeFedInviteForm} disabled={s.fedInviteSubmitting}>
              {tb.common.cancel}
            </button>
          </div>
          {#if !s.fedInviteMode}<p class="why" id="vs-fedinvite-why">{tb.federation.modeFirst}</p>{/if}
        </form>
      {/if}

      {#if federation.invites.length === 0}
        <div class="placeholder">{tb.federation.noneInvites}</div>
      {:else}
        <ul class="rows">
          {#each federation.invites as inv (inv.token)}
            {@const asking = s.pendingRevokeFedInvite?.token === inv.token && isFedInviteActive(inv)}
            <li tabindex="-1" class="row" class:asking class:inactive={!isFedInviteActive(inv)} data-testid="fed-invite-row">
              <div class="row-main">
                <div class="name">
                  <span class="badge state-{fedInviteStateLabel(inv)}">{inviteStateText(fedInviteStateLabel(inv))}</span>
                  {inv.server_url_hint || tb.federation.anyServer}
                </div>
                <div class="meta">
                  {fmt(tb.federation.inviteMeta, { created: fmtDate(inv.created_at), expires: fmtDate(inv.expires_at) })}
                </div>
              </div>
              <div class="row-actions">
                {#if asking}
                  <RowQuestion text={tb.invites.revokeAsk} yes={tb.common.revokeYes} busy={s.sending} onyes={() => void s.confirmRevokeFedInvite()} onno={() => (s.pendingRevokeFedInvite = null)} />
                {:else if isFedInviteActive(inv)}
                  <button class="link danger" type="button" onclick={() => { if (!s.sending) s.pendingRevokeFedInvite = inv; }}>{tb.common.revoke}</button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}

    <h3 class="fed-section">{tb.federation.members}</h3>
    <p class="hint">{tb.federation.membersHint}</p>
    {#if s.canManageMembers}
      <form class="create-form" onsubmit={s.submitFedMember}>
        <div class="form-row two">
          <label>
            {tb.federation.memberKey}
            <input
              class="input"
              type="text"
              placeholder="username@https://server"
              bind:value={s.fedMemberKey}
              disabled={s.fedMemberSubmitting}
            />
          </label>
          <label>
            {tb.common.role}
            <RoleSelect bind:value={s.fedMemberRoleID} roles={vaultMembers.roles} disabled={s.fedMemberSubmitting} />
          </label>
        </div>
        {#if s.fedMemberError}<div class="error">{s.fedMemberError}</div>{/if}
        <div class="form-actions">
          <button
            class="primary"
            type="submit"
            disabled={s.fedMemberSubmitting}
            aria-disabled={!!fedMissing}
            aria-describedby={fedMissing ? 'vs-fed-why' : undefined}
          >{s.fedMemberSubmitting ? '…' : tb.federation.addMember}</button>
        </div>
        {#if fedMissing}<p class="why" id="vs-fed-why">{fedMissing}</p>{/if}
      </form>
    {/if}
    {#if federation.members.length === 0}
      <div class="placeholder">{tb.federation.noneMembers}</div>
    {:else}
      <ul class="rows">
        {#each federation.members as m (m.member_key)}
          <li tabindex="-1" class="row" class:asking={s.heldRole?.key === m.member_key}>
            <div class="row-main">
              <div class="name">{m.member_key}</div>
              <div class="meta">{fmt(tb.federation.joined, { date: fmtDate(m.joined_at) })}</div>
            </div>
            <div class="row-actions">
              {#if s.canManageMembers && vaultMembers.roles.length > 0}
                <MemberRole {s} id={m.member_key} name={m.member_key} role={m.role_id} roleName={m.role_name} onconfirm={() => s.confirmFedMemberRole(m)} />
                {#if s.heldRole?.key !== m.member_key}
                <button
                  class="link danger"
                  type="button"
                  onclick={() => (s.pendingRemoveFedMember = m)}
                >{tb.common.remove}</button>
                {/if}
              {:else}
                <span class="role-readonly">{m.role_name}</span>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>
