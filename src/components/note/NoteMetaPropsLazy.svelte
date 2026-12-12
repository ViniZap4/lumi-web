<script lang="ts">
  // Loads a plain note's properties line (NoteMetaProps, with the property
  // types it reads with) only for a note whose frontmatter holds more than
  // its identity: most notes never fetch it.
  import type { Component, ComponentProps } from 'svelte';
  import type NoteMetaProps from './NoteMetaProps.svelte';

  const p: ComponentProps<typeof NoteMetaProps> = $props();
  const IDENTITY = new Set(['id', 'title', 'created_at', 'updated_at']);
  const any = $derived(Object.keys(p.frontmatter ?? {}).some((k) => !IDENTITY.has(k)));
  let C = $state<Component<ComponentProps<typeof NoteMetaProps>> | null>(null);
  $effect(() => {
    if (any && !C) void import('./NoteMetaProps.svelte').then((m) => (C = m.default as never));
  });
</script>

{#if C && any}<C {...p} />{/if}
