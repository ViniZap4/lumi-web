<script lang="ts">
  // Configurações do livro → Pastas → "Estilo das pastas" (SPEC-CORES-TIPOS
  // §7, §11 `books.explorer.folders`): every styled folder with its icon,
  // colour and inheritance; an entry whose folder no longer exists reads
  // "pasta ausente" with Remover. Styles are picked with `s` in the
  // explorer; here a book admin removes them (one settings write each).
  // Part of the lazy Pastas tab.
  import NoteIcon from '../NoteIcon.svelte';
  import { notes } from '../../lib/notes.svelte.ts';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import { folderStyle } from '../../lib/kindstyle.ts';
  import { existingFolders, saveFolderStyles, setFolderStyle } from '../../lib/folder-styles.ts';
  import { isStrongTone, validTone } from '../../lib/tones.ts';
  import t from '../../lib/i18n/catalog/folderStyle.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    vaultID: string;
    canEdit: boolean;
    /** Open the explorer at a folder (closes the settings). */
    onopen?: (path: string) => void;
  }
  const { vaultID, canEdit, onopen }: Props = $props();

  const list = $derived(kinds.folders(vaultID));
  const present = $derived(existingFolders(notes.list.map((n) => n.path || n.id + '.md')));
  let busy = $state<string | null>(null);
  let error = $state<string | null>(null);

  function toneName(v: string | undefined): string {
    if (!v || !validTone(v)) return t.none;
    if (/^[1-6]$/.test(v)) return fmt(t.tones.palette, { n: v });
    if (isStrongTone(v)) return fmt(t.tones.strong, { tone: (t.tones as Record<string, string>)[v.slice(0, -7)] ?? v });
    return (t.tones as Record<string, string>)[v] ?? v;
  }
  const iconName = (v: string | undefined): string => (t.icons as Record<string, string>)[v ?? 'folder'] ?? t.icons.folder;

  async function remove(path: string): Promise<void> {
    if (!canEdit || busy) return;
    busy = path;
    error = null;
    const r = await saveFolderStyles(vaultID, setFolderStyle(list, path, null));
    busy = null;
    if (!r.ok) error = fmt(t.saveError, { reason: r.message });
  }
</script>

<section class="fstyles" aria-labelledby="fstyles-h" data-testid="folder-styles-settings">
  <h3 id="fstyles-h">{t.section.title}</h3>
  <p class="hint">{t.section.hint}</p>
  {#if list.length}
    <ul class="rows">
      {#each list as e (e.path)}
        {@const st = folderStyle(e.path, list)}
        {@const missing = !present.has(e.path)}
        <li class="row" class:missing data-testid="folder-style-row">
          <span class="ic"><NoteIcon kind={st.icon} tone={st.tone} size={15} /></span>
          {#if onopen && !missing}
            <button type="button" class="path linkish" onclick={() => onopen(e.path)} title={t.section.open}>{e.path}/</button>
          {:else}
            <span class="path">{e.path}/</span>
          {/if}
          <span class="meta">{toneName(e.tone)} · {iconName(e.icon)}{#if e.tone} · {e.inherit === false ? t.section.onlyThis : t.section.withSub}{/if}</span>
          {#if missing}<span class="badge">{t.section.missing}</span>{/if}
          <span class="sp"></span>
          {#if canEdit}
            <button class="ui-btn ghost sm" type="button" disabled={!!busy} onclick={() => remove(e.path)} aria-label={fmt(t.section.removeAria, { path: e.path })}>{t.section.remove}</button>
          {/if}
        </li>
      {/each}
    </ul>
  {:else}
    <p class="hint">{t.section.none}</p>
  {/if}
  {#if !canEdit}<p class="hint">{t.denied}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  .fstyles { margin-top: var(--sp-4); }
  h3 { margin: 0 0 var(--sp-1); font-size: var(--text-md); }
  .hint { color: var(--ink-3); font-size: var(--text-sm); margin: 0 0 var(--sp-2); line-height: 1.45; }
  .error { color: var(--color-error); font-size: var(--text-sm); margin: 4px 0 0; }
  .rows { list-style: none; margin: 0 0 var(--sp-2); padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .row { display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 2px 8px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); }
  .row.missing .path { color: var(--ink-3); text-decoration: line-through; }
  .ic { display: inline-flex; }
  .path { font-size: var(--text-sm); font-weight: 550; }
  .linkish { border: none; background: transparent; padding: 0; color: inherit; cursor: pointer; font: inherit; font-weight: 550; }
  .linkish:hover, .linkish:focus-visible { text-decoration: underline; }
  .meta { font-size: var(--text-xs); color: var(--ink-3); }
  .badge { font-size: var(--text-2xs); color: var(--color-warning); border: 1px solid currentColor; border-radius: var(--radius-xs); padding: 0 5px; }
  .sp { flex: 1; }
</style>
