<script lang="ts">
  // The signing secret of a creation or rotation, shown once (SPEC-EVENTS
  // §3, §4). Copy, a plain "you won't see this again", and "Já guardei"
  // to dismiss. Escape inside the box does nothing on purpose: a stray
  // key must not close the settings and lose the secret.
  import { onMount, tick } from 'svelte';
  import tw from '../../../lib/i18n/catalog/webhooks.ts';
  import { fmt } from '../../../lib/i18n/core.svelte.ts';
  import type { ShownSecret } from '../../../lib/webhooks/integrations.svelte.ts';

  interface Props {
    secret: ShownSecret;
    ondone: () => void;
    copy?: (text: string) => Promise<void>;
  }
  const { secret, ondone, copy = (t) => navigator.clipboard.writeText(t) }: Props = $props();

  let copied = $state<'done' | 'failed' | null>(null);
  let copyEl: HTMLButtonElement | undefined = $state();
  onMount(() => void tick().then(() => copyEl?.focus()));

  async function doCopy(): Promise<void> {
    try {
      await copy(secret.value);
      copied = 'done';
    } catch {
      copied = 'failed';
    }
  }

  function onkey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="secret" aria-labelledby="wh-secret-title" data-testid="webhook-secret" onkeydown={onkey}>
  <h4 id="wh-secret-title">{tw.secret.title} · {secret.host}</h4>
  <p class="once" role="alert">{tw.secret.once}</p>
  <code class="value" data-testid="webhook-secret-value">{secret.value}</code>
  {#if secret.overlapHours}
    <p class="hint">{fmt(tw.secret.rotated, { hours: secret.overlapHours })}</p>
  {/if}
  <div class="form-actions">
    <button bind:this={copyEl} type="button" class="ui-btn sm" onclick={doCopy}>{copied === 'done' ? tw.secret.copied : tw.secret.copy}</button>
    <button type="button" class="ui-btn ghost sm" data-testid="webhook-secret-done" onclick={ondone}>{tw.secret.done}</button>
    {#if copied === 'failed'}<span class="hint" role="status">{tw.secret.copyFailed}</span>{/if}
  </div>
</section>

<style>
  .secret {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    padding: var(--sp-3);
    margin-bottom: var(--sp-3);
    border: 1px solid var(--color-warning, var(--hairline));
    border-radius: var(--radius);
  }
  h4 { margin: 0; font-size: var(--text-sm); font-weight: 600; }
  .once { margin: 0; font-size: var(--text-sm); color: var(--color-warning, var(--color-text)); }
  .value {
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    word-break: break-all;
    user-select: all;
    padding: var(--sp-2);
    border-radius: var(--radius-sm);
    background: var(--tint-active);
  }
</style>
