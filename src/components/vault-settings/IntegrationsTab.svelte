<script lang="ts">
  // Integrações / Integrations (docs/SPEC-EVENTS.md §11 "Book UI"): the
  // book's webhooks and the event-log toggle, for holders of
  // webhook.manage. Lazy (BookSettingsPage imports it on open). Inline
  // forms, no modals: `a` opens "Nova integração", rows are walked with
  // j/k and entered with Enter (the modal's keys), Escape closes the
  // innermost inline section. State and refusals live in
  // lib/webhooks/integrations.svelte.ts.
  import { onDestroy, tick, untrack } from 'svelte';
  import { vaults } from '../../lib/vaults.svelte.ts';
  import { books } from '../../lib/books.svelte.ts';
  import { isTextTarget } from '../../lib/list-keys.ts';
  import { relTime } from '../../lib/reltime.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tw from '../../lib/i18n/catalog/webhooks.ts';
  import { Integrations } from '../../lib/webhooks/integrations.svelte.ts';
  import { OVERLAP_HOURS, type CreateWebhookInput, type Webhook } from '../../lib/webhooks/api.ts';
  import StepUpForm from '../security/StepUpForm.svelte';
  import WebhookCreateForm from './integrations/WebhookCreateForm.svelte';
  import WebhookSecret from './integrations/WebhookSecret.svelte';
  import RowQuestion from './RowQuestion.svelte';
  import WebhookDeliveries from './integrations/WebhookDeliveries.svelte';
  import type { VaultSettingsController } from './settings.svelte.ts';

  interface Props {
    s: VaultSettingsController;
    /** Tests inject the clipboard. */
    copy?: (text: string) => Promise<void>;
  }
  const { s, copy }: Props = $props();

  const vid = untrack(() => vaults.selectedID ?? '');
  const w = new Integrations(vid ? books.clientForVault(vid) : null, vid);
  void w.load();
  // The secret never outlives the tab.
  onDestroy(() => w.dismissSecret());

  let creating = $state(false);
  let pendingDelete = $state<string | null>(null);
  let pendingRotate = $state<string | null>(null);
  let rotateHours = $state<number>(24);
  let rootEl: HTMLElement | undefined = $state();

  const statusLabel = (st: string): string => (tw.status as Record<string, string>)[st] ?? st;
  const reasonLabel = (r: string | undefined): string => (r ? ((tw.reasons as Record<string, string>)[r] ?? r) : '');
  const typeLabel = (t: string): string => (tw.types as Record<string, string>)[t] ?? t;
  const openHook = $derived(w.items.find((x) => x.id === w.openID) ?? null);

  async function focusRow(id: string | null): Promise<void> {
    await tick();
    const el = id ? [...(rootEl?.querySelectorAll<HTMLElement>('li.row[data-id]') ?? [])].find((r) => r.dataset.id === id) : null;
    (el ?? rootEl?.querySelector<HTMLElement>('[data-testid="webhook-add"]'))?.focus();
  }

  function onCreate(input: CreateWebhookInput): void {
    void w.create(input);
  }
  // A created subscription (also after a step-up retry) closes the form:
  // the secret box takes its place.
  $effect(() => {
    if (w.secret) untrack(() => (creating = false));
  });

  async function doneSecret(): Promise<void> {
    const id = w.secret?.webhookID ?? null;
    w.dismissSecret();
    await focusRow(id);
  }

  async function confirmDelete(h: Webhook): Promise<void> {
    const i = w.items.findIndex((x) => x.id === h.id);
    const gone = await w.remove(h);
    pendingDelete = null;
    await focusRow(gone ? (w.items[Math.min(i, w.items.length - 1)]?.id ?? null) : h.id);
  }

  async function confirmRotate(h: Webhook): Promise<void> {
    pendingRotate = null;
    await w.rotate(h, rotateHours);
  }

  async function closeDeliveries(): Promise<void> {
    const id = w.openID;
    w.closeDeliveries();
    await focusRow(id);
  }

  $effect(() => s.hold?.(() => (w.secret ? 'token' : null)));

  /** Also called by the page for a key pressed on the tab strip. */
  export function onkey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || isTextTarget(e.target)) return;
    if (e.key === 'a' && !creating && !w.blocked && !w.loading) {
      e.preventDefault();
      e.stopPropagation();
      creating = true;
      return;
    }
    if (e.key === 'Escape' && (pendingDelete || pendingRotate)) {
      e.preventDefault();
      e.stopPropagation();
      if (pendingDelete && w.busy) return;
      const id = pendingDelete ?? pendingRotate;
      pendingDelete = pendingRotate = null;
      void focusRow(id);
      return;
    }
    // A stray Esc never takes the secret with the screen (WebhookSecret).
    if (e.key === 'Escape' && w.secret) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function successPct(h: Webhook): string | null {
    return h.success_rate_24h == null ? null : fmt(tw.row.rate, { pct: Math.round(h.success_rate_24h * 100) });
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_interactive_supports_focus -->
<div class="body" role="tabpanel" id="vs-panel-integrations" aria-labelledby="vs-tab-integrations" data-testid="integrations" bind:this={rootEl} onkeydown={onkey}>
  <h3>{tw.title}</h3>
  <p class="hint">{tw.lead}</p>

  {#if w.loading}
    <div class="placeholder">{tw.loading}</div>
  {:else}
    {#if w.blocked}
      <p class="hint quiet" data-testid="integrations-blocked" data-reason={w.blocked}>{tw.unavailable[w.blocked]}</p>
    {:else}
      {#if w.secret}
        <WebhookSecret secret={w.secret} ondone={doneSecret} {copy} />
      {/if}

      {#if creating}
        <WebhookCreateForm busy={w.busy} oncreate={onCreate} oncancel={() => { creating = false; void focusRow(null); }} />
      {:else}
        <div class="form-actions bar">
          <button type="button" class="ui-btn sm" data-testid="webhook-add" data-key="a" onclick={() => (creating = true)}>{tw.add}</button>
          <span class="hint keys">{@html tw.keysHint}</span>
        </div>
      {/if}

      {#if w.items.length === 0}
        <p class="hint quiet" data-testid="integrations-empty">{tw.empty}</p>
      {:else}
        <ul class="rows">
          {#each w.items as h (h.id)}
            <li class="row" class:inactive={h.status !== 'active'} tabindex="-1" data-id={h.id} data-testid="webhook-row">
              <div class="row-main">
                <div class="name">
                  <span class="url">{h.url_masked}</span>
                  <span class="badge state-{h.status}">{statusLabel(h.status)}</span>
                </div>
                <div class="meta">
                  {h.types.map(typeLabel).join(', ')}{#if h.filter?.prefix} · {fmt(tw.row.prefix, { prefix: h.filter.prefix })}{/if}
                </div>
                <div class="meta">
                  {#if h.status === 'disabled' && h.disabled_reason}<span class="reason" data-testid="webhook-reason">{reasonLabel(h.disabled_reason)}</span> · {/if}
                  {h.last_success_at ? fmt(tw.row.lastOk, { when: relTime(h.last_success_at) }) : tw.row.never}
                  {#if h.pending} · {fmt(tw.row.pending, { n: h.pending })}{/if}
                  {#if h.dead} · <span class="dead">{fmt(tw.row.dead, { n: h.dead })}</span>{/if}
                  {#if successPct(h)} · {successPct(h)}{/if}
                  {#if h.rotating} · {tw.row.rotating}{/if}
                </div>
                {#if w.tests[h.id]}<div class="meta" role="status" data-testid="webhook-test-result">{w.tests[h.id]}</div>{/if}
                {#if pendingRotate === h.id}
                  <div class="confirm">
                    <span>{tw.rotate.ask}</span>
                    <select class="select" bind:value={rotateHours} aria-label={tw.rotate.ask}>
                      {#each OVERLAP_HOURS as n (n)}<option value={n}>{fmt(tw.rotate.hours, { n })}</option>{/each}
                    </select>
                    <button type="button" class="link" disabled={w.busy} onclick={() => confirmRotate(h)}>{tw.rotate.confirm}</button>
                    <button type="button" class="link" onclick={() => { pendingRotate = null; void focusRow(h.id); }}>{tw.actions.cancel}</button>
                  </div>
                {/if}
              </div>
              <div class="row-actions">
                {#if pendingDelete === h.id}
                <RowQuestion text={fmt(tw.actions.deleteAsk, { host: h.host })} yes={tw.actions.deleteYes} busy={w.busy} onyes={() => void confirmDelete(h)} onno={() => { pendingDelete = null; void focusRow(h.id); }} />
                {:else}
                <button type="button" class="link" onclick={() => w.test(h)} disabled={h.status === 'disabled'}>{tw.actions.test}</button>
                <button type="button" class="link" onclick={() => (w.openID === h.id ? closeDeliveries() : w.openDeliveries(h))}>{w.openID === h.id ? tw.actions.hideDeliveries : tw.actions.deliveries}</button>
                <button type="button" class="link" onclick={() => { pendingDelete = null; pendingRotate = h.id; rotateHours = 24; }}>{tw.actions.rotate}</button>
                {#if h.status === 'active'}
                  <button type="button" class="link" disabled={w.busy} onclick={() => w.pause(h)}>{tw.actions.pause}</button>
                {:else}
                  <button type="button" class="link" disabled={w.busy} onclick={() => w.resume(h)}>{tw.actions.resume}</button>
                {/if}
                <button type="button" class="link danger" onclick={() => { pendingRotate = null; pendingDelete = h.id; }}>{tw.actions.delete}</button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}

      {#if openHook}
        <WebhookDeliveries webhook={openHook} items={w.deliveries} busy={w.busy}
          onredeliver={(d) => w.redeliver(openHook, d)} onredrive={() => w.redrive(openHook)} onclose={closeDeliveries} />
      {/if}
    {/if}

    {#if w.stepUp}
      <StepUpForm send={(b) => w.sendStepUp(b)} ondone={() => void w.afterStepUp()} oncancel={() => (w.stepUp = null)} />
    {/if}
    {#if w.error}<div class="error inline" role="alert" data-testid="integrations-error">{w.error}</div>{/if}
    {#if w.notice}<p class="hint" role="status">{w.notice}</p>{/if}

    {#if w.log}
      <section class="log" aria-labelledby="wh-log-title">
        <h4 id="wh-log-title">{tw.log.title}</h4>
        <p class="hint">{tw.log.hint}</p>
        <label class="inline">
          <input type="checkbox" checked={w.log.log} disabled={w.busy} data-testid="event-log-toggle"
            onchange={(e) => void w.setLog(e.currentTarget.checked)} />
          {w.log.log ? tw.log.on : tw.log.off}
        </label>
      </section>
    {/if}
  {/if}
</div>

<style>
  .bar { margin-bottom: var(--sp-2); flex-wrap: wrap; }
  .keys { font-size: 0.75rem; }
  .keys :global(kbd) { font-family: var(--font-mono); font-size: 0.72rem; }
  .quiet { margin-top: var(--sp-2); }
  .url { font-family: var(--font-mono); font-size: 0.82rem; overflow: hidden; text-overflow: ellipsis; }
  .row { align-items: flex-start; }
  .row-actions { flex-wrap: wrap; justify-content: flex-end; max-width: 50%; }
  /* Narrow, the row gets shorter and its last line comes under the pointer:
     the way out lies where "Excluir" was. */
  @media (max-width: 640px) { .row-actions :global(.answers) { flex-direction: row-reverse; } }
  .row-main .meta { white-space: normal; }
  .reason, .dead { color: var(--color-warning, var(--color-text)); }
  .confirm { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); font-size: 0.8rem; margin-top: var(--sp-1); }
  .badge.state-paused { color: var(--color-warning, var(--color-secondary)); border-color: currentColor; }
  .badge.state-disabled { color: var(--color-error); border-color: currentColor; }
  .log { margin-top: var(--sp-4); display: flex; flex-direction: column; gap: var(--sp-1); }
  .log h4 { margin: 0; font-size: var(--text-sm); font-weight: 600; }
  .error.inline { padding: var(--sp-2) 0; text-align: left; }
</style>
