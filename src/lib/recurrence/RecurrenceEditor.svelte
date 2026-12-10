<script lang="ts">
  // The recurrence rule editor (docs/SPEC-QUADRO-VIVO.md §9.3): presets, the
  // user never types the syntax. Keyboard-first: j/k presets, l/Enter open a
  // preset's options, digits type N, Space toggles weekdays, d toggles "A
  // partir da conclusão", Enter writes, Esc cancels (h / Esc leave options).
  // A preview line shows the next three dates (the shared next-occurrence).
  import { onMount, tick, untrack } from 'svelte';
  import { animate, SPRING, motionAllowed } from '../motion.ts';
  import { fmt, formatDate, plural } from '../i18n/core.svelte.ts';
  import tr from '../i18n/catalog/recurrence.ts';
  import tc from '../i18n/catalog/common.ts';
  import { choiceFromRule, hasOptions, presets, previewNext, writeOf, type Choice, type PresetId, type Unit } from './rule.ts';

  interface Props {
    current: string | null;
    due: string | null;
    today: string;
    /** Viewport rect to sit beside (null: centred sheet). */
    anchor?: DOMRect | null;
    ondone: (r: { recurrence: string | null; due?: string } | null) => void;
  }
  const { current, due, today, anchor = null, ondone }: Props = $props();

  let choice = $state<Choice>(untrack(() => {
    const c = choiceFromRule(current, due);
    return c.preset === 'none' && !current ? { ...c, preset: 'day' } : c;
  }));
  let at = $state(untrack(() => Math.max(0, presets.indexOf(choice.preset))));
  /** Inside a preset's options (weekday toggles, N + unit, day of month). */
  let inOpts = $state(false);
  let optAt = $state(1); // weekday cursor (0 = Sunday)
  let typed = '';
  let el = $state<HTMLElement | null>(null);

  const UNITS: readonly Unit[] = ['day', 'week', 'month', 'year'];
  const ORDER = [1, 2, 3, 4, 5, 6, 0];

  const result = $derived(writeOf(choice, due, today));
  const preview = $derived(previewNext(result.recurrence, result.due ?? due, today));
  const fmtDay = (d: string): string => formatDate(d + 'T12:00:00', { weekday: 'short', day: 'numeric', month: 'short' });

  function select(i: number): void {
    at = Math.max(0, Math.min(presets.length - 1, i));
    choice.preset = presets[at];
    inOpts = false;
    typed = '';
  }

  function write(): void {
    if (choice.preset === 'weekdays' && !choice.days.length) {
      inOpts = true;
      return;
    }
    ondone(result);
  }

  function toggleDay(d: number): void {
    choice.days = choice.days.includes(d) ? choice.days.filter((x) => x !== d) : [...choice.days, d];
  }

  function digit(k: string): void {
    typed = (typed + k).replace(/^0+/, '').slice(0, 3);
    const n = Number(typed) || 1;
    if (choice.preset === 'monthDay') choice.monthDay = Math.min(31, n);
    else {
      if (choice.preset !== 'interval') select(presets.indexOf('interval'));
      choice.n = n;
    }
  }

  function onkey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    let used = true;
    if (k === 'Escape') {
      if (inOpts) inOpts = false;
      else ondone(null);
    } else if (k === 'Enter') {
      if (!inOpts && hasOptions(choice.preset) && !(choice.preset === 'weekdays' && choice.days.length)) inOpts = true;
      else write();
    } else if (/^[0-9]$/.test(k)) digit(k);
    else if (k === 'd') choice.whenDone = !choice.whenDone;
    else if (inOpts && choice.preset === 'weekdays') {
      const i = ORDER.indexOf(optAt);
      if (k === 'l' || k === 'ArrowRight') optAt = ORDER[Math.min(6, i + 1)];
      else if (k === 'h' || k === 'ArrowLeft') {
        if (i === 0) inOpts = false;
        else optAt = ORDER[i - 1];
      } else if (k === ' ') toggleDay(optAt);
      else if (k === 'j' || k === 'k') {
        inOpts = false;
        select(at + (k === 'j' ? 1 : -1));
      } else used = false;
    } else if (inOpts && choice.preset === 'interval') {
      const u = UNITS.indexOf(choice.unit);
      if (k === 'l' || k === 'ArrowRight') choice.unit = UNITS[Math.min(3, u + 1)];
      else if (k === 'h' || k === 'ArrowLeft') {
        if (u === 0) inOpts = false;
        else choice.unit = UNITS[u - 1];
      } else if (k === '+' || k === '=') choice.n = Math.min(999, choice.n + 1);
      else if (k === '-') choice.n = Math.max(1, choice.n - 1);
      else if (k === 'j' || k === 'k') select(at + (k === 'j' ? 1 : -1));
      else used = false;
    } else if (k === 'j' || k === 'ArrowDown') select(at + 1);
    else if (k === 'k' || k === 'ArrowUp') select(at - 1);
    else if (k === 'g') select(0);
    else if (k === 'G') select(presets.length - 1);
    else if (k === 'l' || k === 'ArrowRight') {
      if (hasOptions(choice.preset)) inOpts = true;
    } else if (k === ' ' && choice.preset === 'weekdays') {
      inOpts = true;
      toggleDay(optAt);
    } else if (k === 'Tab') used = false;
    else used = !/^.$/.test(k) ? false : true; // swallow printable keys: the editor owns the keyboard
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  const pos = $derived.by(() => {
    if (!anchor || typeof window === 'undefined' || window.innerWidth < 640) return null;
    const w = 320;
    const left = Math.min(Math.max(8, anchor.left), window.innerWidth - w - 8);
    const below = anchor.bottom + 6;
    const top = below + 380 > window.innerHeight ? Math.max(8, anchor.top - 386) : below;
    return `left: ${left}px; top: ${top}px`;
  });

  onMount(() => {
    void tick().then(() => el?.focus());
    if (motionAllowed() && el) animate(el, [{ opacity: 0, transform: pos ? 'translateY(-6px) scale(0.98)' : 'translateY(24px)' }, { opacity: 1, transform: 'none' }], SPRING.snappy.ms, SPRING.snappy.easing);
  });

  const label = (p: PresetId): string => tr.presets[p];
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="rx-scrim" class:sheet={!pos} onclick={() => ondone(null)}></div>
<div class="rx" class:sheet={!pos} style={pos ?? undefined} bind:this={el} tabindex="-1" role="dialog" aria-modal="true" aria-label={tr.title} onkeydown={onkey} data-testid="recurrence-editor">
  <header class="rx-h">{tr.title}{#if current}<code>{current}</code>{/if}</header>
  <ul class="rx-list" role="listbox" aria-label={tr.title}>
    {#each presets as p, i (p)}
      <li role="option" aria-selected={i === at} class:cur={i === at} class:none={p === 'none'}>
        <button type="button" tabindex="-1" onclick={() => { select(i); if (hasOptions(p)) inOpts = true; }} ondblclick={write}>
          <span class="dot" aria-hidden="true"></span>{label(p)}{#if hasOptions(p)}<span class="more" aria-hidden="true">›</span>{/if}
        </button>
        {#if i === at && p === 'weekdays'}
          <div class="rx-opts" class:on={inOpts}>
            {#each ORDER as d (d)}
              <button type="button" tabindex="-1" class="day" class:sel={choice.days.includes(d)} class:fc={inOpts && optAt === d} aria-pressed={choice.days.includes(d)} title={tc.date.weekdaysLong[d]} onclick={() => { optAt = d; inOpts = true; toggleDay(d); }}>{tc.date.weekdaysShort[d]}</button>
            {/each}
          </div>
        {:else if i === at && p === 'interval'}
          <div class="rx-opts" class:on={inOpts}>
            <span>{tr.every}</span>
            <input type="number" min="1" max="999" tabindex="-1" bind:value={choice.n} aria-label="N" onkeydown={(e) => { if (e.key !== 'Enter' && e.key !== 'Escape') e.stopPropagation(); }} />
            {#each UNITS as u (u)}
              <button type="button" tabindex="-1" class="unit" class:sel={choice.unit === u} onclick={() => { choice.unit = u; inOpts = true; }}>{plural(tr.units[u], choice.n)}</button>
            {/each}
          </div>
        {:else if i === at && p === 'monthDay'}
          <div class="rx-opts" class:on={inOpts}>
            <span>{tr.monthDay}</span>
            <input type="number" min="1" max="31" tabindex="-1" bind:value={choice.monthDay} aria-label={tr.monthDay} onkeydown={(e) => { if (e.key !== 'Enter' && e.key !== 'Escape') e.stopPropagation(); }} />
            <small>{tr.monthDayNote}</small>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
  <label class="rx-done">
    <input type="checkbox" tabindex="-1" bind:checked={choice.whenDone} disabled={choice.preset === 'none'} />{tr.whenDone}<kbd>d</kbd>
  </label>
  <p class="rx-preview" aria-live="polite">
    {#if choice.preset === 'none'}{tr.previewClear}
    {:else if choice.preset === 'weekdays' && !choice.days.length}{tr.pickDays}
    {:else if preview.length}{fmt(tr.preview, { dates: preview.map(fmtDay).join(' · ') })}{#if result.recurrence}<code>{result.recurrence}</code>{/if}
    {:else}{tr.previewNone}{/if}
    {#if !due && choice.preset !== 'none' && choice.preset !== 'monthDay'}<small>{tr.dueToday}</small>{/if}
  </p>
  <footer class="rx-f">
    <span class="legend"><kbd>j k</kbd> {tr.legend.move} <kbd>l</kbd> {tr.legend.open} <kbd>0-9</kbd> {tr.legend.digits} <kbd>␣</kbd> {tr.legend.toggle}</span>
    <button type="button" class="ui-btn ghost sm" onclick={() => ondone(null)}>{tr.cancel}</button>
    <button type="button" class="ui-btn sm" onclick={write}>{tr.write}</button>
  </footer>
</div>

<style>
  .rx-scrim { position: fixed; inset: 0; z-index: 80; }
  .rx-scrim.sheet { background: color-mix(in oklch, var(--surface-0) 50%, transparent); }
  .rx {
    position: fixed; z-index: 81; width: 320px; max-height: min(520px, calc(100vh - 16px)); overflow: auto;
    background: var(--surface-1); border: 1px solid var(--hairline); border-radius: 12px; padding: 10px;
    box-shadow: 0 18px 48px -18px rgb(var(--shadow-rgb, 0 0 0) / 0.55); font-size: var(--text-sm); color: var(--ink-1); outline: none;
  }
  .rx.sheet { left: 0; right: 0; bottom: 0; width: auto; border-radius: 14px 14px 0 0; max-height: 80vh; }
  .rx-h { display: flex; align-items: baseline; gap: 8px; font: 10.5px var(--font-mono); text-transform: uppercase; letter-spacing: var(--tracking-caps); color: var(--ink-3); padding: 2px 4px 8px; }
  .rx-h code { text-transform: none; letter-spacing: 0; color: var(--ink-2); margin-left: auto; }
  .rx-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }
  .rx-list li > button { all: unset; box-sizing: border-box; width: 100%; display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 6px; cursor: pointer; color: var(--ink-2); }
  .rx-list li.cur > button { background: var(--accent-wash); color: var(--ink-1); box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--accent) 45%, transparent); }
  .rx-list li.none > button { color: var(--ink-3); }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--hairline); flex: none; }
  .cur .dot { background: var(--accent); }
  .more { margin-left: auto; color: var(--ink-3); }
  .rx-opts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 6px 8px 6px 22px; color: var(--ink-3); font-size: var(--text-xs); }
  .rx-opts.on { color: var(--ink-2); }
  .rx-opts button { all: unset; cursor: pointer; padding: 1px 7px; border-radius: 5px; border: 1px solid var(--hairline); font: 11.5px var(--font-ui); color: var(--ink-2); }
  .rx-opts button.sel { background: color-mix(in oklch, var(--accent) 18%, transparent); border-color: color-mix(in oklch, var(--accent) 55%, var(--hairline)); color: var(--ink-1); }
  .rx-opts button.fc { box-shadow: 0 0 0 1.5px var(--accent); }
  .rx-opts input { width: 52px; background: var(--surface-0); color: var(--ink-1); border: 1px solid var(--hairline); border-radius: 5px; padding: 1px 6px; font: 12px var(--font-mono); }
  .rx-opts small { flex-basis: 100%; color: var(--ink-3); }
  .rx-done { display: flex; align-items: center; gap: 8px; padding: 8px; color: var(--ink-2); cursor: pointer; }
  .rx-done kbd, .legend kbd { font: 10px var(--font-mono); padding: 0 4px; border-radius: 4px; border: 1px solid var(--hairline); color: var(--ink-3); }
  .rx-done kbd { margin-left: auto; }
  .rx-preview { margin: 0; padding: 8px; border-top: 1px solid var(--hairline); color: var(--ink-2); font-size: var(--text-xs); display: grid; gap: 3px; }
  .rx-preview code { font: 10.5px var(--font-mono); color: var(--ink-3); }
  .rx-preview small { color: var(--color-warning); }
  .rx-f { display: flex; align-items: center; gap: 6px; padding: 8px 4px 2px; border-top: 1px solid var(--hairline); }
  .legend { margin-right: auto; font: 10.5px var(--font-mono); color: var(--ink-3); display: flex; flex-wrap: wrap; gap: 3px 6px; align-items: center; }
  @media (max-width: 639px) { .legend { display: none; } }
</style>
