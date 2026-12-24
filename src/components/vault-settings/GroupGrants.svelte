<script lang="ts">
  // Groups in Pessoas (SPEC-ENTERPRISE §6.1): the book's group and
  // organization grants, with add and remove for members.manage. Shown
  // only when the server answers GET /grants (an organization exists);
  // any error hides the section, so servers without one look unchanged.
  // A 428 step_up_required asks the password inline (§13.4) and retries.
  import { onMount } from 'svelte';
  import { deleteGrant, listGrants, listGroups, putGrant, stepUp as stepUpReq } from '../../lib/enterprise-api.ts';
  import { ApiError, type BookGrant, type OrgGroup, type RemoteRole } from '../../lib/types.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import { isNoAnswer } from '../../lib/api.ts';
  import { codeMessage } from '../../lib/error-message.ts';
  import { MASKED_GROUP } from './format.ts';
  import { takeFocus } from './focus.ts';
  import RoleSelect from './RoleSelect.svelte';
  import StepUpForm from '../security/StepUpForm.svelte';

  interface Props {
    vaultID: string;
    canManage: boolean;
    roles: RemoteRole[];
  }
  const { vaultID, canManage, roles }: Props = $props();

  let grants = $state<BookGrant[] | null>(null);
  let groups = $state<OrgGroup[]>([]);
  let pickGroup = $state('');
  let pickRole = $state('');
  let pendingRemove = $state<BookGrant | null>(null);
  let error = $state<string | null>(null);
  let busy = $state(false);
  /** The action waiting for a fresh step-up. */
  let stepUp = $state<{ retry: () => Promise<void> } | null>(null);

  const visible = $derived(grants !== null && (grants.length > 0 || (canManage && groups.length > 0)));
  /** A former organization's grant does not stand for the book's own. */
  const hasOrg = $derived(!!grants?.some((g) => g.subject_kind === 'org' && !g.other_org));
  const available = $derived(groups.filter((g) => !grants?.some((x) => x.subject_kind === 'group' && x.subject_id === g.id)));

  /** Only the last list asked for counts. */
  let asks = 0;
  async function load(): Promise<void> {
    const at = ++asks;
    try {
      const now = await listGrants(vaultID);
      if (at !== asks) return;
      grants = now;
    } catch {
      return; // no organization (or no access): hidden; a list already here stays
    }
    if (!canManage) return;
    try {
      const now = await listGroups(vaultID);
      if (at === asks) groups = now;
    } catch {
      if (at === asks) groups = [];
    }
  }
  onMount(() => void load());
  // No role until the person picks one; one that is not this book's goes
  // back to none, never to another.
  $effect(() => {
    if (!roles.some((r) => r.id === pickRole)) pickRole = '';
  });

  /** A server admin gets the real name of another organization's group:
   *  the name, and the mark beside it. */
  const named = (g: BookGrant): boolean => g.subject_kind === 'group' && !!g.other_org && !!g.subject_id && !!g.group?.name;

  function nameOf(g: BookGrant): string {
    if (g.subject_kind === 'org') return g.other_org ? tb.groups.foreignOrg : tb.groups.org;
    if (named(g)) return g.group!.name;
    // `other_org` says it; a server without the field only gives a masked
    // group no id and a fixed pt-BR name (§22.2 rule 1).
    if (g.other_org || (g.subject_kind === 'group' && !g.subject_id && g.group?.name === MASKED_GROUP)) return tb.groups.foreignGroup;
    if (g.subject_kind === 'group' && !g.subject_id) return tb.groups.otherGroup;
    return g.group?.name || tb.groups.otherGroup;
  }

  async function run(action: () => Promise<void>): Promise<void> {
    if (busy) return;
    error = null;
    busy = true;
    asks++;
    try {
      await action();
      void load();
    } catch (e) {
      if (isNoAnswer(e)) void load();
      if (e instanceof ApiError && e.status === 428) {
        stepUp = { retry: () => run(action) };
      } else {
        error = (e instanceof ApiError && (codeMessage(e) ?? e.detail)) || tb.groups.error;
      }
    } finally {
      busy = false;
      pendingRemove = null;
    }
  }

  /** What is still missing for a new grant, in words. */
  const missing = $derived(!pickRole ? tb.common.roleFirst : !pickGroup ? tb.groups.pickFirst : '');

  function add(): void {
    const roleID = pickRole;
    // A password request holds the grant it was opened for: no other starts.
    if (missing || busy || stepUp) return;
    const subject = pickGroup;
    void run(async () => {
      await putGrant(vaultID, subject === 'org' ? { subject_kind: 'org', role_id: roleID } : { subject_kind: 'group', subject_id: subject, role_id: roleID });
      pickGroup = '';
      pickRole = '';
    });
  }

  function remove(g: BookGrant): void {
    void run(async () => {
      await deleteGrant(vaultID, g.id);
      grants = grants?.filter((x) => x.id !== g.id) ?? null;
    });
  }
</script>

{#if visible && grants}
  <section class="grants" data-testid="book-grants" aria-label={tb.groups.title}>
    <h3>{tb.groups.title}</h3>
    <p class="hint">{tb.groups.hint}</p>
    {#if error}<div class="error" role="alert">{error}</div>{/if}
    {#if grants.length}
      <ul class="rows">
        {#each grants as g (g.id)}
          <li tabindex="-1" class="row" class:asking={pendingRemove?.id === g.id} data-testid="grant-row">
            <div class="row-main">
              <div class="name">{nameOf(g)}</div>
              <div class="meta">
                {#if g.group?.slug}{g.group.slug} · {/if}<span class="badge">{g.role}</span>{#if g.no_inherit} · {tb.groups.noInherit}{/if}{#if named(g)} · <span class="badge" data-testid="grant-other-org">{tb.groups.foreignOrg}</span>{/if}
              </div>
            </div>
            {#if canManage}
              <div class="row-actions">
                {#if pendingRemove?.id === g.id}
                  <!-- svelte-ignore a11y_no_static_element_interactions -->
                  <div class="question" onkeydown={(e) => { if (e.key === 'Escape' && !busy) { e.preventDefault(); e.stopPropagation(); pendingRemove = null; } }}>
                    <span class="ask" role="alert">{fmt(tb.groups.removeAsk, { name: nameOf(g) })}</span>
                    <span class="answers">
                      <button type="button" class="ui-btn ghost sm" use:takeFocus aria-disabled={busy} onclick={() => { if (!busy) pendingRemove = null; }}>{tb.common.cancel}</button>
                      <button type="button" class="ui-btn danger sm" aria-disabled={busy} onclick={() => remove(g)}>{tb.members.removeYes}</button>
                    </span>
                  </div>
                {:else}
                  <button type="button" class="link danger" onclick={() => { if (!busy) pendingRemove = g; }}>{tb.common.remove}</button>
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if canManage && (available.length > 0 || !hasOrg)}
      <div class="add">
        <!-- While the password is asked, what it will confirm can't change. -->
        <select class="select" bind:value={pickGroup} disabled={busy || !!stepUp} aria-label={tb.groups.pick}>
          <option value="">{tb.groups.pick}</option>
          {#if !hasOrg}<option value="org">{tb.groups.org}</option>{/if}
          {#each available as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
        </select>
        <RoleSelect bind:value={pickRole} {roles} disabled={busy || !!stepUp} label={tb.common.role} />
        <button type="button" class="ui-btn sm" disabled={busy || !!stepUp} aria-disabled={!!missing} aria-describedby={missing ? 'vs-group-why' : undefined} onclick={add}>{tb.groups.add}</button>
      </div>
      {#if missing}<p class="why" id="vs-group-why">{missing}</p>{/if}
    {/if}
    {#if stepUp}
      <StepUpForm send={(b) => stepUpReq(vaultID, b)} ondone={() => { const r = stepUp?.retry; stepUp = null; void r?.(); }} oncancel={() => (stepUp = null)} />
    {/if}
  </section>
{/if}

<style>
  h3 { margin: var(--sp-4) 0 var(--sp-1); font-size: var(--text-md); }
  .add { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); margin-top: var(--sp-2); }
</style>
