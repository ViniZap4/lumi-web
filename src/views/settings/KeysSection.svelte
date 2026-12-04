<script lang="ts">
  // Settings → Keys: pane navigation, preview and hover toggles, and the
  // keymap reference.
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { keymapFor } from '../../lib/keymap-help.ts';
  import { checked, type ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const { show }: { show: ShowRow } = $props();
  const s = $derived(editorSettings.value);
  // Derived: the keymap reference may follow the active language.
  const KEYMAP = $derived(keymapFor());
</script>

<section class="group" aria-labelledby="sec-keys">
  <h2 id="sec-keys">{t.keys.title}</h2>
  {#if show('keysLegend')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.keys.legend.title}</span><span class="row-desc">{@html t.keys.legend.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.legend} onchange={(e) => editorSettings.update({ legend: checked(e) })} />
    </label>
  {/if}
  {#if show('paneNav')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.keys.paneNav.title}</span><span class="row-desc">{@html t.keys.paneNav.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.paneNav} onchange={(e) => editorSettings.update({ paneNav: checked(e) })} data-testid="pane-nav-toggle" />
    </label>
  {/if}
  {#if show('previewCursor')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.keys.previewCursor.title}</span><span class="row-desc">{@html t.keys.previewCursor.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.previewCursorSync} onchange={(e) => editorSettings.update({ previewCursorSync: checked(e) })} data-testid="preview-cursor-toggle" />
    </label>
  {/if}
  {#if show('hoverPreview')}
    <label class="row">
      <div class="row-text"><span class="row-title">{t.keys.hover.title}</span><span class="row-desc">{@html t.keys.hover.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.hoverPreview} onchange={(e) => editorSettings.update({ hoverPreview: checked(e) })} data-testid="hover-preview-toggle" />
    </label>
  {/if}
  {#if show('keymap')}
    <div class="keymap">
      {#each KEYMAP as sec (sec.title)}
        <div class="km-sec">
          <h3 class="ui-eyebrow">{sec.title}</h3>
          <dl>
            {#each sec.rows as [k, label] (k)}
              <dt class="mono">{k}</dt>
              <dd>{label}</dd>
            {/each}
          </dl>
        </div>
      {/each}
    </div>
  {/if}
</section>
