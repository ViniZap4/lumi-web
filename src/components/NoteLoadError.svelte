<script lang="ts">
  // A note that could not be opened: what happened in words, the way out,
  // and the server's own code after it, quiet.
  import t from '../lib/i18n/catalog/sync.ts';

  interface Props {
    /** The code or the reason. A whole sentence by itself with `plain`. */
    detail: string;
    plain?: boolean;
    /** Left out: trying again would not help (the note is not ours to read). */
    retry?: () => void;
  }
  const { detail, plain = false, retry }: Props = $props();
</script>

<div class="load-error" role="alert" data-testid="note-load-error">
  <p>{plain ? detail : t.note.loadFailed}{#if !plain && detail !== t.note.loadFailed}{' '}<span class="detail">{detail}</span>{/if}</p>
  {#if retry}<button class="ui-btn sm" type="button" onclick={retry}>{t.note.retry}</button>{/if}
</div>

<style>
  .load-error {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--sp-3);
    padding: var(--sp-6) var(--sp-4);
    color: var(--ink-2);
    font-size: var(--text-sm);
    text-align: center;
  }
  p { margin: 0; overflow-wrap: anywhere; }
  .detail { color: var(--ink-3); }
</style>
