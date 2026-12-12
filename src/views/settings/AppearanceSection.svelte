<script lang="ts">
  // Settings → Appearance: theme mode and palettes, legend, motion, and the
  // theme customisation ornaments (Personalização de tema: Divisor).
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import type { HrStyle, MotionSetting } from '../../lib/editor-settings.ts';
  import { theme } from '../../lib/theme.svelte.ts';
  import { themes, themeOrder } from '../../lib/themes.ts';
  import type { ThemeMode } from '../../lib/types.ts';
  import { checked, type ShowRow } from './form.ts';
  import { noteProps, type PropsPlace } from '../../lib/props/placement.svelte.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const { show }: { show: ShowRow } = $props();
  const s = $derived(editorSettings.value);

  const darkThemes = themeOrder.filter((n) => themes[n].isDark);
  const lightThemes = themeOrder.filter((n) => !themes[n].isDark);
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
    {#each [{ label: t.appearance.darkTheme, list: darkThemes, cur: theme.settings.darkName, set: (n: string) => theme.setDarkName(n) }, { label: t.appearance.lightTheme, list: lightThemes, cur: theme.settings.lightName, set: (n: string) => theme.setLightName(n) }] as grp (grp.label)}
      <div class="row stack">
        <div class="row-text"><span class="row-title">{grp.label}</span></div>
        <div class="swatches">
          {#each grp.list as name (name)}
            {@const th = themes[name]}
            <button type="button" class="swatch" class:on={grp.cur === name} aria-pressed={grp.cur === name} onclick={() => grp.set(name)}
              style="--sw-bg: {th.background}; --sw-fg: {th.text}; --sw-a: {th.primary}; --sw-b: {th.secondary}; --sw-c: {th.accent}; --sw-line: {th.border}">
              <span class="sw-preview"><span class="sw-bar"></span><span class="sw-bar short"></span><span class="sw-dots"><i></i><i></i><i></i></span></span>
              <span class="sw-name">{name}</span>
            </button>
          {/each}
        </div>
      </div>
    {/each}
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
