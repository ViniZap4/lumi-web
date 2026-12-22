<script lang="ts">
  // A Pendente comment that waits for its author: refused, maybe in the note
  // already, or one the server fails on. Its text, the reason and what to do
  // about it. Its own chunk: most conversations never have one.
  import { type PendingComment } from '../../lib/projects2/comments-client.ts';
  import { toasts } from '../../lib/toasts.svelte.ts';
  import tn from '../../lib/i18n/catalog/quiet.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    p: PendingComment;
    me: string;
    readOnly: boolean;
    /** It belongs to another note of the book. */
    elsewhere: boolean;
    onretry: () => void;
    ondiscard: () => void;
  }
  const { p, me, readOnly, elsewhere, onretry, ondiscard }: Props = $props();

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(p.args.body);
      toasts.push(tq.comments.copied, 'info');
    } catch {
      toasts.push(tq.comments.notCopied, 'warn');
    }
  }
</script>

<div class="msg" data-testid="conv-refused">
  <span class="av" aria-hidden="true">{me.slice(0, 1).toUpperCase()}</span>
  <div>
    <div class="mh"><b>@{me}</b><span class="unver">{p.maybe ? tn.sheet.maybe : p.error ? tn.sheet.refused : tn.sheet.pending}</span>{#if elsewhere} · {tn.sheet.elsewhere}{/if}</div>
    <div class="mb">{p.args.body}</div>
    <div class="mh">{p.error ?? tq.comments.stuck}</div>
    <!-- Enter and Space belong to the button here, not to the sheet's list. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="acts" onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && e.stopPropagation()}>
      {#if !readOnly}<button type="button" class="lk" onclick={onretry} data-testid="conv-retry">{tn.sheet.retry}</button>{/if}
      <button type="button" class="lk" onclick={() => void copy()} data-testid="conv-copy">{tn.sheet.copy}</button>
      <button type="button" class="lk" onclick={ondiscard} data-testid="conv-discard">{tn.sheet.discard}</button>
    </div>
  </div>
</div>

<style>
  .msg { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 10px; padding: 6px; border-radius: 6px; }
  .av { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font: 600 10.5px var(--font-ui); color: var(--surface-0); background: var(--accent); flex: none; }
  .mh { font-size: 12px; color: var(--ink-3); }
  .mh b { color: var(--ink-1, var(--color-text)); font-weight: 500; }
  .mb { font-size: 13.5px; line-height: 1.55; color: var(--ink-1, var(--color-text)); margin-top: 2px; overflow-wrap: anywhere; white-space: pre-wrap; }
  .unver { font-size: 10.5px; color: var(--color-warning); margin-left: 6px; }
  .acts { display: flex; justify-content: flex-end; gap: 16px; padding: 2px 6px 6px; font-size: 12px; }
  .lk { all: unset; cursor: pointer; color: var(--ink-3); }
  .lk:hover, .lk:focus-visible { color: var(--accent); }
</style>
