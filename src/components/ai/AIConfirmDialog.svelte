<script lang="ts">
  // Human confirmation of an agent's destructive or tainted write
  // (docs/SPEC-AI.md §6.3, §6.4). Non-blocking but prominent: a card
  // pinned above the status line, no backdrop, and it never takes focus
  // (the user may be typing — a stray Enter must not decide anything).
  //
  //   - "Aprovar" needs an explicit activation: a click, or Space on the
  //     button the user moved to. Enter never approves.
  //   - "Recusar" denies. Esc only tucks the card into a pill; it never
  //     denies (an undecided request expires by itself in 120 s).
  //   - Several requests queue: "1 de N".
  import { onMount, onDestroy, untrack } from 'svelte';
  import { aiInbox } from '../../lib/ai/inbox.svelte.ts';
  import { reasonLabels, runtimeLabel } from '../../lib/ai/api.ts';
  import ta from '../../lib/i18n/catalog/ai.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    /** Injectable clock (tests). */
    now?: () => number;
  }
  const { now = () => Date.now() }: Props = $props();

  let t = $state(untrack(() => now()));
  let timer: ReturnType<typeof setInterval> | null = null;
  onMount(() => {
    timer = setInterval(() => {
      t = now();
      aiInbox.prune(t);
    }, 1000);
  });
  onDestroy(() => {
    if (timer) clearInterval(timer);
  });

  const item = $derived(aiInbox.current);
  const total = $derived(aiInbox.queue.length);
  const left = $derived(item ? Math.max(0, Math.ceil((item.expires_at - t) / 1000)) : 0);
  const countdown = $derived(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`);
  const reasons = $derived(item ? reasonLabels(item.reasons, item.adds_remote_urls) : []);
  const noteNames = $derived.by(() => {
    if (!item) return [] as string[];
    const shown = item.notes.slice(0, 5).map((id) => aiInbox.noteLabel(item.vault_id, [id]));
    if (item.notes.length > 5) shown.push(`+${item.notes.length - 5}`);
    return shown;
  });

  function onCardKey(e: KeyboardEvent): void {
    // Keys inside the card never reach the book (vim, shell keys).
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      aiInbox.minimized = true;
    }
  }

  function onApproveKey(e: KeyboardEvent): void {
    // Enter activates a focused button natively: refuse it here.
    if (e.key === 'Enter') e.preventDefault();
  }

  function approve(): void {
    if (item) void aiInbox.decide(item.id, true);
  }
  function deny(): void {
    if (item) void aiInbox.decide(item.id, false);
  }
</script>

{#if item && aiInbox.minimized}
  <button
    class="ai-pill"
    type="button"
    data-testid="ai-confirm-pill"
    onclick={() => (aiInbox.minimized = false)}
  >
    <span class="dot" aria-hidden="true"></span>
    {plural(ta.confirm.pill, total)}
  </button>
{:else if item}
  <div
    class="ai-confirm"
    role="alertdialog"
    aria-modal="false"
    aria-labelledby="ai-confirm-title"
    aria-describedby="ai-confirm-why"
    data-testid="ai-confirm"
    tabindex="-1"
    onkeydown={onCardKey}
  >
    <header>
      <h2 id="ai-confirm-title">{ta.confirm.title}</h2>
      {#if total > 1}<span class="count" data-testid="ai-confirm-count">{fmt(ta.confirm.count, { n: total })}</span>{/if}
      <span class="expiry" class:urgent={left <= 20} aria-live="off" title={ta.confirm.expiryTitle}>{fmt(ta.confirm.expiresIn, { time: countdown })}</span>
    </header>

    <dl>
      <dt>{ta.confirm.token}</dt>
      <dd><strong>{item.token_name}</strong>{#if item.runtime}<span class="dim">{` · ${runtimeLabel(item.runtime)}`}</span>{/if}</dd>
      <dt>{ta.confirm.book}</dt>
      <dd>{aiInbox.bookName(item.vault_id)}</dd>
      {#if noteNames.length}
        <dt>{plural(ta.confirm.notes, item.notes.length)}</dt>
        <dd>{noteNames.join(', ')}</dd>
      {/if}
      <dt>{ta.confirm.ops}</dt>
      <dd class="ops">{#each item.ops as op (op)}<code>{op}</code>{:else}<span class="dim">—</span>{/each}</dd>
    </dl>

    <ul id="ai-confirm-why" class="why">
      {#each reasons as r (r)}<li>{r}</li>{/each}
    </ul>

    {#if item.error}<p class="err" role="alert">{item.error}</p>{/if}

    <footer>
      {#if item.error}
        <button class="ui-btn sm ghost" type="button" onclick={() => aiInbox.remove(item.id)}>{ta.confirm.close}</button>
      {/if}
      <button class="ui-btn sm" type="button" disabled={item.busy} onclick={deny} data-testid="ai-deny">{ta.confirm.deny}</button>
      <button
        class="ui-btn sm primary"
        type="button"
        disabled={item.busy}
        onclick={approve}
        onkeydown={onApproveKey}
        data-testid="ai-approve"
      >{ta.confirm.approve}</button>
    </footer>
    <p class="hint">{ta.confirm.hint}</p>
  </div>
{/if}

<style>
  .ai-confirm,
  .ai-pill {
    position: fixed;
    right: var(--sp-4);
    bottom: calc(var(--sp-6) + 12px);
    /* Above the floating explorer, palette and modals; under toasts. */
    z-index: 410;
    animation: settle-in var(--spring-gentle-ms) var(--spring-gentle) both;
  }
  .ai-confirm {
    width: min(380px, calc(100vw - 2 * var(--sp-4)));
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-4);
    background: var(--color-background);
    color: var(--color-text);
    border: 1px solid color-mix(in oklch, var(--color-warning) 45%, var(--hairline));
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-pop);
    font-size: var(--text-sm);
  }
  header { display: flex; align-items: baseline; gap: var(--sp-2); flex-wrap: wrap; }
  h2 { font-size: var(--text-md); font-weight: 650; margin: 0; flex: 1; min-width: 0; }
  .count, .expiry { font-family: var(--font-mono); font-size: var(--text-2xs); color: var(--color-text-dim); }
  .expiry.urgent { color: var(--color-warning); }
  dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 2px var(--sp-3); margin: 0; }
  dt { color: var(--color-text-dim); font-size: var(--text-xs); }
  dd { margin: 0; overflow-wrap: anywhere; }
  .ops { display: flex; flex-wrap: wrap; gap: 4px; }
  code { font-family: var(--font-mono); font-size: 0.85em; padding: 0 4px; border-radius: 3px; background: var(--tint-hover); }
  .dim { color: var(--color-text-dim); }
  .why { margin: 0; padding-left: 1.1em; font-size: var(--text-xs); display: flex; flex-direction: column; gap: 2px; }
  .err { color: var(--color-error); font-size: var(--text-xs); margin: 0; }
  footer { display: flex; justify-content: flex-end; gap: var(--sp-2); }
  .hint { margin: 0; font-size: var(--text-2xs); color: var(--color-text-dim); text-align: right; }
  .ai-pill {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    height: 30px;
    padding: 0 var(--sp-3);
    border-radius: 999px;
    border: 1px solid color-mix(in oklch, var(--color-warning) 45%, var(--hairline));
    background: var(--color-background);
    color: var(--color-text);
    box-shadow: var(--shadow-pop);
    font-size: var(--text-xs);
    cursor: pointer;
  }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--color-warning); }
</style>
