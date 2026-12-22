<script lang="ts">
  // Settings → Editor: editing mode, split preview, fonts, widths.
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { FONT_SIZE_MIN, FONT_SIZE_MAX, TAB_SIZES, type EditorSettings, type LinkFormat, type ReadingWidth } from '../../lib/editor-settings.ts';
  import { setLinkFavicons } from '../../lib/favicons.ts';
  import { effectiveSettings } from '../../lib/vim-config.ts';
  import { keyLabel } from '../../lib/platform.ts';
  import OverriddenBadge from './OverriddenBadge.svelte';
  import { num, checked, type ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  const te = $derived(t.editor);

  const { show }: { show: ShowRow } = $props();
  const s = $derived(editorSettings.value);
  const eff = $derived(effectiveSettings(s));
  const over = (k: keyof EditorSettings) => eff.overridden.includes(k);
</script>

<section class="group" aria-labelledby="sec-editor">
  <h2 id="sec-editor">{te.title}</h2>
  {#if show('editMode')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.editMode.title}</span><span class="row-desc">{@html fmt(te.editMode.desc, { key: keyLabel('⌘⇧E') })}</span></div>
      <div class="ui-seg">
        <button type="button" aria-pressed={s.editMode === 'live'} onclick={() => editorSettings.update({ editMode: 'live' })}>{te.editMode.live}</button>
        <button type="button" aria-pressed={s.editMode === 'source'} onclick={() => editorSettings.update({ editMode: 'source' })}>{te.editMode.source}</button>
      </div>
    </div>
  {/if}
  {#if show('previewSplit')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.previewSplit.title}</span><span class="row-desc">{@html fmt(te.previewSplit.desc, { key: keyLabel('⌘⌥P') })}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.previewSplit} onchange={(e) => editorSettings.update({ previewSplit: checked(e) })} data-testid="preview-split-toggle" />
    </label>
  {/if}
  {#if show('suggest')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.suggestSource.title}</span><span class="row-desc">{@html te.suggestSource.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.suggestSource} onchange={(e) => editorSettings.update({ suggestSource: checked(e) })} data-testid="suggest-source-toggle" />
    </label>
    <label class="row">
      <div class="row-text"><span class="row-title">{te.suggestLive.title}</span><span class="row-desc">{@html fmt(te.suggestLive.desc, { key: keyLabel('⌘K') })}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.suggestLive} onchange={(e) => editorSettings.update({ suggestLive: checked(e) })} data-testid="suggest-live-toggle" />
    </label>
    <label class="row sub">
      <div class="row-text"><span class="row-title">{te.suggestWords.title}</span><span class="row-desc">{@html te.suggestWords.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.suggestWords} disabled={!s.suggestSource && !s.suggestLive} onchange={(e) => editorSettings.update({ suggestWords: checked(e) })} data-testid="suggest-words-toggle" />
    </label>
    <label class="row sub">
      <div class="row-text"><span class="row-title">{te.suggestSnippets.title}</span><span class="row-desc">{@html te.suggestSnippets.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.suggestSnippets} disabled={!s.suggestSource && !s.suggestLive} onchange={(e) => editorSettings.update({ suggestSnippets: checked(e) })} data-testid="suggest-snippets-toggle" />
    </label>
    <label class="row sub">
      <div class="row-text"><span class="row-title">{te.suggestClosers.title}</span><span class="row-desc">{@html te.suggestClosers.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.suggestClosers} disabled={!s.suggestSource && !s.suggestLive} onchange={(e) => editorSettings.update({ suggestClosers: checked(e) })} data-testid="suggest-closers-toggle" />
    </label>
  {/if}
  {#if show('linkFormat')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.linkFormat.title}</span><span class="row-desc">{@html te.linkFormat.desc}</span></div>
      <div class="ui-seg" data-testid="link-format">
        {#each [['markdown', te.linkFormat.markdown], ['wiki', te.linkFormat.wiki]] as [v, label] (v)}
          <button type="button" aria-pressed={s.linkFormat === v} onclick={() => editorSettings.update({ linkFormat: v as LinkFormat })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('reminders')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.reminders.title}</span><span class="row-desc">{@html te.reminders.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.reminders} onchange={(e) => editorSettings.update({ reminders: checked(e) })} data-testid="reminders-toggle" />
    </label>
  {/if}
  {#if show('linkFavicons')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.favicons.title}</span><span class="row-desc">{te.favicons.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.linkFavicons} onchange={(e) => { editorSettings.update({ linkFavicons: checked(e) }); setLinkFavicons(checked(e)); }} data-testid="link-favicons-toggle" />
    </label>
  {/if}
  {#if show('openIn')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.openIn.title}</span><span class="row-desc">{@html te.openIn.desc}</span></div>
      <div class="ui-seg">
        <button type="button" aria-pressed={s.openIn === 'reading'} onclick={() => editorSettings.update({ openIn: 'reading' })}>{te.openIn.reading}</button>
        <button type="button" aria-pressed={s.openIn === 'editing'} onclick={() => editorSettings.update({ openIn: 'editing' })}>{te.openIn.editor}</button>
      </div>
    </div>
  {/if}
  {#if show('prose')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.prose.title}</span><span class="row-desc">{te.prose.desc}</span></div>
      <div class="ui-seg">
        <button type="button" aria-pressed={s.proseFont === 'sans'} onclick={() => editorSettings.update({ proseFont: 'sans' })} style="font-family: var(--font-sans)">{te.prose.sans}</button>
        <button type="button" aria-pressed={s.proseFont === 'serif'} onclick={() => editorSettings.update({ proseFont: 'serif' })} style="font-family: var(--font-serif)">{te.prose.serif}</button>
        <button type="button" aria-pressed={s.proseFont === 'mono'} onclick={() => editorSettings.update({ proseFont: 'mono' })} style="font-family: var(--font-mono)">{te.prose.mono}</button>
      </div>
    </div>
  {/if}
  {#if show('readingWidth')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.readingWidth.title}</span><span class="row-desc">{te.readingWidth.desc}</span></div>
      <div class="ui-seg" data-testid="reading-width">
        {#each [['narrow', te.readingWidth.narrow], ['medium', te.readingWidth.medium], ['wide', te.readingWidth.wide], ['full', te.readingWidth.full]] as [v, label] (v)}
          <button type="button" aria-pressed={s.readingWidth === v} onclick={() => editorSettings.update({ readingWidth: v as ReadingWidth })}>{label}</button>
        {/each}
      </div>
    </div>
  {/if}
  {#if show('density')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.density.title}</span><span class="row-desc">{te.density.desc}</span></div>
      <div class="ui-seg" data-testid="density">
        <button type="button" aria-pressed={s.density === 'comfortable'} onclick={() => editorSettings.update({ density: 'comfortable' })}>{te.density.comfortable}</button>
        <button type="button" aria-pressed={s.density === 'compact'} onclick={() => editorSettings.update({ density: 'compact' })}>{te.density.compact}</button>
      </div>
    </div>
  {/if}
  {#if show('fontSize')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.fontSize.title}</span><span class="row-desc">{te.fontSize.desc}</span></div>
      <div class="range">
        <input id="es-font" type="range" min={FONT_SIZE_MIN} max={FONT_SIZE_MAX} step="1" value={s.fontSize}
          aria-label={te.fontSize.title} oninput={(e) => editorSettings.update({ fontSize: num(e) })} />
        <span class="value">{s.fontSize}px</span>
      </div>
    </div>
  {/if}
  {#if show('readable')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.readable.title}</span><span class="row-desc">{te.readable.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.readableWidth} onchange={(e) => editorSettings.update({ readableWidth: checked(e) })} />
    </label>
  {/if}
  {#if show('wrap')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.wrap.title} <OverriddenBadge k="lineWrapping" /></span></div>
      <input type="checkbox" class="ui-switch" checked={eff.lineWrapping} disabled={over('lineWrapping')} onchange={(e) => editorSettings.update({ lineWrapping: checked(e) })} />
    </label>
  {/if}
  {#if show('gutter')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.lineNumbers.title} <OverriddenBadge k="lineNumbers" /></span></div>
      <input type="checkbox" class="ui-switch" checked={eff.lineNumbers} disabled={over('lineNumbers')} onchange={(e) => editorSettings.update({ lineNumbers: checked(e) })} />
    </label>
    <label class="row">
      <div class="row-text"><span class="row-title">{te.relative.title} <OverriddenBadge k="relativeLineNumbers" /></span><span class="row-desc">{@html te.relative.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={eff.relativeLineNumbers} disabled={over('relativeLineNumbers')} onchange={(e) => editorSettings.update({ relativeLineNumbers: checked(e) })} />
    </label>
    <label class="row">
      <div class="row-text"><span class="row-title">{te.numbersInLive.title}</span><span class="row-desc">{te.numbersInLive.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={eff.lineNumbersInLive} disabled={!eff.lineNumbers && !eff.relativeLineNumbers} onchange={(e) => editorSettings.update({ lineNumbersInLive: checked(e) })} />
    </label>
  {/if}
  {#if show('tabSize')}
    <div class="row">
      <div class="row-text"><span class="row-title">{te.tabSize.title} <OverriddenBadge k="tabSize" /></span><span class="row-desc">{over('tabSize') ? `tabstop=${eff.tabSize}, shiftwidth=${eff.indentWidth}` : te.tabSize.desc}</span></div>
      <div class="ui-seg">
        {#each TAB_SIZES as n (n)}
          <button type="button" disabled={over('tabSize')} aria-pressed={eff.tabSize === n} onclick={() => editorSettings.update({ tabSize: n })}>{n}</button>
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  /* Sub-toggles of the two suggestion rows. */
  .row.sub { padding-left: var(--sp-5); }
</style>
