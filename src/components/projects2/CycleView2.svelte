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
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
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

  const pts = (rs: readonly Row[]): number => Math.round(rs.reduce((t, r) => t + (r.est ?? 1), 0) * 100) / 100;
  const days = (a: string, b: string): number => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000);

  // The sub line: state, goal, dates and (closed) what it delivered; empty parts never show.
  const sub = $derived.by(() => {
    if (!c) return '';
    const st = stateOf(c);
    const parts = [tc.state[st]];
    if (c.goal) parts.push(fmt(tc.col.goal, { goal: c.goal }));
    if (range(c)) parts.push(range(c));
    if (st === 'closed') parts.push(fmt(tc.ruler.delivered, { done: c.done, planned: c.planned }));
    return parts.join(' · ');
  });

  // The capacity bar: the cycle's planned points over its capacity (`cycle.report.load`).
  const cap = $derived(c?.capacity && c.capacity > 0 ? { planned: report?.points.planned ?? c.planned, of: c.capacity } : null);

  // The burndown strip (the prototype's): ideal, remaining, today; 260 × 46.
  const W = 260;
  const SH = 46;
  const strip = $derived.by(() => {
    const b = report?.burndown ?? [];
    if (b.length < 2 || !c?.start || !c.end) return null;
    const top = Math.max(1, report?.points.planned ?? 0, ...b.map((p) => p.remaining ?? 0));
    const x = (i: number): number => (i / (b.length - 1)) * W;
    const y = (v: number): number => SH - 4 - (v / top) * (SH - 10);
    let real = '';
    let now = -1;
    b.forEach((p, i) => {
      if (p.remaining == null) return;
      now = i;
      real += `${real ? ' ' : ''}${x(i).toFixed(1)},${y(p.remaining).toFixed(1)}`;
    });
    const n = days(c.start, c.end) + 1;
    const active = stateOf(c) === 'active' && today >= c.start && today <= c.end;
    const d = active ? days(c.start, today) : -1;
    return {
      ideal: { x1: 0, y1: y(b[0].ideal), x2: W, y2: y(b[b.length - 1].ideal) },
      real,
      today: active ? (d / Math.max(1, n - 1)) * W : null,
      label: active ? fmt(tc.col.day, { d: d + 1, n }) : plural(tc.col.days, n, { pts: report?.points.done ?? c.done }),
      at: now,
    };
  });
</script>

<div class="cy" data-testid="cycle-view">
  <CycleRuler {cycles} {max} {viewed} {today} {calculating} onpick={onpickcycle} {onscrub} {onall} />
  {#if local}<p class="cy-local">{tc.ruler.local}</p>{/if}
  <div class="cy-cols">
    <section class="cy-col" class:focus={col === 0} aria-label={tc.col.backlog} data-testid="cycle-backlog">
      <header class="cy-h">
        <span class="cy-t">{tc.col.backlog}</span><span class="cy-sub">{tc.col.rank}</span>
        {#if left.length}<span class="cy-n">{fmt(tc.col.sum, { n: pts(cols.backlog) })}</span>{/if}
      </header>
      {#if left.length}
        <VirtualList bind:this={lref} items={left} rowH={32} keyOf={(it) => it.row.path} label={tc.col.backlog} active={col === 0 && cur ? 'p2-r-' + cur : undefined}>
          {#snippet row(it, i)}
            <IssueRow id={'p2-r-' + it.row.path} row={it.row} rank={i + 1} {today} {reg} {projects} here={overview ? undefined : here} cur={col === 0 && cur === it.row.path} selected={selected.has(it.row.path)} fresh={fresh.has(it.row.path)} onpick={(e) => onpick(it.row, 0, e)} onopen={() => onopen(it.row)} onstatus={() => onstatus(it.row)} />
          {/snippet}
        </VirtualList>
      {:else}
        <p class="cy-empty">{tc.col.empty}</p>
      {/if}
    </section>
    <div class="cy-div" aria-hidden="true"></div>
    {#key scrubbing ? 'scrub' : (c?.path ?? '')}
      <section class="cy-col" class:focus={col === 1} class:fade={motionAllowed() && !scrubbing} aria-label={c ? nameOf(c) : ''} data-testid="cycle-column">
        {#if c}
          <header class="cy-h">
            <span class="cy-t">{nameOf(c)}</span>
            <span class="cy-sub" data-state={stateOf(c)}>{stateOf(c) === 'active' ? tc.col.activeMark : tc.state[stateOf(c)]}</span>
            {#if cols.cycle.length}<span class="cy-n">{fmt(tc.col.sum, { n: pts(cols.cycle) })}</span>{/if}
          </header>
          <p class="cy-line">{sub}</p>
          {#if cap}
            <div class="cy-cap" class:over={cap.planned > cap.of} data-testid="cycle-capacity">
              <span>{tc.col.capacity}</span>
              <span class="cy-bar"><i style="width: {Math.min(100, (cap.planned / cap.of) * 100)}%"></i></span>
              <span class="cy-mono">{cap.planned}/{cap.of}</span>
            </div>
          {/if}
          {#if strip}
            <div class="cy-burn" data-testid="cycle-burndown">
              <span>{tc.col.burn}</span>
              <svg viewBox="-2 0 {W + 4} {SH}" width={W} height={SH} role="img" aria-label={fmt(tc.col.burndown, { name: nameOf(c) })}>
                <line class="ideal" x1={strip.ideal.x1} y1={strip.ideal.y1} x2={strip.ideal.x2} y2={strip.ideal.y2} />
                {#if strip.real}<polyline class="real" points={strip.real} />{/if}
                {#if strip.today != null}<line class="todayl" x1={strip.today} x2={strip.today} y1="0" y2={SH} />{/if}
              </svg>
              <span class="cy-mono">{strip.label}</span>
            </div>
          {/if}
          {#if right.length}
            <VirtualList bind:this={rref} items={right} rowH={32} keyOf={(it) => it.row.path} label={nameOf(c)} active={col === 1 && cur ? 'p2-r-' + cur : undefined}>
              {#snippet row(it)}
                <IssueRow id={'p2-r-' + it.row.path} row={it.row} {today} {reg} {projects} here={overview ? undefined : here} ghost={it.carried} note={it.carried ? carriedTo(it.row) : undefined} noteTitle={it.carried ? tc.col.carriedTitle : undefined} cur={col === 1 && cur === it.row.path} selected={selected.has(it.row.path)} fresh={fresh.has(it.row.path)} onpick={(e) => onpick(it.row, 1, e)} onopen={() => onopen(it.row)} onstatus={() => onstatus(it.row)} />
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
  /* The prototype's frame: the ruler and Backlog │ cycle in one hairline container. */
  .cy { flex: 1; min-height: 0; display: flex; flex-direction: column; margin: var(--sp-2) var(--sp-3) var(--sp-3); padding-top: 4px; border: 1px solid var(--hairline); border-radius: var(--radius-lg, 14px); background: var(--surface-0, transparent); }
  .cy-local { margin: 0 var(--sp-3) 4px; font-size: var(--text-xs); color: var(--ink-3); }
  /* The prototype's columns: Backlog │ the cycle, a hairline between, the cycle a little wider. */
  .cy-cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 1px minmax(0, 1.25fr); gap: 18px; padding: 0 var(--sp-2); }
  .cy-div { background: var(--hairline); }
  .cy-col { min-height: 0; display: flex; flex-direction: column; padding: 4px; border-radius: 12px; }
  .cy-col.fade { animation: cy-in 120ms ease-out both; }
  @keyframes cy-in { from { opacity: 0; } }
  .cy-h { display: flex; align-items: baseline; gap: 10px; padding: 4px 8px 10px; color: var(--ink-3); }
  .cy-t { font-weight: 600; font-size: var(--text-md, 14px); color: var(--ink-2); }
  .cy-col.focus .cy-t { color: var(--ink-1); }
  .cy-sub { font-size: var(--text-xs); }
  .cy-sub[data-state='active'] { color: var(--color-primary); }
  .cy-n { margin-left: auto; font: var(--text-xs) var(--font-mono); font-variant-numeric: tabular-nums; }
  .cy-line { margin: 0; padding: 0 8px 10px; font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cy-cap, .cy-burn { display: flex; align-items: center; gap: 10px; padding: 0 8px 8px; font-size: var(--text-xs); color: var(--ink-3); }
  .cy-burn { padding-bottom: 10px; }
  .cy-bar { flex: 1; height: 6px; border-radius: 3px; background: color-mix(in oklch, var(--ink-3) 25%, transparent); overflow: hidden; }
  .cy-bar i { display: block; height: 100%; border-radius: 3px; background: var(--accent); transition: width 240ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .cy-cap.over .cy-bar i { background: var(--color-warning); }
  .cy-mono { font-family: var(--font-mono); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .cy-burn svg { overflow: visible; flex: none; }
  .cy-burn .ideal { stroke: var(--ink-3); stroke-dasharray: 3 3; stroke-width: 1; opacity: 0.7; }
  .cy-burn .real { fill: none; stroke: var(--accent); stroke-width: 1.6; stroke-linejoin: round; }
  .cy-burn .todayl { stroke: var(--color-primary); stroke-width: 1; opacity: 0.6; }
  .cy-empty { margin: var(--sp-2) 8px; color: var(--ink-3); font-size: var(--text-sm); }
  :global(.p2-calm) .cy-col.fade, :global(.p2-calm) .cy-bar i { animation: none; transition: none; }
  @media (prefers-reduced-motion: reduce) { .cy-bar i { transition: none; } }
  @media (max-width: 640px) {
    .cy { margin: 0; border: 0; border-radius: 0; }
    .cy-cols { grid-template-columns: minmax(0, 1fr); gap: 0; }
    .cy-div, .cy-col:not(.focus) { display: none; }
  }
</style>
