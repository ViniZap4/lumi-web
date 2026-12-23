<script lang="ts">
  // Settings → Appearance: the themes.
  import { theme } from '../../lib/theme.svelte.ts';
  import { findBuiltin, swatchOf, textOf, themeFamilies } from '../../lib/themes/catalogue.ts';
  import { ownThemes } from '../../lib/themes/own.svelte.ts';
  import { unpack, type PackedTheme, type ThemeSlot } from '../../lib/themes.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tt from '../../lib/i18n/catalog/theme.ts';
  import tf from '../../lib/i18n/catalog/themeFile.ts';
  import type { ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  import OwnThemes from './OwnThemes.svelte';

  const { show, onpick = (slot, x) => theme.choose(slot, x) }: { show: ShowRow; onpick?: (slot: ThemeSlot, x: PackedTheme) => void } = $props();

  let query = $state('');
  const lists = $derived({ dark: themeFamilies('dark', query, ownThemes.choices), light: themeFamilies('light', query, ownThemes.choices) });
  const found = $derived([...lists.dark, ...lists.light].reduce((n, f) => n + f.themes.length, 0));
  /** The id the lists mark: a file's own, else the built-in's current one. */
  const idOf = (stored: string): string | undefined => (ownThemes.choices.some((x) => x.id === stored) ? stored : findBuiltin(stored)?.id);

  // Files dropped here are themes; anywhere else they keep their meaning.
  let own = $state<OwnThemes | null>(null);
  let over = $state(false);
  const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files');
  function drag(e: DragEvent): void {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    over = true;
  }
  function drop(e: DragEvent): void {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    over = false;
    void own?.take([...e.dataTransfer!.files]);
  }
</script>

<section class="group" aria-labelledby="sec-appearance">
  <h2 id="sec-appearance">{t.appearance.title}</h2>
  {#if show('themes')}
    <!-- The keyboard's way is the button inside. -->
    <div class="theme-files" class:over role="presentation" ondragover={drag} ondragleave={() => (over = false)} ondrop={drop}>
    <OwnThemes bind:this={own} />
    <div class="themes">
      <input class="ui-input theme-filter" type="search" bind:value={query} placeholder={tt.filter} aria-label={tt.filter} data-testid="theme-filter" />
      <p class="row-desc sw-found" role="status">{query.trim() ? (found ? plural(tt.found, found) : tt.none) : ''}</p>
      {#each [['dark', t.appearance.darkTheme, theme.settings.darkName], ['light', t.appearance.lightTheme, theme.settings.lightName]] as const as [slot, label, stored] (slot)}
        {@const families = lists[slot]}
        {@const chosen = idOf(stored)}
        {@const missing = theme.missing(slot)}
        <!-- One Tab stop per list: the chosen theme, else the first; j/k walk. -->
        {@const stop = families.some((f) => f.themes.some((x) => x.id === chosen)) ? chosen : families[0]?.themes[0].id}
        <div class="row stack" data-slot={slot}>
          <div class="row-text"><span class="row-title">{label}</span>{#if missing}<span class="row-desc" data-testid="theme-missing">{fmt(tf.notices.missing, { id: missing.slice(0, 40) })}</span>{/if}</div>
          {#each families as f (f.id)}
            <div class="swatches" role="group" aria-label="{label}: {f.label}">
              <span class="sw-family" aria-hidden="true">{f.label}</span>
              {#each f.themes as x (x.id)}
                {@const c = unpack(x.id, x.colors)}
                <button type="button" class="swatch" class:on={chosen === x.id} aria-pressed={chosen === x.id} tabindex={stop === x.id ? 0 : -1} title={x.description && textOf(x.description)} onclick={() => chosen !== x.id && onpick(slot, x)}
                  style:--sw-bg={c.background} style:--sw-fg={c.text} style:--sw-line={c.border}>
                  <span class="sw-preview"><span class="sw-bar"></span><span class="sw-bar short"></span><span class="sw-dots">{#each swatchOf(x).slice(0, 3) as color, i (i)}<i style:background={color}></i>{/each}</span></span>
                  <span class="sw-name">{textOf(x.name)}</span>
                </button>
              {/each}
            </div>
          {/each}
        </div>
      {/each}
    </div>
    </div>
  {/if}
</section>

<style>
  .theme-files { border-radius: var(--radius); outline: 2px dashed transparent; outline-offset: 6px; }
  .theme-files.over { outline-color: var(--color-primary); }
</style>
