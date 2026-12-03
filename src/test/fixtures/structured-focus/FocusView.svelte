<script lang="ts">
  // The focus wiring of StructuredNoteView (claim on focusin, blur on
  // focusout, release on teardown), without its session.
  import { structuredFocus } from '../../../lib/structured-mode.svelte.ts';

  const owner = {};
  function claim(): void {
    structuredFocus.claim(owner, { kind: 'canvas', mode: 'read', set: () => {} });
  }
  function onfocusout(e: FocusEvent): void {
    const next = e.relatedTarget as Node | null;
    if (next && (e.currentTarget as HTMLElement).contains(next)) return;
    structuredFocus.blur(owner);
  }
  $effect(() => () => structuredFocus.release(owner));
</script>

<div class="snv" tabindex="-1" data-testid="focus-view" onfocusin={claim} {onfocusout}>canvas</div>
