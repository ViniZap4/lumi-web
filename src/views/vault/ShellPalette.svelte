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
  // would, after the letters it opens with: a first `;` is the command line,
  // a whole leader sequence runs its command, the rest is the query; Enter
  // and the arrows act on it. What follows a whole sequence (`Space n n
  // Title`) is dropped: the command opens its own lazy view (explorer, dialog,
  // editor), there is no telling when it has the keyboard or what a key does
  // in it, and text typed blind could edit the note instead.
  const { hit, query, toLine, press, edited } = untrack(() => {
    const { chars, press, edited, lost } = typedAhead(cmd.takeEarly(), cmd.paletteQuery);
    const toLine = chars[0] === ';' && cmd.paletteMode === 'all';
    if (toLine) chars.shift();
    let query = '';
    for (const k of chars) {
      query += k;
      const hit = toLine || lost || cmd.paletteMode === 'command' ? null : leaderCommand(commands, query, cmd.paletteLeader && !edited && query.length === 1);
      if (hit) return { hit, query, toLine, press, edited };
    }
    return { hit: null, query, toLine, press, edited };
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
    notes={ws.locked ? [] : notes.list}
    commandMode={cmd.paletteMode === 'command'}
    onex={cmd.runExLine}
    initialQuery={query}
    initialKeys={press}
    fromLeader={cmd.paletteLeader && !edited}
    oncommandmode={() => (cmd.paletteMode = 'command')}
    onnote={(id) => ws.openNote(id)}
    onfolder={(dir) => ws.explorer.open({ dir })}
    onclose={cmd.closePalette}
  />
{/if}
