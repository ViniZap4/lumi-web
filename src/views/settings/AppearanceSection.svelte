<script lang="ts">
  // Settings → Appearance: theme mode and palettes, legend, motion, and the
  // theme customisation ornaments (Personalização de tema: Divisor).
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import type { HrStyle, MotionSetting } from '../../lib/editor-settings.ts';
  import { theme } from '../../lib/theme.svelte.ts';
  import { findBuiltin, swatchOf, textOf, themeFamilies } from '../../lib/themes/catalogue.ts';
  import { unpack } from '../../lib/themes.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import tt from '../../lib/i18n/catalog/theme.ts';
  import type { ThemeMode } from '../../lib/types.ts';
  import { checked, type ShowRow } from './form.ts';
  import { noteProps, type PropsPlace } from '../../lib/props/placement.svelte.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const { show }: { show: ShowRow } = $props();
  const s = $derived(editorSettings.value);

  let query = $state('');
  const found = $derived([...themeFamilies('dark', query), ...themeFamilies('light', query)].reduce((n, f) => n + f.themes.length, 0));
  const MODES: ThemeMode[] = ['auto', 'dark', 'light'];
</script>

<section class="group" aria-labelledby="sec-appearance">
  <h2 id="sec-appearance">{t.appearance.title}</h2>
  {#if show('themeMode')}
    <div class="row">
      <div class="row-text"><span class="row-title">{t.appearance.theme.title}</span><span class="row-desc">{t.appearance.theme.desc}</span></div>
      <div class="ui-seg">
        {#each MODES as m (m)}
          <button type="button" aria-pressed={theme.settings.mode === m} onclick={() => theme.setMode(m)}>{t.appearance.modes[m]}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('themes')}
    <div class="themes">
      <input class="ui-input theme-filter" type="search" bind:value={query} placeholder={tt.filter} aria-label={tt.filter} data-testid="theme-filter" />
      <p class="row-desc sw-found" role="status">{query.trim() ? (found ? plural(tt.found, found) : tt.none) : ''}</p>
      {#each [['dark', t.appearance.darkTheme, theme.settings.darkName], ['light', t.appearance.lightTheme, theme.settings.lightName]] as const as [slot, label, stored] (slot)}
        {@const families = themeFamilies(slot, query)}
        {@const chosen = findBuiltin(stored)?.id}
        {@const missing = theme.missing(slot)}
        <!-- One Tab stop per list: the chosen theme, else the first; j/k walk. -->
        {@const stop = families.some((f) => f.themes.some((x) => x.id === chosen)) ? chosen : families[0]?.themes[0].id}
        <div class="row stack">
          <div class="row-text"><span class="row-title">{label}</span>{#if missing}<span class="row-desc" data-testid="theme-missing">{fmt(tt.missing, { id: missing.slice(0, 40) })}</span>{/if}</div>
          {#each families as f (f.id)}
            <div class="swatches" role="group" aria-label="{label}: {f.label}">
              <span class="sw-family" aria-hidden="true">{f.label}</span>
              {#each f.themes as x (x.id)}
                {@const c = unpack(x.id, x.colors)}
                <button type="button" class="swatch" class:on={chosen === x.id} aria-pressed={chosen === x.id} tabindex={stop === x.id ? 0 : -1} title={x.description && textOf(x.description)} onclick={() => theme.choose(slot, x)}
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
  {/if}
  {#if show('legend')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.appearance.legend.title}</span><span class="row-desc">{@html t.appearance.legend.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.legend} onchange={(e) => editorSettings.update({ legend: checked(e) })} data-testid="legend-toggle" />
    </label>
  {/if}
  {#if show('kindTones')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.appearance.kindTones.title}</span><span class="row-desc">{t.appearance.kindTones.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.kindTones} onchange={(e) => editorSettings.update({ kindTones: checked(e) })} data-testid="kind-tones-toggle" />
    </label>
  {/if}
  {#if show('linkKindIcons')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.appearance.linkKindIcons.title}</span><span class="row-desc">{t.appearance.linkKindIcons.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.linkKindIcons} onchange={(e) => editorSettings.update({ linkKindIcons: checked(e) })} data-testid="link-kind-icons-toggle" />
    </label>
  {/if}
  {#if show('noteProps')}
    <div class="row">
      <div class="row-text"><span class="row-title">{t.appearance.noteProps.title}</span><span class="row-desc">{t.appearance.noteProps.desc}</span></div>
      <div class="ui-seg" data-testid="note-props-place">
        {#each [['line', t.appearance.noteProps.line], ['lateral', t.appearance.noteProps.lateral]] as [v, label] (v)}
          <button type="button" aria-pressed={noteProps.place === v} onclick={() => noteProps.setPlace(v as PropsPlace)}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('divider')}
    <div class="row">
      <div class="row-text"><span class="row-title">{t.appearance.divider.title}</span><span class="row-desc">{@html t.appearance.divider.desc}</span></div>
      <div class="ui-seg" data-testid="hr-style">
        {#each [['line', t.appearance.divider.line], ['gradient', t.appearance.divider.gradient]] as [v, label] (v)}
          <button type="button" aria-pressed={s.hrStyle === v} onclick={() => editorSettings.update({ hrStyle: v as HrStyle })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('motion')}
    <div class="row">
      <div class="row-text"><span class="row-title">{t.appearance.motion.title}</span><span class="row-desc">{t.appearance.motion.desc}</span></div>
      <div class="ui-seg" data-testid="motion-level">
        {#each [['full', t.appearance.motion.full], ['soft', t.appearance.motion.soft], ['reduced', t.appearance.motion.reduced]] as [v, label] (v)}
          <button type="button" aria-pressed={s.motion === v} onclick={() => editorSettings.update({ motion: v as MotionSetting })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
</section>
