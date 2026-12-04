<script lang="ts">
  // ".vimrc" next to a setting your .vimrc overrides while vim is on.
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import type { EditorSettings } from '../../lib/editor-settings.ts';
  import { effectiveSettings } from '../../lib/vim-config.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const { k }: { k: keyof EditorSettings } = $props();
  const over = $derived(effectiveSettings(editorSettings.value).overridden.includes(k));
</script>

{#if over}<span class="badge" title={t.vim.overridden}>.vimrc</span>{/if}
