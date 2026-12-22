<script lang="ts">
  import tt from '../lib/i18n/catalog/theme.ts';
  import tf from '../lib/i18n/catalog/themeFile.ts';
  // ThemePickerModal — opens off uiState.themePickerOpen. Three
  // sections: mode (dark/light/auto), the dark-theme list, and the
  // light-theme list. Clicking a row calls into the ThemeStore which
  // persists + applies immediately, so selection feels modeless (no
  // separate save step). Escape closes; click on the overlay closes;
  // the close button does the same.
  //
  // Why we render BOTH lists regardless of mode: mode=auto follows
  // the OS, so users routinely want to set both halves at once. Dim
  // the inactive list so it's clear which one applies right now.

  import { onMount, onDestroy, tick } from 'svelte';
  import { captureFocus, newChord, rovingKey, trapTab } from '../lib/list-keys.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  import { findBuiltin, swatchOf, textOf, themeFamilies } from '../lib/themes/catalogue.ts';
  import { theme } from '../lib/theme.svelte.ts';
  import { ownThemes } from '../lib/themes/own.svelte.ts';
  import { uiState } from '../lib/uistate.svelte.ts';
  import type { ThemeSlot } from '../lib/themes.ts';
  import type { ThemeMode } from '../lib/types.ts';

  const MODES: ThemeMode[] = ['dark', 'light', 'auto'];

  function close(): void {
    uiState.closeThemePicker();
  }

  // Keyboard: j/k (↓/↑) walk the mode buttons + both theme lists,
  // gg/G jump, Enter/l/space picks, / goes to the filter, Esc/q closes,
  // Tab stays inside.
  // Focus returns to whatever opened the picker.
  let panelEl = $state<HTMLElement | null>(null);
  let filterEl = $state<HTMLInputElement | null>(null);
  let query = $state('');
  const lists = $derived({ dark: themeFamilies('dark', query, ownThemes.choices), light: themeFamilies('light', query, ownThemes.choices) });
  const found = $derived([...lists.dark, ...lists.light].reduce((n, f) => n + f.themes.length, 0));
  const chord = newChord();
  const restoreFocus = captureFocus();

  function handleKey(e: KeyboardEvent): void {
    if (trapTab(e, panelEl)) return;
    if (e.target === filterEl) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        e.preventDefault();
        panelEl?.querySelector<HTMLElement>('.theme-row')?.focus();
        return;
      }
      if (e.key === 'Escape' && query) {
        e.preventDefault();
        query = '';
        return;
      }
    } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      filterEl?.focus();
      filterEl?.select();
      return;
    }
    if (rovingKey(e, panelEl, '.mode-btn, .theme-row', close, { chord, halfPage: 6 })) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  }

  onMount(() => {
    ownThemes.load(true);
    window.addEventListener('keydown', handleKey);
    // Start on the theme that is live right now.
    void tick().then(() => {
      const sel = panelEl?.querySelector<HTMLElement>('.theme-row.current') ?? panelEl?.querySelector<HTMLElement>('.theme-row');
      (sel ?? panelEl)?.focus();
    });
  });

  onDestroy(() => {
    window.removeEventListener('keydown', handleKey);
    restoreFocus();
  });

  // Whether each list is "live" — i.e. its selection actually affects
  // the screen right now. dim the other one to communicate that.
  let darkLive = $derived(
    theme.settings.mode === 'dark' ||
      (theme.settings.mode === 'auto' && theme.active.isDark),
  );
  let lightLive = $derived(
    theme.settings.mode === 'light' ||
      (theme.settings.mode === 'auto' && !theme.active.isDark),
  );

  function pickMode(m: ThemeMode): void {
    theme.setMode(m);
  }
</script>

<div
  class="overlay"
  role="presentation"
  onclick={close}
>
  <div
    class="panel"
    role="dialog"
    aria-modal="true"
    aria-labelledby="theme-picker-title"
    tabindex="-1"
    bind:this={panelEl}
    data-testid="theme-picker"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => { e.stopPropagation(); handleKey(e); }}
  >
    <header class="panel-head">
      <h2 id="theme-picker-title">{tt.title}</h2>
      <button class="close" type="button" aria-label={tt.close} onclick={close}>×</button>
    </header>

    <section class="row">
      <h3>{tt.mode}</h3>
      <div class="mode-row">
        {#each MODES as m (m)}
          <button
            type="button"
            class="mode-btn"
            class:active={theme.settings.mode === m}
            onclick={() => pickMode(m)}
            aria-pressed={theme.settings.mode === m}
          >
            {tt.modes[m]}
          </button>
        {/each}
      </div>
    </section>

    <div class="row filter">
      <input class="ui-input" type="search" bind:this={filterEl} bind:value={query} placeholder={tt.filter} aria-label={tt.filter} data-testid="theme-filter" />
      <p class="hint found" role="status">{query.trim() ? (found ? plural(tt.found, found) : tt.none) : ''}</p>
    </div>

    {@render list('dark', tt.dark, tt.darkList, theme.settings.darkName, darkLive)}
    {@render list('light', tt.light, tt.lightList, theme.settings.lightName, lightLive)}

    <footer class="panel-foot">
      <span class="hint">{@html tt.footer}</span>
    </footer>
  </div>
</div>

{#snippet list(slot: ThemeSlot, title: string, label: string, stored: string, live: boolean)}
  {@const chosen = ownThemes.choices.some((x) => x.id === stored) ? stored : findBuiltin(stored)?.id}
  {@const missing = theme.missing(slot)}
  {@const families = lists[slot]}
  <!-- One Tab stop per list: the chosen theme, else the first; j/k walk. -->
  {@const stop = families.some((f) => f.themes.some((x) => x.id === chosen)) ? chosen : families[0]?.themes[0].id}
  <section class="row" class:dim={!live}>
    <h3>
      {title}
      {#if !live}<span class="hint">{tt.inactive}</span>{/if}
    </h3>
    {#if missing}<p class="hint missing" data-testid="theme-missing">{fmt(tf.notices.missing, { id: missing.slice(0, 40) })}</p>{/if}
    <div class="theme-list" role="listbox" aria-label={label}>
      {#each families as f (f.id)}
        <div role="group" aria-label={f.label}>
          <span class="family" aria-hidden="true">{f.label}</span>
          {#each f.themes as x (x.id)}
            <button
              type="button"
              class="theme-row"
              class:active={chosen === x.id}
              class:current={live && chosen === x.id}
              onclick={() => theme.choose(slot, x)}
              role="option"
              aria-selected={chosen === x.id}
              data-theme-id={x.id}
              tabindex={stop === x.id ? 0 : -1}
              title={x.description && textOf(x.description)}
            >
              <span class="theme-name">{textOf(x.name)}</span>
              <span class="swatches" aria-hidden="true">
                {#each swatchOf(x) as color, i (i)}
                  <span class="swatch" style:background={color}></span>
                {/each}
              </span>
            </button>
          {/each}
        </div>
      {/each}
    </div>
  </section>
{/snippet}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-overlay-bg) 55%, rgba(0, 0, 0, 0.45));
    backdrop-filter: blur(2px);
    animation: ui-fade 120ms var(--ease);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 200;
    padding: 1rem;
  }
  .panel {
    background: var(--color-background);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-pop);
    animation: ui-rise 140ms var(--ease);
    width: min(560px, 100%);
    max-height: 88vh;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    outline: none;
  }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.85rem 1.1rem;
    border-bottom: 1px solid var(--color-separator, var(--color-border));
    position: sticky;
    top: 0;
    background: var(--color-background);
    z-index: 1;
  }
  .panel-head h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: var(--color-text);
  }
  .close {
    background: transparent;
    border: none;
    color: var(--color-text-dim, var(--color-muted));
    font-size: 1.4rem;
    line-height: 1;
    cursor: pointer;
    padding: 0 0.4rem;
  }
  .close:hover {
    color: var(--color-text);
  }

  .row {
    padding: 0.75rem 1.1rem;
    border-bottom: 1px solid var(--color-separator, var(--color-border));
  }
  .row:last-of-type {
    border-bottom: none;
  }
  .row h3 {
    margin: 0 0 0.55rem;
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--color-text-dim, var(--color-muted));
    font-weight: 600;
  }
  .row.dim {
    opacity: 0.6;
  }
  .row.dim h3 {
    color: var(--color-text-dim, var(--color-muted));
  }
  .hint {
    font-size: 0.7rem;
    color: var(--color-text-dim, var(--color-muted));
    text-transform: none;
    letter-spacing: 0;
    margin-left: 0.3rem;
    font-weight: 400;
  }

  .mode-row {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .mode-btn {
    padding: 0.4rem 0.9rem;
    background: var(--color-overlay-bg, var(--color-background));
    border: 1px solid var(--color-border, var(--color-muted));
    border-radius: 999px;
    color: var(--color-text);
    font-family: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    transition: border-color 80ms ease, background 80ms ease;
  }
  .mode-btn:hover {
    border-color: var(--color-primary);
  }
  .mode-btn.active {
    border-color: var(--color-primary);
    background: var(--color-selected-bg, var(--color-overlay-bg));
    color: var(--color-primary);
  }

  .filter .ui-input { width: 100%; }
  .missing { margin: 0 0 0.4rem; }
  .found { margin: 0.4rem 0 0; }
  .found:empty { margin: 0; }
  .family {
    margin-top: 0.35rem;
    font-size: 0.75rem;
    color: var(--ink-3);
  }
  .theme-list,
  .theme-list > div {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .theme-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0.55rem 0.7rem;
    background: var(--color-overlay-bg, var(--color-background));
    border: 1px solid var(--color-border, var(--color-muted));
    border-radius: var(--radius);
    color: var(--color-text);
    font-family: inherit;
    font-size: 0.88rem;
    cursor: pointer;
    transition: border-color 80ms ease;
  }
  .theme-row:hover {
    border-color: var(--color-secondary);
    background: var(--tint-hover);
  }
  .theme-row:focus-visible,
  .mode-btn:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
    background: var(--tint-active);
  }
  .theme-row.active {
    border-color: var(--color-primary);
  }
  .theme-row.current::before {
    content: '✓';
    color: var(--color-primary);
    margin-right: 0.4rem;
  }
  .theme-name {
    flex: 1;
    text-align: left;
  }
  .swatches {
    display: inline-flex;
    gap: 0.18rem;
  }
  .swatch {
    width: 0.85rem;
    height: 0.85rem;
    border-radius: 50%;
    border: 1px solid var(--color-separator, var(--color-border));
    display: inline-block;
  }

  .panel-foot {
    padding: 0.6rem 1.1rem 0.85rem;
    color: var(--color-text-dim, var(--color-muted));
    font-size: 0.78rem;
    text-align: center;
  }
  .panel-foot :global(kbd) { margin: 0 1px; }
</style>
