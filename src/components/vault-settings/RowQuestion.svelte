<script lang="ts">
  // The question in a row before something that cannot be taken back. The way
  // out has the focus; while it is sent the buttons stay (and hold the focus),
  // but do nothing.
  import { takeFocus } from './focus.ts';
  import tb from '../../lib/i18n/catalog/bookSettings.ts';

  interface Props {
    text: string;
    yes: string;
    busy: boolean;
    onyes: () => void;
    onno: () => void;
  }
  const { text, yes, busy, onyes, onno }: Props = $props();
</script>

<div class="question" data-testid="row-question">
  <span class="ask" role="alert">{text}</span>
  <span class="answers">
    <button type="button" class="ui-btn ghost sm" use:takeFocus aria-disabled={busy} onclick={() => busy || onno()}>{tb.common.cancel}</button>
    <button type="button" class="ui-btn danger sm" aria-disabled={busy} data-testid="row-yes" onclick={() => busy || onyes()}>{busy ? '…' : yes}</button>
  </span>
</div>
