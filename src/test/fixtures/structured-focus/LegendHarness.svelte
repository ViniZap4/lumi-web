<script lang="ts">
  // The workspace in miniature: the route (`open`) reaches the pane
  // through an effect, as the deep-link router does, so the pane's
  // {#if} and the legend's {#each} re-run eagerly and commit when the
  // batch commits. The legend's items follow structuredFocus and the
  // open note, as views/vault/commands.svelte.ts derives them.
  import CommandLegend from '../../../components/CommandLegend.svelte';
  import FocusView from './FocusView.svelte';
  import { structuredFocus } from '../../../lib/structured-mode.svelte.ts';
  import { legendFor, type LegendItem } from '../../../lib/legend.ts';

  let { open }: { open: 'canvas' | 'markdown' } = $props();
  // svelte-ignore state_referenced_locally
  let note = $state(open);
  $effect(() => {
    note = open;
  });
  const items = $derived<LegendItem[]>([
    ...legendFor(structuredFocus.current ? 'canvas' : 'reader', null, {}),
    { keys: 'n', label: note },
  ]);
</script>

{#if note === 'canvas'}<FocusView />{:else}<p>markdown</p>{/if}
<CommandLegend embedded {items} />
