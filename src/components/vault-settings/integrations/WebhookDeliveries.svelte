<script lang="ts">
  // A subscription's last 100 deliveries and its dead letters (SPEC-EVENTS
  // §7.3, §11): type, sub_seq, state, status code, attempts, latency and
  // the event id. Never a payload. "Reenviar" puts one back in the queue,
  // "Reenviar falhas" every dead one; visibility is re-checked at send.
  import { onMount, tick } from 'svelte';
  import tw from '../../../lib/i18n/catalog/webhooks.ts';
  import { fmt } from '../../../lib/i18n/core.svelte.ts';
  import { relTime } from '../../../lib/reltime.ts';
  import type { Webhook, WebhookDelivery } from '../../../lib/webhooks/api.ts';

  interface Props {
    webhook: Webhook;
    items: WebhookDelivery[] | null;
    busy: boolean;
    onredeliver: (d: WebhookDelivery) => void;
    onredrive: () => void;
    onclose: () => void;
  }
  const { webhook, items, busy, onredeliver, onredrive, onclose }: Props = $props();

  const dead = $derived((items ?? []).filter((d) => d.state === 'dead'));
  const stateLabel = (s: string): string => (tw.deliveries.states as Record<string, string>)[s] ?? s;
  let rootEl: HTMLElement | undefined = $state();
  onMount(() => void tick().then(() => rootEl?.focus()));

  function onkey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onclose();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section class="deliveries" tabindex="-1" bind:this={rootEl} aria-labelledby="wh-del-title" data-testid="webhook-deliveries" onkeydown={onkey}>
  <header>
    <h4 id="wh-del-title">{tw.deliveries.title} · {webhook.host}</h4>
    <button type="button" class="link" onclick={onclose}>{tw.actions.hideDeliveries}</button>
  </header>
  {#if items === null}
    <p class="hint">{tw.loading}</p>
  {:else if items.length === 0}
    <p class="hint">{tw.deliveries.empty}</p>
  {:else}
    <ul class="rows">
      {#each items as d (d.id)}
        <li class="row" tabindex="-1" data-testid="delivery-row" data-state={d.state}>
          <div class="row-main">
            <div class="name"><code>{d.type}</code> <span class="seq">#{d.sub_seq}</span> <span class="badge state-{d.state}">{stateLabel(d.state)}</span></div>
            <div class="meta">
              {#if d.status}{d.status} · {/if}{fmt(tw.deliveries.attempts, { n: d.attempts })}{#if d.latency_ms != null} · {d.latency_ms} ms{/if} · {relTime(d.updated_at)} · <code>{d.event_id}</code>
            </div>
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <h4 class="dead-title">{tw.deliveries.deadTitle}</h4>
  {#if dead.length === 0}
    <p class="hint">{tw.deliveries.deadEmpty}</p>
  {:else}
    <ul class="rows">
      {#each dead as d (d.id)}
        <li class="row" tabindex="-1" data-testid="dead-row">
          <div class="row-main">
            <div class="name"><code>{d.type}</code> <span class="seq">#{d.sub_seq}</span></div>
            <div class="meta">{#if d.error}{d.error} · {/if}{fmt(tw.deliveries.attempts, { n: d.attempts })} · <code>{d.event_id}</code></div>
          </div>
          <div class="row-actions">
            <button type="button" class="link" disabled={busy} onclick={() => onredeliver(d)}>{tw.deliveries.redeliver}</button>
          </div>
        </li>
      {/each}
    </ul>
    <div class="form-actions">
      <button type="button" class="ui-btn sm" disabled={busy} onclick={onredrive} data-testid="webhook-redrive">{tw.deliveries.redrive}</button>
    </div>
  {/if}
</section>

<style>
  .deliveries { margin-top: var(--sp-3); padding-top: var(--sp-2); border-top: 1px solid var(--hairline); outline: none; display: flex; flex-direction: column; gap: var(--sp-2); }
  .deliveries:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }
  header { display: flex; align-items: center; justify-content: space-between; }
  h4 { margin: 0; font-size: var(--text-sm); font-weight: 600; }
  .dead-title { margin-top: var(--sp-2); }
  code { font-family: var(--font-mono); font-size: 0.75rem; }
  .seq { color: var(--color-text-dim); font-size: 0.75rem; }
  .badge.state-dead { color: var(--color-error); border-color: currentColor; }
  .badge.state-ok { color: var(--color-info, var(--color-secondary)); border-color: currentColor; }
</style>
