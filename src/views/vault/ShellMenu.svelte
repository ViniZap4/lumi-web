<script lang="ts">
  // The book shell's context menu (the open note, or a wikilink in it):
  // its items and the menu itself, one lazy chunk (chunks.ts).
  import { onMount, tick, untrack } from 'svelte';
  import ContextMenu from '../../components/ContextMenu.svelte';
  import { menuFor, type MenuItem } from '../../lib/context-actions.ts';
  import tS from '../../lib/i18n/catalog/shell.ts';
  import { useWorkspace } from './context.ts';
  import type { MenuState } from './commands.svelte.ts';

  const { menu }: { menu: MenuState } = $props();
  const { cmd } = useWorkspace();

  const items: MenuItem[] = $derived(
    menu.link ? [{ id: 'convertLink', label: tS.menu.convertLink, keys: '', action: 'convertLink' }] : menuFor(menu.entry, menu.ctx),
  );

  // Keys pressed while this chunk loaded act on the menu now.
  const early = untrack(() => cmd.early.splice(0));
  onMount(() => {
    if (!early.length) return;
    void tick().then(() => {
      for (const key of early) {
        const at = cmd.menu && document.querySelector('[data-testid="context-menu"]');
        if (!at) return;
        at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      }
    });
  });
</script>

<ContextMenu x={menu.x} y={menu.y} {items} title={menu.title} onrun={cmd.runMenu} onclose={() => (cmd.menu = null)} />
