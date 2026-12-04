<script lang="ts">
  // Settings → Geral: what the app opens on launch (HOME.md, owner
  // 2026-12-03) and what a book opens on (SPEC-PARTE2 §2). Per device.
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import type { OnLaunch } from '../../lib/editor-settings.ts';
  import type { BookOpenMode } from '../../lib/book-home.ts';
  import type { ShowRow } from './form.ts';
  import type { LanguagePref } from '../../lib/i18n/locale.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const { show }: { show: ShowRow } = $props();
  const s = $derived(editorSettings.value);

  // [value, short segment label, full name (title)]
  const LAUNCH = $derived<[OnLaunch, string, string][]>([
    ['home', t.general.launch.home, t.general.launch.homeFull],
    ['last', t.general.launch.last, t.general.launch.lastFull],
  ]);
  const BOOK = $derived<[BookOpenMode, string, string][]>([
    ['root', t.general.book.root, t.general.book.rootFull],
    ['last_folder', t.general.book.lastFolder, t.general.book.lastFolderFull],
    ['last_note', t.general.book.lastNote, t.general.book.lastNoteFull],
  ]);
  // "Idioma / Language" (i18n glossary): applies live through App's effect.
  const LANGS = $derived<[LanguagePref, string][]>([
    ['auto', tc.language.auto],
    ['pt-BR', tc.language.ptBR],
    ['en', tc.language.en],
  ]);
</script>

<section class="group" aria-labelledby="sec-general">
  <h2 id="sec-general">{t.general.title}</h2>
  {#if show('onLaunch')}
    <div class="row">
      <div class="row-text">
        <span class="row-title">{t.general.launch.title}</span>
        <span class="row-desc">{@html t.general.launch.desc}</span>
      </div>
      <div class="ui-seg" data-testid="on-launch">
        {#each LAUNCH as [v, label, full] (v)}
          <button type="button" title={full} aria-pressed={s.onLaunch === v} onclick={() => editorSettings.update({ onLaunch: v })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('onBookOpen')}
    <div class="row">
      <div class="row-text">
        <span class="row-title">{t.general.book.title}</span>
        <span class="row-desc">{@html t.general.book.desc}</span>
      </div>
      <div class="ui-seg" data-testid="on-book-open">
        {#each BOOK as [v, label, full] (v)}
          <button type="button" title={full} aria-pressed={s.onBookOpen === v} onclick={() => editorSettings.update({ onBookOpen: v })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('language')}
    <div class="row">
      <div class="row-text">
        <span class="row-title">{tc.language.title}</span>
        <span class="row-desc">{tc.language.desc}</span>
      </div>
      <div class="ui-seg" data-testid="language">
        {#each LANGS as [v, label] (v)}
          <button type="button" lang={v === 'auto' ? undefined : v} aria-pressed={s.language === v} onclick={() => editorSettings.update({ language: v })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  /* Segments keep one line each; the row wraps under the text instead. */
  .ui-seg { flex: none; flex-wrap: wrap; max-width: 100%; }
  .ui-seg button { white-space: nowrap; }
</style>
