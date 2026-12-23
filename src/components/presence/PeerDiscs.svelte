<script lang="ts">
  // Who else is in the view: the initials discs of the note bar (at most
  // three, then "+n"), for the header of a kanban, a project or a canvas.
  // Names and colours come in already checked (lib/presence-user.ts), and a
  // person without a name has the view's words for one.
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import t from '../../lib/i18n/catalog/presence.ts';

  interface Person {
    id: number;
    name: string;
    color: string;
    /** This person's own other window. */
    own?: boolean;
  }
  const { people }: { people: readonly Person[] } = $props();
  const shown = $derived(people.slice(0, 3));
  const rest = $derived(people.slice(3));
  const label = (p: Person): string => (p.own ? t.you : fmt(t.here, { name: p.name }));
</script>

{#if people.length}
  <span class="pd" role="group" aria-label={t.people} data-testid="peer-discs">
    {#each shown as p (p.id)}
      <span class="pd-one" class:own={p.own} style="--peer: {p.color}" role="img" aria-label={label(p)} title={label(p)} data-testid="peer-disc">{[...p.name][0]?.toUpperCase()}</span>
    {/each}
    {#if rest.length}<span class="pd-one more" role="img" aria-label={rest.map(label).join(', ')} title={rest.map(label).join(', ')} data-testid="peer-more">+{rest.length}</span>{/if}
  </span>
{/if}

<style>
  .pd { display: inline-flex; flex: none; padding: 0 4px 0 9px; }
  .pd-one {
    width: 18px;
    height: 18px;
    box-sizing: border-box;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 9px;
    font-weight: 700;
    line-height: 1;
    color: rgb(14 16 26); /* the name tags' ink, on any peer colour */
    background: var(--peer);
    box-shadow: 0 0 0 2px var(--surface-0), 0 0 0 3.5px color-mix(in oklch, var(--peer) 45%, transparent);
    margin-left: -4px;
  }
  .own { opacity: 0.7; }
  .more { --peer: var(--surface-2); color: var(--ink-1); background: var(--surface-2); }
</style>
