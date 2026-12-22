<script lang="ts">
  // The book shell's context menu (the open note, or a wikilink in it):
  // its items and the menu itself, one lazy chunk (chunks.ts).
  import { onMount, tick, untrack } from 'svelte';
  import ContextMenu from '../../components/ContextMenu.svelte';
  import { menuFor, type MenuItem } from '../../lib/context-actions.ts';
  import { keyAgain } from '../../lib/palette.ts';
  import tS from '../../lib/i18n/catalog/shell.ts';
  import { useWorkspace } from './context.ts';
  import type { MenuState } from './commands.svelte.ts';

  const { menu }: { menu: MenuState } = $props();
  const { cmd } = useWorkspace();

  const items: MenuItem[] = $derived(
    menu.link ? [{ id: 'convertLink', label: tS.menu.convertLink, keys: '', action: 'convertLink' }] : menuFor(menu.entry, menu.ctx),
  );

  /** ContextMenu closes, then runs: what the item acts on. */
  let closed: MenuState | null = null;

  // Keys pressed while this chunk loaded act on the menu now.
  const early = untrack(() => cmd.early.splice(0));
  onMount(() => {
    if (!early.length) return;
    void tick().then(() => {
      for (const key of early) {
        const at = cmd.menu && document.querySelector('[data-testid="context-menu"]');
        // After a key that was lost, the row it left the cursor on is unknown.
        if (!at || key === 'Unidentified') return;
        at.dispatchEvent(keyAgain(key));
        if (key === 'Enter') return;
      }
    });
  });
</script>

<ContextMenu x={menu.x} y={menu.y} {items} title={menu.title} onrun={(it) => cmd.runMenu(it, closed)} onclose={() => { closed = menu; cmd.menu = null; }} />
