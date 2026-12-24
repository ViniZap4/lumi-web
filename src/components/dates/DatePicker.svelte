<script lang="ts">
  // Reschedule popover (agenda, calendar): quick hoje / amanhã / próxima
  // semana, a date field, an optional time and "Sem data". Keyboard:
  // h / a / s pick the quick dates, Enter applies the field, Esc closes.
  import { onMount } from 'svelte';
  import { quickDates } from '../../lib/dates/when.ts';
  import t from '../../lib/i18n/catalog/dates.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import { isHeld } from '../../lib/held-key.ts';

  interface Props {
    value: string | null;
    today: string;
    time?: string | null;
    /** Show the time field (items that carry a time). */
    withTime?: boolean;
    /** Offer "Sem data" (clear). */
    clearable?: boolean;
    title?: string;
    onpick: (date: string | null, time?: string | null) => void;
    onclose: () => void;
  }
  const { value, today, time = null, withTime = false, clearable = true, title: titleProp, onpick, onclose }: Props = $props();

  let el = $state<HTMLDivElement | null>(null);
  let dateEl = $state<HTMLInputElement | null>(null);
  // svelte-ignore state_referenced_locally
  let draft = $state(value ?? today);
  // svelte-ignore state_referenced_locally
  let timeDraft = $state(time ?? '');
  const quick = $derived(quickDates(today));
  const title = $derived(titleProp ?? t.picker.reschedule);

  onMount(() => {
    dateEl?.focus();
    const away = (e: PointerEvent) => {
      if (el && !el.contains(e.target as Node)) onclose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  });

  function pick(d: string | null): void {
    onpick(d, withTime ? timeDraft || null : undefined);
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onclose();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (draft && !isHeld(e)) pick(draft);
      return;
    }
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT') return;
    const i = { h: 0, a: 1, s: 2 }[e.key];
    if (i != null) {
      e.preventDefault();
      pick(quick[i].date);
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="dp" bind:this={el} role="dialog" aria-label={title} tabindex="-1" onkeydown={onkey} data-testid="date-picker">
  <div class="dp-head">{title}</div>
  <div class="dp-quick">
    {#each quick as q, i (q.label)}
      <button type="button" class="ui-btn sm" onclick={() => pick(q.date)} title="{q.date} ({['h', 'a', 's'][i]})">{q.label}</button>
    {/each}
  </div>
  <div class="dp-fields">
    <input class="ui-input" type="date" bind:this={dateEl} bind:value={draft} aria-label={t.picker.date} data-testid="date-picker-date" />
    {#if withTime}
      <input class="ui-input dp-time" type="time" bind:value={timeDraft} aria-label={t.picker.time} />
    {/if}
  </div>
  <div class="dp-foot">
    {#if clearable}<button type="button" class="ui-btn ghost sm" onclick={() => pick(null)}>{t.picker.noDate}</button>{/if}
    <span class="sp"></span>
    <button type="button" class="ui-btn ghost sm" onclick={onclose}>{tc.action.cancel}</button>
    <button type="button" class="ui-btn primary sm" onclick={() => draft && pick(draft)} disabled={!draft}>{t.picker.apply}</button>
  </div>
</div>

<style>
  .dp {
    position: absolute;
    z-index: 30;
    width: 260px;
    padding: var(--sp-3);
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    background: var(--glass-bg-strong);
    -webkit-backdrop-filter: var(--glass-blur);
    backdrop-filter: var(--glass-blur);
    border: 1px solid var(--hairline);
    border-radius: var(--radius-lg);
    box-shadow: var(--elev-3), var(--edge-light);
    animation: ui-pop var(--spring-snappy-ms) var(--spring-snappy) both;
    outline: none;
  }
  .dp-head { font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .dp-quick { display: flex; gap: 4px; flex-wrap: wrap; }
  .dp-fields { display: flex; gap: 6px; }
  .dp-fields .ui-input { flex: 1; min-width: 0; }
  .dp-time { max-width: 96px; }
  .dp-foot { display: flex; gap: 4px; align-items: center; }
  .sp { flex: 1; }
</style>
