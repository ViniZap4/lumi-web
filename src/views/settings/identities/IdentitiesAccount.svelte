<script lang="ts">
  // The external sign-ins of one account (SPEC-ENTERPRISE §10.2). A link an administrator made waits here until its owner
  // confirms it (§7.4): the server wants a recent sign-in for that, or the password again. Nothing shows without a link,
  // nor on a server without the routes.
  import { onMount, tick } from 'svelte';
  import { ApiError } from '../../../lib/types.ts';
  import { describe } from '../../../lib/auth-second.ts';
  import { stepUp, type MfaClient } from '../../../lib/mfa/api.ts';
  import StepUpForm from '../../../components/security/StepUpForm.svelte';
  import ts from '../../../lib/i18n/catalog/sso.ts';
  import { fmt, formatDate } from '../../../lib/i18n/core.svelte.ts';

  interface Identity {
    id: string;
    provider: string;
    subject_hint: string;
    linked_at: string;
    pending?: boolean;
  }
  const { client, label }: { client: MfaClient; label?: string } = $props();
  const t = $derived(ts.identities);

  let list = $state.raw<Identity[]>([]);
  let busy = $state(false);
  let error = $state<string | null>(null);
  let notice = $state('');
  let asking = $state<string | null>(null);
  let box: HTMLElement | undefined = $state();

  async function load(): Promise<void> {
    const r = await client.request<unknown>('/api/users/me/identities');
    list = (Array.isArray(r) ? (r as Identity[]) : []).filter((x) => typeof x?.id === 'string' && typeof x.provider === 'string');
  }
  onMount(() => void load().catch(() => {}));

  async function answer(id: string, yes: boolean): Promise<void> {
    if (busy) return;
    busy = true;
    error = null;
    notice = '';
    asking = null;
    const path = `/api/users/me/identities/${encodeURIComponent(id)}`;
    try {
      await (yes ? client.request(`${path}/confirm`, { method: 'POST' }) : client.request(path, { method: 'DELETE' }));
      notice = t.done;
      await load().catch(() => {});
    } catch (e) {
      if (yes && e instanceof ApiError && (e.code === 'reauth_required' || e.status === 428)) asking = id;
      else if (e instanceof ApiError && e.status === 404) {
        error = t.gone;
        await load().catch(() => {});
      } else error = describe(e);
    } finally {
      busy = false;
    }
    await tick();
    // The button that had the focus went away with its answer.
    if (asking === null && document.activeElement === document.body) box?.focus();
  }
</script>

{#if list.length > 0 || notice || error}
  <div class="identities" data-testid="identities" aria-busy={busy} tabindex="-1" role="group" aria-label={t.title} bind:this={box}>
    <h3>{t.title}{label ? ` · ${label}` : ''}</h3>
    {#each list as x (x.id)}
      <div class="row" data-testid={x.pending ? 'identity-pending' : 'identity'}>
        <div class="row-text">
          <span class="row-title">{x.provider}</span>
          <span class="row-desc">{x.subject_hint} · {fmt(t.since, { date: formatDate(x.linked_at, { day: '2-digit', month: 'short', year: 'numeric' }) || x.linked_at })}</span>
          {#if x.pending}<span class="ask">{t.waiting}</span>{/if}
        </div>
        {#if x.pending}
          <span class="row-ctl">
            <button class="ui-btn sm primary" type="button" disabled={busy} onclick={() => answer(x.id, true)}>{ts.second.confirm}</button>
            <button class="ui-btn ghost sm" type="button" disabled={busy} onclick={() => answer(x.id, false)}>{t.refuse}</button>
          </span>
        {/if}
      </div>
      {#if asking === x.id}
        <StepUpForm send={(b) => stepUp(client, b)} ondone={() => void answer(x.id, true)} oncancel={() => (asking = null)} />
      {/if}
    {/each}
    {#if error}<p class="err" role="alert">{error}</p>{/if}
    <p class="row-desc" role="status">{notice}</p>
  </div>
{/if}

<style>
  h3 { font-size: var(--text-md); font-weight: 600; margin: var(--sp-4) 0 var(--sp-2); }
  .identities:focus { outline: none; }
  .ask { color: var(--ink-1); font-size: var(--text-sm); }
  .err { color: var(--color-error); font-size: var(--text-sm); }
  [role='status']:empty { display: none; }
</style>
