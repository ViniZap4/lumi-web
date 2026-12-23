<script lang="ts">
  // Settings → Editor: the one option that is not a registry row.
  import { editorSettings } from '../../lib/editor-settings.svelte.ts';
  import { checked, type ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const te = $derived(t.editor);

  const { show }: { show: ShowRow } = $props();
  const s = $derived(editorSettings.value);
</script>

<section class="group" aria-labelledby="sec-editor">
  <h2 id="sec-editor">{te.title}</h2>
  {#if show('readable')}
    <label class="row">
      <div class="row-text"><span class="row-title">{te.readable.title}</span><span class="row-desc">{te.readable.desc}</span></div>
      <input type="checkbox" class="ui-switch" checked={s.readableWidth} onchange={(e) => editorSettings.update({ readableWidth: checked(e) })} />
    </label>
  {/if}
</section>
