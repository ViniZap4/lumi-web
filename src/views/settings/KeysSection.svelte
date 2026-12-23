<script lang="ts">
  // Settings → Keys: the keymap reference.
  import { keymapFor } from '../../lib/keymap-help.ts';
  import type { ShowRow } from './form.ts';
  import t from '../../lib/i18n/catalog/settings.ts';

  const { show }: { show: ShowRow } = $props();
  // Derived: the keymap reference may follow the active language.
  const KEYMAP = $derived(keymapFor());
</script>

<section class="group" aria-labelledby="sec-keys">
  <h2 id="sec-keys">{t.keys.title}</h2>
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
