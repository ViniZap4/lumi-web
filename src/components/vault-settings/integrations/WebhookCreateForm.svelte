<script lang="ts">
  // New integration (SPEC-EVENTS §3): URL, event types, an optional
  // folder prefix and the responsibility notice (§10), shown before the
  // request. The server verifies the receiver with a challenge ping
  // before it answers, so the button says so while it waits. Escape
  // closes the form only.
  import { onMount, tick } from 'svelte';
  import tw from '../../../lib/i18n/catalog/webhooks.ts';
  import { DEFAULT_TYPES, EVENT_CHOICES, normalizePrefix, urlProblem, type CreateWebhookInput, type EventChoice } from '../../../lib/webhooks/api.ts';

  interface Props {
    busy: boolean;
    oncreate: (input: CreateWebhookInput) => void;
    oncancel: () => void;
  }
  const { busy, oncreate, oncancel }: Props = $props();

  let url = $state('');
  let prefix = $state('');
  let picked = $state<Set<EventChoice>>(new Set(DEFAULT_TYPES));
  let problem = $state<string | null>(null);
  let urlEl: HTMLInputElement | undefined = $state();
  onMount(() => void tick().then(() => urlEl?.focus()));

  function toggle(t: EventChoice): void {
    const n = new Set(picked);
    if (n.has(t)) n.delete(t);
    else n.add(t);
    picked = n;
  }

  function submit(e: Event): void {
    e.preventDefault();
    if (busy) return;
    const u = urlProblem(url);
    if (u) {
      problem = u === 'empty' ? tw.form.urlEmpty : u === 'https' ? tw.form.urlHttps : tw.form.urlShape;
      urlEl?.focus();
      return;
    }
    if (picked.size === 0) {
      problem = tw.form.noTypes;
      return;
    }
    const p = normalizePrefix(prefix);
    if (p === null) {
      problem = tw.form.badPrefix;
      return;
    }
    problem = null;
    oncreate({ url: url.trim(), types: EVENT_CHOICES.filter((t) => picked.has(t)), ...(p ? { filter: { prefix: p } } : {}) });
  }

  function onkey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      oncancel();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form class="create-form" data-testid="webhook-form" onsubmit={submit} onkeydown={onkey} aria-labelledby="wh-form-title">
  <h4 id="wh-form-title">{tw.form.title}</h4>
  <label>
    <span>{tw.form.url}</span>
    <input bind:this={urlEl} class="ui-input" type="url" inputmode="url" autocomplete="off" spellcheck="false" maxlength="2048"
      placeholder="https://" bind:value={url} disabled={busy} data-testid="webhook-url" />
  </label>
  <p class="hint">{tw.form.urlHint}</p>
  <fieldset class="types" disabled={busy}>
    <legend>{tw.form.types}</legend>
    {#each EVENT_CHOICES as t (t)}
      <label class="type">
        <input type="checkbox" checked={picked.has(t)} onchange={() => toggle(t)} value={t} />
        <span>{tw.types[t]}</span> <code>{t}</code>
      </label>
    {/each}
  </fieldset>
  <label>
    <span>{tw.form.prefix}</span>
    <input class="ui-input" type="text" autocomplete="off" spellcheck="false" maxlength="1024" placeholder={tw.form.prefixPlaceholder}
      bind:value={prefix} disabled={busy} data-testid="webhook-prefix" />
  </label>
  <p class="hint notice" data-testid="webhook-responsibility">{tw.form.responsibility}</p>
  {#if problem}<div class="error inline" role="alert">{problem}</div>{/if}
  <div class="form-actions">
    <button type="submit" class="ui-btn sm" disabled={busy}>{busy ? tw.form.creating : tw.form.create}</button>
    <button type="button" class="ui-btn ghost sm" onclick={oncancel}>{tw.form.cancel}</button>
  </div>
</form>

<style>
  h4 { margin: 0; font-size: var(--text-sm); font-weight: 600; }
  .types { border: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: var(--sp-1) var(--sp-3); }
  .types legend { font-size: 0.78rem; color: var(--color-text-dim); padding: 0 0 var(--sp-1); }
  .type { display: flex; flex-direction: row !important; align-items: center; gap: var(--sp-2); font-size: var(--text-sm); color: var(--color-text); }
  .type code { font-family: var(--font-mono); font-size: 0.72rem; color: var(--color-text-dim); }
  .notice { color: var(--color-text); }
  .error.inline { padding: 0; text-align: left; }
</style>
