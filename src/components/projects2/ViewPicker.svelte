<script lang="ts">
  // The view picker (`v`, SPEC-NAVEGACAO-PROJETOS §2): the six views with
  // their digit, then "Visão geral" without one. A digit picks at once; the
  // rest are the `picker` keys (lib/projects2/nav/picker-keys.ts): j / k move
  // while the query is empty, Esc clears it, then closes.
  import { onMount, tick } from 'svelte';
  import { foldStatus } from '@lumi/lfm/status';
  import { motionAllowed } from '../../lib/motion.ts';
  import { pickerKey } from '../../lib/projects2/nav/picker-keys.ts';
  import { byDigit } from '../../lib/projects2/nav/views.ts';
  import { VIEW_IDS, type ViewId } from '../../lib/projects2/types.ts';
  import t from '../../lib/i18n/catalog/projects2.ts';

  interface Props {
    current: ViewId;
    labels: Record<ViewId, string>;
    /** Offer the seventh row (the overview exists or can be turned on). */
    overview: boolean;
    onpick: (id: ViewId | 'overview') => void;
    onclose: () => void;
  }
  const { current, labels, overview, onpick, onclose }: Props = $props();

  type Row = { id: ViewId | 'overview'; label: string; digit?: number };
  const rows = $derived<Row[]>([...VIEW_IDS.map((id, i) => ({ id, label: labels[id], digit: i + 1 })), ...(overview ? [{ id: 'overview' as const, label: t.overview.name }] : [])]);
  let q = $state('');
  let at = $state(0);
  let input = $state<HTMLInputElement | null>(null);
  const shown = $derived(q ? rows.filter((r) => foldStatus(r.label).includes(foldStatus(q))) : rows);

  onMount(() => {
    at = Math.max(0, VIEW_IDS.indexOf(current));
    void tick().then(() => input?.focus());
  });

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    const d = !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-9]$/.test(e.key) ? byDigit(Number(e.key)) : null;
    if (d) {
      e.preventDefault();
      return onpick(d);
    }
    const c = pickerKey(e, { query: q !== '' });
    if (!c) return;
    e.preventDefault();
    switch (c.command) {
      case 'palette.next':
      case 'palette.prev':
        at = Math.max(0, Math.min(shown.length - 1, at + (c.command === 'palette.next' ? 1 : -1)));
        return;
      case 'cursor.bottom':
        at = shown.length - 1;
        return;
      case 'palette.run':
        if (shown[at]) onpick(shown[at].id);
        return;
      case 'picker.clear':
        q = '';
        at = 0;
        return;
      case 'palette.close':
        return onclose();
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="vp" class:anim={motionAllowed()} role="dialog" tabindex="-1" aria-label={t.views.pickerTitle} onkeydown={onkey} data-testid="p2-view-picker">
  <header class="vp-t">{t.views.pickerTitle}</header>
  <input data-no-draft bind:this={input} bind:value={q} oninput={() => (at = 0)} type="text" placeholder={t.picker.filter} aria-label={t.picker.filter} autocomplete="off" spellcheck="false" />
  <div class="vp-list" role="listbox">
    {#each shown as r, i (r.id)}
      <button type="button" role="option" class="vp-it" class:sel={i === at} class:sep={r.id === 'overview'} aria-selected={i === at} tabindex="-1" onpointerenter={() => (at = i)} onclick={() => onpick(r.id)}>
        <kbd aria-hidden="true">{r.digit ?? ''}</kbd>
        <span class="vp-l">{r.label}</span>
        {#if r.id === current}<span class="vp-cur" aria-hidden="true">●</span>{/if}
      </button>
    {/each}
  </div>
</div>

<style>
  .vp {
    position: absolute; left: 50%; top: 52px; transform: translateX(-50%); z-index: 7; width: min(300px, calc(100% - 24px)); padding: 6px; outline: none;
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-3);
  }
  .vp.anim { animation: ui-rise var(--spring-snappy-ms) var(--spring-snappy); }
  .vp-t { padding: 4px 8px 6px; font-size: var(--text-xs); color: var(--ink-3); }
  .vp input { all: unset; box-sizing: border-box; width: 100%; padding: 4px 8px; font-size: var(--text-sm); border-bottom: 1px solid var(--hairline); margin-bottom: 4px; }
  .vp-list { display: flex; flex-direction: column; }
  .vp-it { all: unset; display: flex; align-items: center; gap: 10px; padding: 5px 8px; border-radius: 6px; cursor: pointer; font-size: var(--text-sm); color: var(--ink-1); }
  .vp-it.sel { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .vp-it.sep { margin-top: 4px; border-top: 1px solid var(--hairline); border-radius: 0 0 6px 6px; padding-top: 7px; }
  .vp-it kbd { width: 1.4em; text-align: center; font-family: var(--font-mono); font-size: 11px; color: var(--ink-3); }
  .vp-l { flex: 1; }
  .vp-cur { color: var(--accent); font-size: 8px; }
</style>
