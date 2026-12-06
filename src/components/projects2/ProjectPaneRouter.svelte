<script lang="ts">
  // A `lumi: project` note opens in the view of the book's model (SPEC-PROJECTS-V2
  // §9 coexistence): model 1 keeps the v1 sheet, model 2 gets the v2 view.
  // Both are lazy chunks; the model is read once per book.
  import type { NoteViewProps } from '../../lib/note-views.ts';
  import { loadBookModel } from '../../lib/projects2/p2book.ts';

  const p: NoteViewProps = $props();
  const model = $derived(loadBookModel(p.vaultID));
</script>

{#await model then m}
  {#if m.model === 2}
    {#await import('./ProjectPaneView2.svelte') then v}<v.default {...p} />{/await}
  {:else}
    {#await import('../projects/ProjectPaneView.svelte') then v}<v.default {...p} />{/await}
  {/if}
{:catch}
  {#await import('../projects/ProjectPaneView.svelte') then v}<v.default {...p} />{/await}
{/await}
