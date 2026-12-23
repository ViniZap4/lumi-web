<script lang="ts">
  // The date picker of a date / datetime property (SPEC-PROPRIEDADES §8,
  // §9): a box that reads typed dates (hoje, amanhã, +3, 24/12, seg, ISO;
  // datetimes also "amanhã 14:30") over a month grid. The box has the
  // keyboard first; ↓ (or Tab on an empty box) moves it into the grid:
  // h/l a day, j/k a week, H/L a month, t today, x clears, ⏎ picks,
  // i or / back to the box. Esc is the popover's (cancel).
  import { tick, untrack } from 'svelte';
  import { addDays, addMonths, monthGrid, monthTitle, weekHeader, dayLabel } from '../../lib/dates/when.ts';
  import { isoDateTime, parseDateInput } from '../../lib/props/types.ts';
  import t from '../../lib/i18n/catalog/props.ts';

  interface Props {
    value: unknown;
    today: string;
    time?: boolean;
    input?: HTMLInputElement | null;
    oncommit: (v: string | null) => void;
    onerror: (msg: string) => void;
  }
  let { value, today, time = false, input = $bindable(null), oncommit, onerror }: Props = $props();

  // The value the editor opened with (it does not change while open).
  const [d0, hm0] = untrack(() => isoDateTime(typeof value === 'string' ? value.trim() : ''));
  let cur = $state(untrack(() => d0 || today));
  let text = $state('');
  let inGrid = $state(false);
  let grid = $state<HTMLElement | null>(null);

  const days = $derived(monthGrid(cur));
  const month = $derived(cur.slice(0, 7));
  const preview = $derived(text.trim() ? parseDateInput(text, today, time) : null);

  function clampMonth(d: string, n: number): string {
    const m = addMonths(d.slice(0, 8) + '01', n);
    const last = addDays(addMonths(m, 1), -1);
    const day = Math.min(+d.slice(8, 10), +last.slice(8, 10));
    return m.slice(0, 8) + String(day).padStart(2, '0');
  }

  function pick(d: string): void {
    // The day it has already: the value as it is, with its time.
    if (d === d0) return oncommit(value as string);
    oncommit(time && hm0 ? `${d}T${hm0}` : d);
  }

  function toGrid(): void {
    inGrid = true;
    void tick().then(() => grid?.focus());
  }
  function toBox(): void {
    inGrid = false;
    void tick().then(() => input?.focus());
  }

  function boxKey(e: KeyboardEvent): void {
    if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey && !text.trim())) {
      e.preventDefault();
      toGrid();
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    // Nothing typed and no day chosen: Enter doesn't make today the date.
    if (!text.trim()) return d0 || cur !== today ? pick(cur) : undefined;
    const v = parseDateInput(text, today, time);
    if (!v) return onerror(t.badDate);
    oncommit(v);
  }

  function gridKey(e: KeyboardEvent): void {
    const step: Record<string, number> = { h: -1, ArrowLeft: -1, l: 1, ArrowRight: 1, k: -7, ArrowUp: -7, j: 7, ArrowDown: 7 };
    if (e.key in step) cur = addDays(cur, step[e.key]);
    else if (e.key === 'H' || e.key === 'PageUp') cur = clampMonth(cur, -1);
    else if (e.key === 'L' || e.key === 'PageDown') cur = clampMonth(cur, 1);
    else if (e.key === 't') cur = today;
    else if (e.key === 'x') oncommit(null);
    else if (e.key === 'Enter' || e.key === ' ') pick(cur);
    else if (e.key === 'i' || e.key === '/' || (e.key === 'Tab' && e.shiftKey)) toBox();
    else return;
    e.preventDefault();
  }
</script>

<div class="pdt">
  <input
    bind:this={input}
    bind:value={text}
    class="pdt-in"
    type="text"
    aria-label={time ? t.dateTimePlaceholder : t.datePlaceholder}
    placeholder={time ? t.dateTimePlaceholder : t.datePlaceholder}
    autocomplete="off"
    spellcheck="false"
    onkeydown={boxKey}
    onfocus={() => (inGrid = false)}
    data-testid="prop-date-input"
  />
  <p class="pdt-prev" aria-live="polite">
    {#if text.trim()}{#if preview}→ {dayLabel(today, preview.slice(0, 10))}{preview.length > 10 ? ' ' + preview.slice(11) : ''} <span>{preview.slice(0, 10)}</span>{:else}<span class="bad">{t.badDate}</span>{/if}{:else if d0 || inGrid || cur !== today}{dayLabel(today, cur)} <span>{cur}</span>{:else}&nbsp;{/if}
  </p>
  <div class="pdt-bar">
    <button type="button" tabindex="-1" class="pdt-nav" aria-label={t.prevMonth} onclick={() => (cur = clampMonth(cur, -1))}>‹</button>
    <span class="pdt-month">{monthTitle(cur)}</span>
    <button type="button" tabindex="-1" class="pdt-nav" aria-label={t.nextMonth} onclick={() => (cur = clampMonth(cur, 1))}>›</button>
  </div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="pdt-grid" class:on={inGrid} bind:this={grid} tabindex="0" role="grid" aria-label={monthTitle(cur)} onkeydown={gridKey} onfocus={() => (inGrid = true)} data-testid="prop-date-grid">
    {#each weekHeader() as w (w)}<span class="pdt-wd" role="columnheader">{w}</span>{/each}
    {#each days as d (d)}
      <button
        type="button"
        role="gridcell"
        tabindex="-1"
        class="pdt-d"
        class:out={d.slice(0, 7) !== month}
        class:today={d === today}
        class:set={d === d0}
        class:cur={d === cur}
        aria-selected={d === cur}
        onclick={() => pick(d)}
      >{+d.slice(8, 10)}</button>
    {/each}
  </div>
  <div class="pdt-foot">
    <button type="button" tabindex="-1" class="pdt-link" onclick={() => pick(today)}>{t.today}</button>
    {#if d0}<button type="button" tabindex="-1" class="pdt-link" onclick={() => oncommit(null)}>{t.clear}</button>{/if}
    <span class="pdt-keys">{inGrid ? t.keysGrid : t.keysDate}</span>
  </div>
</div>

<style>
  .pdt { display: flex; flex-direction: column; gap: 6px; }
  .pdt-in { all: unset; box-sizing: border-box; width: 100%; padding: 6px 8px; border-radius: var(--radius, 6px); background: var(--surface-2); font-size: var(--text-sm); color: var(--ink-1, var(--color-text)); }
  .pdt-in:focus-visible { box-shadow: var(--focus-ring); }
  .pdt-prev { margin: 0 4px; min-height: 16px; font-size: 12px; color: var(--ink-2, var(--ink-1)); }
  .pdt-prev span { color: var(--ink-3); font-family: var(--font-mono); font-size: 11px; margin-left: 4px; }
  .pdt-prev .bad { color: var(--color-warning); font-family: inherit; font-size: 12px; margin: 0; }
  .pdt-bar { display: flex; align-items: center; gap: 4px; padding: 0 2px; }
  .pdt-month { flex: 1; text-align: center; font-size: 12.5px; color: var(--ink-2, var(--ink-1)); }
  .pdt-nav { all: unset; cursor: pointer; width: 24px; height: 22px; text-align: center; border-radius: 6px; color: var(--ink-3); }
  .pdt-nav:hover { color: var(--ink-1, var(--color-text)); background: var(--surface-2); }
  .pdt-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 1px; outline: none; border-radius: 8px; padding: 2px; }
  .pdt-wd { text-align: center; font-size: 10.5px; color: var(--ink-3); padding: 2px 0 4px; }
  .pdt-d { all: unset; cursor: pointer; text-align: center; height: 30px; line-height: 30px; border-radius: 7px; font-size: 12.5px; font-variant-numeric: tabular-nums; color: var(--ink-1, var(--color-text)); }
  .pdt-d:hover { background: var(--surface-2); }
  .pdt-d.out { color: var(--ink-3); }
  .pdt-d.today { color: var(--accent-ink, var(--accent)); font-weight: 600; }
  .pdt-d.set { box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--accent) 55%, transparent); }
  .pdt-d.cur { background: var(--accent-wash); }
  .pdt-grid.on .pdt-d.cur { background: var(--accent); color: var(--color-background); }
  .pdt-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; padding: 0 4px; }
  .pdt-link { all: unset; cursor: pointer; font-size: 12px; color: var(--ink-3); }
  .pdt-link:hover { color: var(--accent-ink, var(--accent)); }
  .pdt-keys { flex-basis: 100%; font-size: 10.5px; color: var(--ink-3); font-family: var(--font-mono); }
</style>
