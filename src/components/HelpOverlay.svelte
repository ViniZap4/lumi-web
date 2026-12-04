<script lang="ts">
  // `?` overlay: the whole keymap on one sheet. j/k (↓/↑) scroll,
  // d/u (⌃d/⌃u) half a page, gg/G top/bottom; Esc, q, ? or any other
  // key closes it and focus returns to where it was.
  import { onMount, onDestroy, tick } from 'svelte';
  import { captureFocus } from '../lib/list-keys.ts';
  import { keymapFor, isSection } from '../lib/keymap-help.ts';
  import t from '../lib/i18n/catalog/shell.ts';
  import tc from '../lib/i18n/catalog/common.ts';
  interface Props {
    onclose: () => void;
    leader?: string;
    /** The section of the surface that opened it, shown first (Início
     *  opens on its own keys): a section id (`home`) or its pt-BR title. */
    first?: string;
  }
  const { onclose, leader = '\\', first }: Props = $props();
  const KEYMAP = $derived.by(() => {
    const all = keymapFor();
    const i = first ? all.findIndex((s) => isSection(s.id, first)) : -1;
    return i > 0 ? [all[i], ...all.slice(0, i), ...all.slice(i + 1)] : all;
  });

  let gridEl = $state<HTMLElement | null>(null);
  let sheetEl = $state<HTMLElement | null>(null);
  const restoreFocus = captureFocus();
  let lastG = 0;

  function scrollBy(dy: number | 'top' | 'bottom'): void {
    const el = gridEl;
    if (!el) return;
    if (dy === 'top') el.scrollTop = 0;
    else if (dy === 'bottom') el.scrollTop = el.scrollHeight;
    else el.scrollTop += dy;
  }

  function onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.key === 'Shift' || e.key === 'Meta' || e.key === 'Control' || e.key === 'Alt') return;
    const half = Math.max(80, (gridEl?.clientHeight ?? 400) / 2);
    const k = e.key;
    let scrolled = true;
    if (e.ctrlKey) {
      if (k === 'd') scrollBy(half);
      else if (k === 'u') scrollBy(-half);
      else return;
    } else if (k === 'j' || k === 'ArrowDown') scrollBy(48);
    else if (k === 'k' || k === 'ArrowUp') scrollBy(-48);
    else if (k === 'd' || k === 'PageDown' || k === ' ') scrollBy(half);
    else if (k === 'u' || k === 'PageUp') scrollBy(-half);
    else if (k === 'G' || k === 'End') scrollBy('bottom');
    else if (k === 'Home') scrollBy('top');
    else if (k === 'g') {
      const now = Date.now();
      if (now - lastG < 800) { scrollBy('top'); lastG = 0; } else lastG = now;
    } else scrolled = false;
    e.preventDefault();
    e.stopPropagation();
    if (!scrolled) onclose();
  }
  onMount(() => {
    window.addEventListener('keydown', onKey, true);
    void tick().then(() => sheetEl?.focus({ preventScroll: true }));
  });
  onDestroy(() => {
    window.removeEventListener('keydown', onKey, true);
    restoreFocus();
  });
</script>

<div class="ui-scrim" role="presentation" onclick={onclose}>
  <div class="ui-sheet settle help" role="dialog" aria-modal="true" aria-labelledby="help-title" tabindex="-1" data-testid="help" bind:this={sheetEl}>
    <header class="head">
      <span class="title" id="help-title">{t.help.title}</span>
      <span class="hint">{t.help.leader} <kbd>{leader === '<Space>' ? 'space' : leader}</kbd> · <kbd>j</kbd><kbd>k</kbd> {t.help.scroll} · {t.help.anyKeyCloses}</span>
      <button class="ui-btn ghost sm icon" type="button" aria-label={tc.action.close} onclick={onclose}>×</button>
    </header>
    <div class="grid" bind:this={gridEl}>
      {#each KEYMAP as sec (sec.id)}
        <section>
          <h3 class="ui-eyebrow">{sec.title}</h3>
          <dl>
            {#each sec.rows as [k, label] (k)}
              <dt>{k.replace('⟨leader⟩', leader === '<Space>' ? '␣' : leader)}</dt>
              <dd>{label}</dd>
            {/each}
          </dl>
        </section>
      {/each}
    </div>
  </div>
</div>

<style>
  .help { width: min(860px, 100%); max-height: 80vh; }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: var(--sp-4) var(--sp-5) var(--sp-2);
  }
  .title { font-weight: 650; font-size: var(--text-lg); }
  .head .hint { margin-left: auto; margin-right: var(--sp-2); }
  .hint { font-size: var(--text-xs); color: var(--color-text-dim); display: inline-flex; gap: 6px; align-items: center; }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: var(--sp-5) var(--sp-6);
    padding: var(--sp-3) var(--sp-5) var(--sp-5);
    overflow-y: auto;
  }
  h3 { color: var(--color-primary); margin-bottom: var(--sp-2); font-weight: 500; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 5px var(--sp-4); }
  dt { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--color-text); white-space: nowrap; }
  dd { font-size: var(--text-sm); color: var(--color-text-dim); }
</style>
