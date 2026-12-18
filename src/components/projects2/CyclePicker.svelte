<script lang="ts">
  // The cycle picker (`c` in Ciclo, the ruler's "todos os ciclos";
  // SPEC-NAVEGACAO-PROJETOS §6.4): the active cycle, the planned ones, the
  // closed ones by quarter (the latest and the viewed cycle's open), search
  // over name, goal, months in both languages and state. A sheet over the
  // view, no scrim; keys of the shared `picker` context (picker-keys.ts);
  // fixed-height rows, windowed, so 200+ cycles open in one frame.
  import { onMount, tick, untrack } from 'svelte';
  import { motionAllowed } from '../../lib/motion.ts';
  import { pickerKey } from '../../lib/projects2/nav/picker-keys.ts';
  import { pickerCursor, pickerRows, stateOf, type PickerRow } from '../../lib/projects2/nav/ruler.ts';
  import type { SummaryRow } from '../../lib/ops/projects2-cycles.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';
  import tc from '../../lib/i18n/catalog/cycles.ts';
  import VirtualList from './VirtualList.svelte';

  interface Props {
    /** In ruler order. */
    cycles: readonly SummaryRow[];
    viewed: string;
    today: string;
    /** The first query (`:ciclo <name>` with no match). */
    query?: string;
    onpick: (path: string) => void;
    onclose: () => void;
  }
  const { cycles, viewed, today, query = '', onpick, onclose }: Props = $props();

  let q = $state(untrack(() => query));
  let folds = $state<ReadonlyMap<string, boolean>>(new Map());
  let input = $state<HTMLInputElement | null>(null);
  let vl = $state<{ reveal(i: number): void } | null>(null);
  const byPath = $derived(new Map(cycles.map((c) => [c.path, c])));
  const rows = $derived(pickerRows(cycles, q, viewed, folds));
  /** The cursor skips the section labels; it stops on quarters and cycles. */
  const stops = $derived(rows.flatMap((r, i) => (r.kind === 'label' ? [] : [i])));
  let at = $state(-1);

  const idOf = (r: PickerRow): string => (r.kind === 'cycle' ? 'c:' + r.path : r.kind + ':' + r.key);

  function land(): void {
    const p = pickerCursor(rows, q, viewed);
    const i = rows.findIndex((r) => r.kind === 'cycle' && r.path === p);
    at = i >= 0 ? i : (stops[0] ?? -1);
    void tick().then(() => at >= 0 && vl?.reveal(at));
  }

  onMount(() => {
    land();
    void tick().then(() => input?.focus());
  });

  function move(d: number): void {
    if (!stops.length) return;
    const k = stops.indexOf(at);
    at = stops[Math.max(0, Math.min(stops.length - 1, (k < 0 ? 0 : k) + d))];
    vl?.reveal(at);
  }

  function setFold(key: string, open: boolean | 'toggle'): void {
    const r = rows.find((x) => x.kind === 'group' && x.key === key) as Extract<PickerRow, { kind: 'group' }> | undefined;
    if (!r) return;
    const want = open === 'toggle' ? !r.open : open;
    const m = new Map(folds);
    m.set(key, want);
    folds = m;
    void tick().then(() => {
      at = rows.findIndex((x) => x.kind === 'group' && x.key === key);
    });
  }

  /** The quarter of the row under the cursor (a group, or a cycle in one). */
  function quarterAt(i: number): string | null {
    for (let k = i; k >= 0; k--) {
      const r = rows[k];
      if (r.kind === 'group') return r.key;
      if (r.kind === 'label') return null;
    }
    return null;
  }

  function onkey(e: KeyboardEvent): void {
    e.stopPropagation();
    const r = rows[at];
    const c = pickerKey(e, { query: q !== '', row: r?.kind === 'group' ? 'group' : undefined });
    if (!c) return;
    e.preventDefault();
    switch (c.command) {
      case 'palette.next':
        return move(1);
      case 'palette.prev':
        return move(-1);
      case 'cursor.bottom':
        at = stops[stops.length - 1] ?? -1;
        return void vl?.reveal(at);
      case 'project.fold': {
        const key = r?.kind === 'group' ? r.key : quarterAt(at);
        if (key) setFold(key, c.args?.op === 'open' ? true : c.args?.op === 'close' ? false : 'toggle');
        return;
      }
      case 'palette.run':
        if (r?.kind === 'cycle') onpick(r.path);
        return;
      case 'picker.clear':
        q = '';
        return land();
      case 'palette.close':
        return onclose();
    }
  }

  function label(r: PickerRow): string {
    if (r.kind === 'label') return fmt(r.key === 'planned' ? tc.picker.planned : tc.picker.closed, { n: r.count });
    if (r.kind === 'group') {
      if (r.key === 'none') return plural(tc.picker.noDate, r.count);
      return plural(tc.picker.quarter, r.count, { y: r.key.slice(0, 4), q: r.key.slice(6) });
    }
    return r.name;
  }
  const dates = (c: SummaryRow): string => (c.start ? `${shortDayLabel(c.start, today)}${c.end ? ' → ' + shortDayLabel(c.end, today) : ''}` : '');
  /** The mini bar: done / planned (planned cycles: capacity as an outline). */
  const fill = (c: SummaryRow): number => (c.planned > 0 ? Math.min(1, c.done / c.planned) : 0);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="cp" class:anim={motionAllowed()} role="dialog" tabindex="-1" aria-label={tc.picker.title} onkeydown={onkey} data-testid="cycle-picker">
  <header class="cp-t">{tc.picker.title}</header>
  <input bind:this={input} bind:value={q} oninput={land} type="text" placeholder={tc.picker.search} aria-label={tc.picker.search} autocomplete="off" spellcheck="false" />
  {#if rows.length}
    <div class="cp-list">
      <VirtualList bind:this={vl} items={rows} rowH={30} keyOf={(r) => idOf(r)} label={tc.picker.title} active={at >= 0 && rows[at] ? 'cp-' + idOf(rows[at]) : undefined}>
        {#snippet row(r, i)}
          {#if r.kind === 'label'}
            <div class="cp-sec" id={'cp-' + idOf(r)}>{label(r)}</div>
          {:else if r.kind === 'group'}
            <button type="button" tabindex="-1" role="option" aria-selected={i === at} class="cp-grp" class:sel={i === at} id={'cp-' + idOf(r)} onclick={() => setFold(r.key, 'toggle')}><span aria-hidden="true">{r.open ? '▾' : '▸'}</span>{label(r)}</button>
          {:else}
            {@const c = byPath.get(r.path)}
            <button type="button" tabindex="-1" role="option" aria-selected={i === at} class="cp-it" class:sel={i === at} class:viewed={r.path === viewed} id={'cp-' + idOf(r)} onpointerenter={() => (at = i)} onclick={() => onpick(r.path)} data-testid="cycle-pick-row">
              <span class="cp-n">{r.name}</span>
              {#if c?.goal}<span class="cp-goal">{c.goal}</span>{/if}
              {#if c && dates(c)}<span class="cp-d">{dates(c)}</span>{/if}
              {#if c}<span class="cp-bar" class:outline={stateOf(c) === 'planned'} class:under={stateOf(c) === 'closed' && c.planned > 0 && c.done < 0.8 * c.planned} aria-hidden="true"><span style="width: {fill(c) * 100}%"></span></span>{/if}
            </button>
          {/if}
        {/snippet}
      </VirtualList>
    </div>
  {:else}
    <p class="cp-empty">{tc.picker.empty}</p>
  {/if}
</div>

<style>
  .cp {
    position: absolute; z-index: 40; left: 50%; top: 52px; transform: translateX(-50%); width: min(460px, calc(100% - 24px)); height: min(440px, 72%);
    display: flex; flex-direction: column; gap: 4px; padding: var(--sp-2); box-sizing: border-box; outline: none;
    background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-4);
  }
  .cp.anim { animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; }
  .cp-t { padding: 2px 6px; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  input { all: unset; box-sizing: border-box; padding: 6px 8px; border-radius: var(--radius); background: var(--surface-2); font-size: var(--text-sm); }
  input:focus-visible { box-shadow: var(--focus-ring); }
  .cp-list { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .cp-sec { height: 30px; box-sizing: border-box; display: flex; align-items: flex-end; padding: 0 8px 4px; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .cp-grp, .cp-it { all: unset; box-sizing: border-box; height: 30px; width: 100%; display: flex; align-items: center; gap: 8px; padding: 0 8px; border-radius: var(--radius); cursor: pointer; font-size: var(--text-sm); }
  .cp-grp { color: var(--ink-2); font-size: var(--text-xs); }
  .cp-grp.sel, .cp-it.sel { background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .cp-it.viewed .cp-n { color: var(--accent-ink, var(--accent)); }
  .cp-n { white-space: nowrap; }
  .cp-goal { flex: 1; min-width: 0; color: var(--ink-3); font-size: var(--text-xs); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cp-d { color: var(--ink-3); font-size: var(--text-xs); white-space: nowrap; margin-left: auto; }
  .cp-bar { width: 44px; height: 4px; border-radius: 2px; background: var(--surface-2); overflow: hidden; flex: none; }
  .cp-bar span { display: block; height: 100%; background: var(--ink-3); }
  .cp-bar.under span { background: var(--color-warning); }
  .cp-bar.outline { background: none; box-shadow: inset 0 0 0 1px var(--hairline); }
  .cp-empty { margin: 6px 8px; color: var(--ink-3); font-size: var(--text-sm); }
</style>
