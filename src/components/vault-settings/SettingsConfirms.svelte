<script lang="ts">
  // The confirm dialogs layered over the settings modal.
  import type { VaultSettingsController } from './settings.svelte.ts';

  const { s, onkey }: { s: VaultSettingsController; onkey: (e: KeyboardEvent) => void } = $props();
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
</script>

{#if s.pendingDeleteRole}
<div
  class="overlay nested"
  role="presentation"
  onclick={() => (s.pendingDeleteRole = null)}
  onkeydown={(e) => { if (e.key === 'Escape') s.pendingDeleteRole = null; }}
>
  <div
    class="panel small"
    role="alertdialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={onkey}
  >
    <h2>{fmt(tb.confirms.deleteRole, { name: s.pendingDeleteRole.name })}</h2>
    <p class="hint">{tb.confirms.deleteRoleHint}</p>
    <div class="form-actions">
      <button class="primary danger" type="button" onclick={s.confirmDeleteRole}>{tb.confirms.delete}</button>
      <button class="link" type="button" onclick={() => (s.pendingDeleteRole = null)}>{tb.common.cancel}</button>
    </div>
  </div>
</div>
{/if}

{#if s.pendingTransfer}
<div
  class="overlay nested"
  role="presentation"
  onclick={() => (s.pendingTransfer = null)}
  onkeydown={(e) => { if (e.key === 'Escape') s.pendingTransfer = null; }}
>
  <div
    class="panel small"
    role="alertdialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={onkey}
  >
    <h2>{fmt(tb.confirms.transferTitle, { name: s.pendingTransfer.display_name || s.pendingTransfer.username })}</h2>
    <p class="hint">{fmt(tb.confirms.transferHint, { user: s.pendingTransfer.username })}</p>
    <div class="form-actions">
      <button
        class="primary danger"
        type="button"
        disabled={s.transferSubmitting}
        onclick={s.confirmTransfer}
      >{s.transferSubmitting ? '…' : tb.confirms.transfer}</button>
      <button
        class="link"
        type="button"
        disabled={s.transferSubmitting}
        onclick={() => (s.pendingTransfer = null)}
      >{tb.common.cancel}</button>
    </div>
  </div>
</div>
{/if}

{#if s.pendingRevokeFederation}
<div
  class="overlay nested"
  role="presentation"
  onclick={() => (s.pendingRevokeFederation = null)}
  onkeydown={(e) => { if (e.key === 'Escape') s.pendingRevokeFederation = null; }}
>
  <div
    class="panel small"
    role="alertdialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={onkey}
  >
    <h2>{fmt(tb.confirms.revokeFedTitle, { url: s.pendingRevokeFederation.peer_url })}</h2>
    <p class="hint">{@html tb.confirms.revokeFedHint}</p>
    <div class="form-actions">
      <button
        class="primary danger"
        type="button"
        disabled={s.fedRevokeSubmitting}
        onclick={s.confirmRevokeFederation}
      >{s.fedRevokeSubmitting ? '…' : tb.confirms.revokeFed}</button>
      <button
        class="link"
        type="button"
        disabled={s.fedRevokeSubmitting}
        onclick={() => (s.pendingRevokeFederation = null)}
      >{tb.common.cancel}</button>
    </div>
  </div>
</div>
{/if}

{#if s.pendingRemoveFedMember}
<div
  class="overlay nested"
  role="presentation"
  onclick={() => (s.pendingRemoveFedMember = null)}
  onkeydown={(e) => { if (e.key === 'Escape') s.pendingRemoveFedMember = null; }}
>
  <div
    class="panel small"
    role="alertdialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={onkey}
  >
    <h2>{fmt(tb.confirms.removeTitle, { name: s.pendingRemoveFedMember.member_key })}</h2>
    <p class="hint">{tb.confirms.removeFedHint}</p>
    <div class="form-actions">
      <button class="primary danger" type="button" onclick={s.confirmRemoveFedMember}>{tb.common.remove}</button>
      <button class="link" type="button" onclick={() => (s.pendingRemoveFedMember = null)}>{tb.common.cancel}</button>
    </div>
  </div>
</div>
{/if}

{#if s.pendingRemove}
<div
  class="overlay nested"
  role="presentation"
  onclick={() => (s.pendingRemove = null)}
  onkeydown={(e) => { if (e.key === 'Escape') s.pendingRemove = null; }}
>
  <div
    class="panel small"
    role="alertdialog"
    aria-modal="true"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={onkey}
  >
    <h2>{fmt(tb.confirms.removeTitle, { name: s.pendingRemove.display_name || s.pendingRemove.username })}</h2>
    <p class="hint">{tb.confirms.removeHint}</p>
    <div class="form-actions">
      <button class="primary danger" type="button" onclick={s.confirmRemove}>{tb.common.remove}</button>
      <button class="link" type="button" onclick={() => (s.pendingRemove = null)}>{tb.common.cancel}</button>
    </div>
  </div>
</div>
{/if}
