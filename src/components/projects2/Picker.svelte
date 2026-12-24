<script lang="ts">
  // The one picker of the project view (status `m`, type `t`, projects `p`,
  // parent `>`, cycle `c`, release `r`): type to filter, ↑/↓ (j/k when the
  // filter is empty) to move, ⏎ picks, Space toggles in a multi-pick, Esc
  // closes. Anchored in the view (no modal scrim): the view keeps its place.
  import { onMount, tick } from 'svelte';
  import { foldStatus } from '@lumi/lfm/status';
  import { motionAllowed } from '../../lib/motion.ts';
  import { moved, startAt } from '../../lib/pick-current.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';

  export interface PickItem {
    id: string;
    label: string;
    hint?: string;
    /** Category / tone class for the leading glyph. */
    cat?: string;
    disabled?: boolean;
  }

  interface Props {
    title: string;
    items: readonly PickItem[];
    /** Multi-pick: `checked` starts the set, `onconfirm` gets it on ⏎. */
    multi?: boolean;
    checked?: readonly string[];
    /** The id that is current (single pick): the cursor starts on it; null:
     *  there is none, and no row is chosen by itself. Left out: a list of
     *  things to open or add, it starts on the first row. */
    current?: string | null;
    empty?: string;
    onpick?: (id: string) => void;
    onconfirm?: (ids: string[]) => void;
    onclose: () => void;
  }
  const { title, items, multi = false, checked = [], current, empty, onpick, onconfirm, onclose }: Props = $props();

  let q = $state('');
  /** The row the keyboard or the pointer chose, by its id: rows come and go. */
  let chosen = $state<string | null>(null);
  let on = $state(new Set<string>());
  let input = $state<HTMLInputElement | null>(null);
  let list = $state<HTMLElement | null>(null);

  const shown = $derived.by(() => {
    const f = foldStatus(q);
    return f === '' ? [...items] : items.filter((i) => foldStatus(i.label + ' ' + (i.hint ?? '')).includes(f));
  });

  onMount(() => {
    on = new Set(checked);
    input?.focus();
    void tick().then(show);
  });

  function home(): number {
    if (multi) return Math.max(0, items.findIndex((x) => checked.includes(x.id)));
    return current === undefined ? 0 : startAt(items, current);
  }
  const at = $derived(chosen !== null ? shown.findIndex((x) => x.id === chosen) : q.trim() ? 0 : home());
  const show = (): void => list?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });

  function move(d: number): void {
    if (!shown.length) return;
    chosen = shown[Math.max(0, Math.min(shown.length - 1, at + d))].id;
    void tick().then(show);
  }

  function toggle(id: string): void {
    const n = new Set(on);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    on = n;
  }

  function choose(i: number): void {
    const it = shown[i];
    if (!it || it.disabled) return;
    if (multi) toggle(it.id);
    else onpick?.(it.id);
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
    } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n') || (q === '' && e.key === 'j')) {
      e.preventDefault();
      move(1);
    } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p') || (q === '' && e.key === 'k')) {
      e.preventDefault();
      move(-1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (multi) onconfirm?.([...on]);
      else choose(at);
    } else if (e.key === ' ' && multi && q === '') {
      e.preventDefault();
      choose(at);
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="pk" class:anim={motionAllowed()} role="dialog" tabindex="-1" aria-label={title} onkeydown={onkey} data-testid="p2-picker">
  <header>
    <span class="pk-t">{title}</span>
    <span class="pk-h">{multi ? t.picker.hintMulti : t.picker.hint}</span>
  </header>
  <input data-no-draft bind:this={input} bind:value={q} oninput={() => (chosen = null)} type="text" placeholder={t.picker.filter} aria-label={t.picker.filter} autocomplete="off" spellcheck="false" />
  <div class="pk-list" bind:this={list} role="listbox" aria-multiselectable={multi}>
    {#each shown as it, i (it.id)}
      <button type="button" role="option" class="pk-it" class:sel={i === at} class:off={it.disabled} aria-selected={i === at} onpointermove={(e) => moved(e) && (chosen = it.id)} onclick={() => choose(i)} tabindex="-1">
        {#if multi}<span class="pk-box" class:on={on.has(it.id)} aria-hidden="true">{on.has(it.id) ? '✓' : ''}</span>{/if}
        {#if it.cat}<span class="pk-dot" data-cat={it.cat} aria-hidden="true"></span>{/if}
        <span class="pk-l">{it.label}</span>
        {#if it.hint}<span class="pk-hint">{it.hint}</span>{/if}
        {#if !multi && it.id === current}<span class="pk-cur" aria-hidden="true">●</span>{/if}
      </button>
    {:else}
      <p class="pk-empty">{empty ?? t.picker.empty}</p>
    {/each}
  </div>
  {#if multi}
    <footer><button type="button" class="ui-btn sm primary" onclick={() => onconfirm?.([...on])}>{t.picker.apply}</button><button type="button" class="ui-btn sm ghost" onclick={onclose}>{t.picker.cancel}</button></footer>
  {/if}
</div>

<style>
  .pk {
    position: absolute; z-index: 40; left: 50%; top: 14%; transform: translateX(-50%);
    width: min(420px, calc(100% - 24px)); max-height: min(420px, 72%); display: flex; flex-direction: column; gap: 4px;
    padding: var(--sp-2); box-sizing: border-box;
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-4);
  }
  .pk.anim { animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; }
  header { display: flex; justify-content: space-between; align-items: baseline; padding: 2px 6px; font-size: var(--text-xs); color: var(--ink-3); }
  .pk-t { text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  input { all: unset; box-sizing: border-box; padding: 6px 8px; border-radius: var(--radius); background: var(--surface-2); font-size: var(--text-sm); }
  input:focus-visible { box-shadow: var(--focus-ring); }
  .pk-list { overflow-y: auto; display: flex; flex-direction: column; min-height: 0; }
  .pk-it { all: unset; box-sizing: border-box; cursor: pointer; display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: var(--radius); font-size: var(--text-sm); }
  .pk-it.sel { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .pk-it.off { opacity: 0.45; cursor: not-allowed; }
  .pk-l { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pk-hint { color: var(--ink-3); font-size: var(--text-xs); white-space: nowrap; }
  .pk-cur { color: var(--accent); font-size: 8px; }
  .pk-box { width: 14px; height: 14px; border-radius: 4px; border: 1px solid var(--hairline-strong, var(--hairline)); display: inline-grid; place-items: center; font-size: 10px; line-height: 1; flex: none; }
  .pk-box.on { background: var(--accent); border-color: var(--accent); color: var(--color-background); }
  .pk-dot { width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid var(--ink-3); flex: none; box-sizing: border-box; }
  .pk-dot[data-cat='active'] { border-color: var(--accent); background: linear-gradient(90deg, var(--accent) 50%, transparent 50%); }
  .pk-dot[data-cat='done'] { border-color: var(--ok, var(--color-success)); background: var(--ok, var(--color-success)); }
  .pk-dot[data-cat='canceled'] { border-style: dashed; }
  .pk-dot[data-cat='backlog'] { border-style: dotted; }
  .pk-empty { margin: 6px 8px; color: var(--ink-3); font-size: var(--text-sm); }
  footer { display: flex; gap: 6px; justify-content: flex-end; padding-top: 2px; }
</style>
