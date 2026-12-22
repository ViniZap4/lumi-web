<script lang="ts">
  // The question before a link paused by `org_changed` resumes, under its
  // row: who on the other server reads this book, and that the limits of
  // the organization it left are gone (SPEC-ENTERPRISE §22.7).
  import { onMount } from 'svelte';
  import { federation } from '../../lib/federation.svelte.ts';
  import { peopleOfPeer } from '../../lib/federation-view.ts';
  import { ApiError, type Federation } from '../../lib/types.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/syncPanel.ts';
  import { stepUp as stepUpReq } from '../../lib/enterprise-api.ts';
  import { describe } from '../../lib/auth-second.ts';
  import StepUpForm from '../security/StepUpForm.svelte';
  import { fedErrorText } from './format.ts';

  /** `onclose(error)`: closed, with what went wrong, if anything did. */
  const { link, onclose }: { link: Federation; onclose: (error: string | null) => void } = $props();
  const people = $derived(peopleOfPeer(link, federation.members));
  const vaultID = $derived(federation.vaultID);
  let busy = $state(false);
  /** The server wants the password again first (428, §13.4). */
  let stepUp = $state(false);
  let text = $state<HTMLElement | null>(null);
  onMount(() => text?.focus());

  async function resume(again = false): Promise<void> {
    if (busy) return;
    busy = true;
    stepUp = false;
    try {
      await federation.resumeFederation(link.id);
      onclose(null);
    } catch (e) {
      // Asked once: a server that still says so after it is an error.
      if (!again && e instanceof ApiError && e.status === 428) {
        busy = false;
        stepUp = true;
        return;
      }
      onclose(e instanceof ApiError && e.code === 'conflict' ? t.federation.resumeGone : e instanceof ApiError && e.status === 428 ? describe(e) : fedErrorText(e));
    }
  }
</script>

<div class="resume" role="group" aria-label={t.federation.resumeTitle} data-testid="fed-resume">
  <p tabindex="-1" bind:this={text}><strong>{t.federation.resumeTitle}</strong> {t.federation.resumeLimits}</p>
  {#if people.length > 0}
    <p>{fmt(t.federation.resumePeople, { url: link.peer_url })}</p>
    <ul>
      {#each people as m (m.member_key)}<li>{m.member_key} <span class="role">{m.role_name}</span></li>{/each}
    </ul>
  {:else}
    <p>{fmt(t.federation.resumeNobody, { url: link.peer_url })}</p>
  {/if}
  {#if stepUp && vaultID}
    <StepUpForm send={(b) => stepUpReq(vaultID, b)} ondone={() => void resume(true)} oncancel={() => onclose(null)} />
  {:else}
    <div class="form-actions">
      <button class="primary" type="button" aria-disabled={busy} onclick={() => void resume()}>{busy ? '…' : t.federation.resume}</button>
      <button class="link" type="button" onclick={() => onclose(null)}>{t.join.cancel}</button>
    </div>
  {/if}
</div>

<style>
  .resume { display: flex; flex-direction: column; gap: var(--sp-2); margin-top: var(--sp-2); font-size: var(--text-sm); }
  .resume p { margin: 0; }
  .resume p:focus { outline: none; box-shadow: 0 0 0 2px var(--ring); border-radius: 4px; }
  ul { margin: 0; padding-left: 1.2em; max-height: 12em; overflow: auto; }
  li { overflow-wrap: anywhere; }
  .role { color: var(--ink-3); }
</style>
