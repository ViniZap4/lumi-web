<script lang="ts">
  // Ciclo (SPEC-NAVEGACAO-PROJETOS §2, §6): the sprint ruler over two
  // columns, Backlog (rank order) │ the viewed cycle with its capacity bar
  // and burndown strip (`cycle.report`). Issues a close carried out of the
  // viewed cycle follow its own, marked "levada → S92". The cursor and the
  // keys are the project view's; this view draws them and reveals rows.
  // Empty values never show (SPEC-PROPRIEDADES §placement). Lazy chunk.
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { Report, SummaryRow } from '../../lib/ops/projects2-cycles.ts';
  import type { ProjectNote, Row } from '../../lib/projects2/types.ts';
  import type { CycleColumns } from '../../lib/projects2/cycle-view.ts';
  import { nameOf, stateOf } from '../../lib/projects2/nav/ruler.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';
  import tc from '../../lib/i18n/catalog/cycles.ts';
  import CycleRuler from './CycleRuler.svelte';
  import VirtualList from './VirtualList.svelte';
  import IssueRow from './IssueRow.svelte';

  interface Props {
    cycles: readonly SummaryRow[];
    max: number;
    viewed: number;
    report: Report | null;
    calculating: boolean;
    local: boolean;
    today: string;
    cols: CycleColumns;
    /** The focused column: 0 Backlog, 1 the cycle. */
    col: 0 | 1;
    reg: IssueRegistry;
    projects: ReadonlyMap<string, ProjectNote>;
    here: string;
    cur: string | null;
    selected: ReadonlySet<string>;
    fresh: ReadonlySet<string>;
    /** The live scrub: the cycle column swaps without its enter animation. */
    scrubbing?: boolean;
    onpickcycle: (i: number) => void;
    onscrub: (i: number) => void;
    onall: () => void;
    onpick: (r: Row, col: 0 | 1, e: MouseEvent) => void;
    onopen: (r: Row) => void;
    onstatus: (r: Row) => void;
  }
  const { cycles, max, viewed, report, calculating, local, today, cols, col, reg, projects, here, cur, selected, fresh, scrubbing = false, onpickcycle, onscrub, onall, onpick, onopen, onstatus }: Props = $props();

  type Item = { row: Row; carried: boolean };
  const left = $derived<Item[]>(cols.backlog.map((row) => ({ row, carried: false })));
  const right = $derived<Item[]>([...cols.cycle.map((row) => ({ row, carried: false })), ...cols.carried.map((row) => ({ row, carried: true }))]);
  const c = $derived(cycles[viewed] ?? null);
  const overview = $derived(projects.get(here)?.overview === true);
  const byPath = $derived(new Map(cycles.map((x) => [x.path, x])));

  let lref = $state<{ reveal(i: number): void; page(): number } | null>(null);
  let rref = $state<{ reveal(i: number): void; page(): number } | null>(null);

  export function reveal(path: string): void {
    const i = left.findIndex((x) => x.row.path === path);
    if (i >= 0) return lref?.reveal(i);
    const j = right.findIndex((x) => x.row.path === path);
    if (j >= 0) rref?.reveal(j);
  }
  export function page(): number {
    return (col === 0 ? lref : rref)?.page() ?? 10;
  }

  const range = (x: SummaryRow): string => (x.start ? `${shortDayLabel(x.start, today)}${x.end ? ' → ' + shortDayLabel(x.end, today) : ''}` : '');
  const carriedTo = (r: Row): string => {
    const to = r.cycle ? byPath.get(r.cycle) : null;
    return to ? fmt(tc.col.carried, { name: nameOf(to) }) : '';
  };

  // The burndown strip: remaining against ideal, one small drawing.
  const W = 120;
  const SH = 22;
  const strip = $derived.by(() => {
    const b = report?.burndown ?? [];
    const top = Math.max(1, report?.points.planned ?? 0, ...b.map((p) => p.remaining ?? 0));
    if (b.length < 2) return null;
    const x = (i: number): number => (i / (b.length - 1)) * W;
    const y = (v: number): number => SH - 2 - (v / top) * (SH - 4);
    const ideal = b.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.ideal).toFixed(1)}`).join(' ');
    let real = '';
    b.forEach((p, i) => {
      if (p.remaining == null) return;
      real += `${real ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.remaining).toFixed(1)} `;
    });
    return { ideal, real: real.trim() };
  });
  const load = $derived(report?.load != null ? Math.round(report.load * 100) : null);
</script>

<div class="cy" data-testid="cycle-view">
  <CycleRuler {cycles} {max} {viewed} {today} {calculating} onpick={onpickcycle} {onscrub} {onall} />
  {#if local}<p class="cy-local">{tc.ruler.local}</p>{/if}
  <div class="cy-cols">
    <section class="cy-col" class:focus={col === 0} aria-label={tc.col.backlog} data-testid="cycle-backlog">
      <header class="cy-h"><span class="cy-t">{tc.col.backlog}</span><span class="cy-n">{left.length}</span></header>
      {#if left.length}
        <VirtualList bind:this={lref} items={left} rowH={32} keyOf={(it) => it.row.path} label={tc.col.backlog} active={col === 0 && cur ? 'p2-r-' + cur : undefined}>
          {#snippet row(it)}
            <IssueRow id={'p2-r-' + it.row.path} row={it.row} {reg} {projects} here={overview ? undefined : here} cur={col === 0 && cur === it.row.path} selected={selected.has(it.row.path)} fresh={fresh.has(it.row.path)} onpick={(e) => onpick(it.row, 0, e)} onopen={() => onopen(it.row)} onstatus={() => onstatus(it.row)} />
          {/snippet}
        </VirtualList>
      {:else}
        <p class="cy-empty">{tc.col.empty}</p>
      {/if}
    </section>
    {#key scrubbing ? 'scrub' : (c?.path ?? '')}
      <section class="cy-col" class:focus={col === 1} class:fade={motionAllowed() && !scrubbing} aria-label={c ? nameOf(c) : ''} data-testid="cycle-column">
        {#if c}
          <header class="cy-h cy-ch">
            <span class="cy-t">{nameOf(c)}</span>
            <span class="cy-s" data-state={stateOf(c)}>{tc.state[stateOf(c)]}</span>
            {#if range(c)}<span class="cy-d">{range(c)}</span>{/if}
            <span class="cy-sp"></span>
            {#if report}<span class="cy-pts">{fmt(tc.col.pts, { done: report.points.done, planned: report.points.planned })}</span>{/if}
          </header>
          {#if c.goal}<p class="cy-goal">{c.goal}</p>{/if}
          {#if load != null || strip}
            <div class="cy-meter">
              {#if load != null}
                <span class="cy-load" class:over={load > 100} title={fmt(tc.col.load, { pct: load })}><span style="width: {Math.min(100, load)}%"></span></span>
                <span class="cy-lt">{fmt(tc.col.load, { pct: load })}</span>
              {/if}
              {#if strip}
                <svg class="cy-burn" viewBox="0 0 {W} {SH}" width={W} height={SH} role="img" aria-label={fmt(tc.col.burndown, { name: nameOf(c) })}>
                  <path d={strip.ideal} class="ideal" />
                  {#if strip.real}<path d={strip.real} class="real" />{/if}
                </svg>
              {/if}
            </div>
          {/if}
          {#if right.length}
            <VirtualList bind:this={rref} items={right} rowH={32} keyOf={(it) => it.row.path} label={nameOf(c)} active={col === 1 && cur ? 'p2-r-' + cur : undefined}>
              {#snippet row(it)}
                <IssueRow id={'p2-r-' + it.row.path} row={it.row} {reg} {projects} here={overview ? undefined : here} ghost={it.carried} note={it.carried ? carriedTo(it.row) : undefined} noteTitle={it.carried ? tc.col.carriedTitle : undefined} cur={col === 1 && cur === it.row.path} selected={selected.has(it.row.path)} fresh={fresh.has(it.row.path)} onpick={(e) => onpick(it.row, 1, e)} onopen={() => onopen(it.row)} onstatus={() => onstatus(it.row)} />
              {/snippet}
            </VirtualList>
          {:else}
            <p class="cy-empty">{tc.col.empty}</p>
          {/if}
        {/if}
      </section>
    {/key}
  </div>
</div>

<style>
  .cy { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  .cy-local { margin: 2px var(--sp-3) 0; font-size: var(--text-xs); color: var(--ink-3); }
  .cy-cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .cy-col { min-height: 0; display: flex; flex-direction: column; border-right: 1px solid var(--hairline); }
  .cy-col:last-child { border-right: 0; }
  .cy-col.fade { animation: cy-in 120ms ease-out both; }
  @keyframes cy-in { from { opacity: 0; } }
  .cy-h { display: flex; align-items: baseline; gap: 8px; padding: 6px var(--sp-3) 4px; font-size: var(--text-xs); color: var(--ink-3); border-bottom: 1px solid var(--hairline); }
  .cy-col.focus .cy-h { color: var(--ink-1); box-shadow: inset 0 -1px 0 var(--accent); }
  .cy-t { font-weight: 600; text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .cy-n, .cy-pts { font-variant-numeric: tabular-nums; }
  .cy-s[data-state='active'] { color: var(--color-primary); }
  .cy-sp { flex: 1; }
  .cy-goal { margin: 4px var(--sp-3) 0; font-size: var(--text-xs); color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cy-meter { display: flex; align-items: center; gap: 8px; padding: 4px var(--sp-3); }
  .cy-load { width: 90px; height: 4px; border-radius: 2px; background: var(--surface-2); overflow: hidden; }
  .cy-load span { display: block; height: 100%; background: var(--ink-3); }
  .cy-load.over span { background: var(--color-warning); }
  .cy-lt { font-size: var(--text-xs); color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .cy-burn { margin-left: auto; overflow: visible; }
  .cy-burn path { fill: none; stroke-width: 1.4; }
  .cy-burn .ideal { stroke: var(--ink-3); stroke-dasharray: 2 2; opacity: 0.7; }
  .cy-burn .real { stroke: var(--color-primary); }
  .cy-empty { margin: var(--sp-4) var(--sp-3); color: var(--ink-3); font-size: var(--text-sm); }
  :global(.p2-calm) .cy-col.fade { animation: none; }
  @media (max-width: 640px) {
    .cy-cols { grid-template-columns: minmax(0, 1fr); }
    .cy-col:not(.focus) { display: none; }
  }
</style>
