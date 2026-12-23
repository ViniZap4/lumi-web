<script lang="ts">
  // "Your request was sent": what a sign-in without an account answers. News, not a failure.
  import { onDestroy } from 'svelte';
  import { ssoNotice } from '../../lib/sso-notice.svelte.ts';
  import ts from '../../lib/i18n/catalog/sso.ts';

  onDestroy(() => (ssoNotice.waiting = false));
</script>

<div class="waiting" role="status" data-testid="sso-waiting">
  <strong>{ts.waiting.title}</strong>
  <span>{ts.waiting.body}</span>
</div>

<style>
  /* On top of the card (its head is -2): the news comes before the form. */
  .waiting {
    order: -1;
    display: flex; flex-direction: column; gap: 2px; padding: var(--sp-3); border: 1px solid var(--hairline);
    border-radius: var(--radius); background: var(--tint-primary); color: var(--ink-1); font-size: var(--text-sm); line-height: 1.5;
  }
  span { color: var(--ink-2); }
</style>
