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
  import { toneVar } from '../../lib/tones.ts';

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
    if (r.kind === 'group') return r.key === 'none' ? tc.picker.noDateKey : fmt(tc.picker.quarterKey, { y: r.key.slice(0, 4), q: r.key.slice(6) });
    return r.name;
  }
  /** The row's tone dot: active primary, planned secondary, closed muted (the prototype's). */
  const toneOf = (c: SummaryRow): string => toneVar(stateOf(c) === 'active' ? 'primary' : stateOf(c) === 'planned' ? 'secondary' : 'muted') ?? '';
  const ptsOf = (c: SummaryRow): string => (stateOf(c) === 'planned' ? fmt(tc.picker.planPts, { n: c.planned }) : `${c.done}/${c.planned}`);
  const dates = (c: SummaryRow): string => (c.start ? `${shortDayLabel(c.start, today)}${c.end ? ' → ' + shortDayLabel(c.end, today) : ''}` : '');
  /** The mini bar: done / planned (planned cycles: capacity as an outline). */
  const fill = (c: SummaryRow): number => (c.planned > 0 ? Math.min(1, c.done / c.planned) : 0);
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="cp" class:anim={motionAllowed()} role="dialog" tabindex="-1" aria-label={tc.picker.title} onkeydown={onkey} data-testid="cycle-picker">
  <header class="cp-t">{fmt(tc.picker.heading, { n: cycles.length })}</header>
  <label class="cp-q" class:on={q !== ''}>
    <span class="cp-slash" aria-hidden="true">/</span>
    <input data-no-draft bind:this={input} bind:value={q} oninput={land} type="text" placeholder={tc.picker.placeholder} aria-label={tc.picker.search} autocomplete="off" spellcheck="false" />
  </label>
  {#if rows.length}
    <div class="cp-list">
      <VirtualList bind:this={vl} items={rows} rowH={26} keyOf={(r) => idOf(r)} label={tc.picker.title} active={at >= 0 && rows[at] ? 'cp-' + idOf(rows[at]) : undefined}>
        {#snippet row(r, i)}
          {#if r.kind === 'label'}
            <div class="cp-sec" id={'cp-' + idOf(r)}>{label(r)}</div>
          {:else if r.kind === 'group'}
            <button type="button" tabindex="-1" role="option" aria-selected={i === at} class="cp-grp" class:sel={i === at} id={'cp-' + idOf(r)} onclick={() => setFold(r.key, 'toggle')}><span class="cp-fold" class:open={r.open} aria-hidden="true">›</span><span>{label(r)}</span><small>{plural(tc.picker.count, r.count)}</small></button>
          {:else}
            {@const c = byPath.get(r.path)}
            <button type="button" tabindex="-1" role="option" aria-selected={i === at} class="cp-it" class:sel={i === at} class:shown={r.path === viewed} id={'cp-' + idOf(r)} style={c ? `--tone: ${toneOf(c)}` : ''} onpointerenter={() => (at = i)} onclick={() => onpick(r.path)} data-testid="cycle-pick-row">
              <span class="cp-dot" aria-hidden="true"></span>
              <b class="cp-n">{r.name}</b>
              <span class="cp-d">{c ? dates(c) : ''}</span>
              <span class="cp-goal">{c?.goal ?? ''}</span>
              {#if c}
                <span class="cp-pts">{ptsOf(c)}</span>
                <span class="cp-bar" class:outline={stateOf(c) === 'planned'} class:under={stateOf(c) === 'closed' && c.planned > 0 && c.done < 0.8 * c.planned} aria-hidden="true"><i style="width: {fill(c) * 100}%"></i></span>
                {#if stateOf(c) === 'active'}<span class="cp-tag">{tc.picker.tag}</span>{/if}
              {/if}
            </button>
          {/if}
        {/snippet}
      </VirtualList>
    </div>
  {:else}
    <p class="cp-empty">{tc.picker.empty}</p>
  {/if}
  <p class="cp-hint">{tc.picker.hint}</p>
</div>

<style>
  /* The prototype's cycle picker (lab/projetos main.js cycleSheet + projetos.css .cyclepick). */
  .cp {
    position: absolute; z-index: 40; left: 50%; top: 52px; transform: translateX(-50%); width: min(640px, 92%); height: min(520px, 76%);
    display: flex; flex-direction: column; padding: 6px; box-sizing: border-box; outline: none;
    background: var(--surface-2); border: 1px solid var(--hairline); border-radius: 12px; box-shadow: var(--elev-4);
  }
  .cp.anim { animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; }
  .cp-t { padding: 4px 8px 6px; font-size: 11.5px; color: var(--ink-3); }
  .cp-q { display: flex; align-items: center; gap: 8px; margin: 0 4px 6px; padding: 6px 9px; border-radius: 8px; background: var(--surface-0); border: 1px solid var(--hairline); font-size: 12.5px; }
  .cp-q.on, .cp-q:focus-within { border-color: color-mix(in oklch, var(--accent) 55%, var(--hairline)); }
  .cp-slash { color: var(--ink-3); font-family: var(--font-mono); }
  .cp-q input { all: unset; flex: 1; min-width: 0; color: var(--ink-1); }
  .cp-q input::placeholder { color: var(--ink-3); }
  .cp-list { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .cp-sec { height: 26px; box-sizing: border-box; display: flex; align-items: flex-end; padding: 0 8px 3px; font-size: 11px; color: var(--ink-3); }
  .cp-grp, .cp-it { all: unset; box-sizing: border-box; height: 26px; width: 100%; padding: 0 8px; border-radius: 7px; cursor: pointer; font-size: 12.5px; }
  .cp-grp { display: flex; align-items: center; gap: 8px; color: var(--ink-2); font-weight: 600; }
  .cp-grp small { color: var(--ink-3); font-weight: 400; font-size: 11.5px; }
  .cp-fold { width: 12px; text-align: center; color: var(--ink-3); display: inline-block; transition: rotate 140ms; }
  .cp-fold.open { rotate: 90deg; }
  .cp-it { display: grid; grid-template-columns: 8px 40px 150px minmax(0, 1fr) 52px 54px auto; align-items: center; gap: 10px; }
  .cp-grp.sel, .cp-it.sel { background: color-mix(in oklch, var(--accent) 15%, transparent); }
  .cp-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--tone); }
  .cp-n { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cp-it.shown .cp-n { text-decoration: underline; text-underline-offset: 3px; }
  .cp-d, .cp-pts { font: 11px var(--font-mono); color: var(--ink-3); white-space: nowrap; }
  .cp-pts { text-align: right; }
  .cp-goal { color: var(--ink-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cp-bar { height: 4px; border-radius: 2px; background: color-mix(in oklch, var(--ink-3) 28%, transparent); overflow: hidden; }
  .cp-bar i { display: block; height: 100%; background: var(--tone); }
  .cp-bar.under i { background: var(--color-warning); }
  .cp-bar.outline { background: none; box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--ink-3) 40%, transparent); }
  .cp-tag { font: 10px var(--font-mono); color: var(--accent); border: 1px solid color-mix(in oklch, var(--accent) 45%, var(--hairline)); border-radius: 4px; padding: 0 4px; }
  .cp-empty { margin: 6px 8px; color: var(--ink-3); font-size: var(--text-sm); }
  .cp-hint { margin: 0; padding: 7px 4px 2px; font-size: 10.5px; color: var(--ink-3); line-height: 1.6; }
  :global(.p2-calm) .cp-fold { transition: none; }
  @media (prefers-reduced-motion: reduce) { .cp-fold { transition: none; } }
  @media (max-width: 560px) {
    .cp { top: auto; bottom: 0; left: 0; transform: none; width: 100%; border-radius: 12px 12px 0 0; }
    .cp-it { grid-template-columns: 8px 40px minmax(0, 1fr) 52px; }
    .cp-d, .cp-bar, .cp-tag { display: none; }
  }
</style>
