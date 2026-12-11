<script lang="ts">
  // The explorer's header: the "where you are" crumbs (Livros › book ›
  // folders; Livros opens Início, LUMI-144; the book crumb carries the
  // read-only seal, SPEC-PARTE2 §2.2), a pending key, and close.
  // On a sheet, an up button.
  import LvIcon from './LvIcon.svelte';
  import NoteIcon from '../NoteIcon.svelte';
  import { kinds } from '../../lib/kind-index.svelte.ts';
  import t from '../../lib/i18n/catalog/explorer.ts';
  import ReadOnlySeal from '../books/ReadOnlySeal.svelte';

  interface Props {
    /** The book (folder styles, SPEC-CORES-TIPOS §7.5). */
    vaultID?: string | null;
    sheet: boolean;
    crumbs: Array<{ name: string; path: string }>;
    dir: string;
    bookName: string;
    pending: string | null;
    onup: () => void;
    /** "Livros": Início on the open book. */
    onshelf: () => void;
    oncrumb: (path: string) => void;
    onclose: () => void;
  }
  const { vaultID = null, sheet, crumbs, dir, bookName, pending, onup, onshelf, oncrumb, onclose }: Props = $props();
  // A folder crumb with a style shows its toned icon; the rest keep the plain glyph.
  const styleOf = (path: string) => {
    const s = kinds.styleOf(vaultID, path, true);
    return s.icon !== 'folder' || s.tone !== 'muted' ? s : null;
  };
</script>

<header class="fx-head">
  {#if sheet}
    <button type="button" class="fx-up" onclick={onup} aria-label={dir ? t.head.up : t.head.switchBook}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  {/if}
  <nav class="fx-crumbs" aria-label={t.head.path} data-testid="fx-crumbs">
    <button type="button" class="fx-crumb" data-level="shelf" onclick={onshelf} title={t.head.shelfTitle}><LvIcon kind="shelf" />{t.head.shelf}</button>
    {#each crumbs as c, i (c.path)}
      <span class="fx-sep" aria-hidden="true">›</span>
      <button type="button" class="fx-crumb" data-level={i === 0 ? 'book' : 'folder'} aria-current={i === crumbs.length - 1 ? 'location' : undefined} onclick={() => oncrumb(c.path)}>{#if i > 0 && styleOf(c.path)}{@const fs = styleOf(c.path)!}<span class="fx-crumb-ic" data-styled="true"><NoteIcon kind={fs.icon} tone={fs.tone} size={12} /></span>{:else}<LvIcon kind={i === 0 ? 'book' : 'folder'} />{/if}{i === 0 ? bookName : c.name}{#if i === 0}<ReadOnlySeal {vaultID} size={10} />{/if}</button>
    {/each}
  </nav>
  {#if pending}<span class="fx-pending mono">{pending}</span>{/if}
  <button class="ui-btn ghost sm icon" type="button" onclick={onclose} aria-label={t.head.close}>
    <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
  </button>
</header>

<style>
  .fx-head {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    height: 44px;
    padding: 0 var(--sp-2) 0 var(--sp-4);
    border-bottom: 1px solid var(--hairline-soft);
  }
  :global(.fx.sheet) .fx-head { height: 48px; background: transparent; }
  .fx-up { flex: none; display: grid; place-items: center; width: 36px; height: 36px; margin-left: -6px; border: none; border-radius: var(--radius); background: transparent; color: var(--color-text); cursor: pointer; }
  .fx-up:active { background: var(--tint-active); }
  .fx-crumbs { flex: 1; min-width: 0; display: flex; align-items: center; gap: 2px; overflow-x: auto; white-space: nowrap; scrollbar-width: none; font-size: var(--text-sm); }
  .fx-crumb { border: none; background: transparent; color: var(--ink-3); padding: 3px 6px; border-radius: var(--radius-sm); cursor: pointer; font-size: inherit; transition: background var(--dur-tap) var(--ease), color var(--dur-fade) var(--ease); }
  .fx-crumb:hover { background: var(--tint-hover); color: var(--color-text); }
  .fx-crumb[aria-current='location'] { color: var(--color-text); font-weight: 600; animation: crumb-in var(--spring-gentle-ms) var(--spring-gentle) both; }
  @keyframes crumb-in { from { opacity: 0; transform: translateX(-4px); } }
  .fx-sep { color: var(--ink-4); }
  .fx-pending { color: var(--color-warning); font-size: var(--text-xs); }
  .mono { font-family: var(--font-mono); }
  .fx-crumb { display: inline-flex; align-items: center; gap: 5px; }
  .fx-crumb :global(.lv-ic) { color: var(--ink-4); }
  .fx-crumb[data-level='shelf'] :global(.lv-ic), .fx-crumb[data-level='book'] :global(.lv-ic) { color: var(--accent); }
  .fx-crumb[data-level='folder'] :global(.lv-ic) { color: var(--color-secondary); }
  .fx-crumb-ic { display: inline-flex; }
</style>
