<script lang="ts">
  // The command palette over the open book: the component and the book's
  // commands, one lazy chunk (chunks.ts).
  import { onMount, untrack } from 'svelte';
  import CommandPalette from '../../components/CommandPalette.svelte';
  import { notes } from '../../lib/notes.svelte.ts';
  import { leaderCommand, typedAhead } from '../../lib/palette.ts';
  import { useWorkspace } from './context.ts';
  import { paletteCommands } from './palette-commands.ts';

  const ws = useWorkspace();
  const { cmd } = ws;
  const commands = $derived(paletteCommands(ws));

  // Keys typed while this chunk loaded, taken one by one as the palette
  // would: a first `;` is the command line, a whole leader sequence runs
  // its command, the rest is the query; Enter and the arrows act on it.
  const { hit, query, toLine, press } = untrack(() => {
    const { chars: keys, press } = typedAhead(cmd.early.splice(0));
    let query = cmd.paletteQuery;
    const toLine = keys[0] === ';' && cmd.paletteMode === 'all' && !query;
    if (toLine) keys.shift();
    for (const k of keys) {
      query += k;
      const hit = toLine || cmd.paletteMode === 'command' ? null : leaderCommand(commands, query, cmd.paletteLeader && query.length === 1);
      if (hit) return { hit, query, toLine, press };
    }
    return { hit: null, query, toLine, press };
  });
  onMount(() => {
    if (toLine) cmd.paletteMode = 'command';
    if (!hit) return;
    cmd.closePalette();
    hit.run();
  });
</script>

{#if !hit}
  <CommandPalette
    {commands}
    notes={notes.list}
    commandMode={cmd.paletteMode === 'command'}
    onex={cmd.runExLine}
    initialQuery={query}
    initialKeys={press}
    fromLeader={cmd.paletteLeader}
    oncommandmode={() => (cmd.paletteMode = 'command')}
    onnote={(id) => ws.openNote(id)}
    onfolder={(dir) => ws.explorer.open({ dir })}
    onclose={cmd.closePalette}
  />
{/if}
