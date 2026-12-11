<script lang="ts">
  // The arrows of a note board's flow (docs/SPEC-QUADRO-VIVO.md §2.2, §3):
  // a short arrow between stacked lanes of one step (the branch) and dashed
  // return arrows routed under the lanes; forward transitions are never
  // drawn (the column order says it). Measured from the lanes' rects, so it
  // follows any layout; drawn in once, then still (0 frames at rest).
  import { onMount, tick } from 'svelte';
  import type { FlowArrow } from '../../lib/ops/flow.ts';
  import { animate, motionAllowed } from '../../lib/motion.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';

  interface Props {
    /** The lanes' container (position: relative). */
    host: HTMLElement | null;
    arrows: readonly FlowArrow[];
    /** CSS colour of a lane (tone var). */
    colorOf: (lane: string) => string;
    /** The focused lane: its arrows light up, the others dim. */
    hot?: string | null;
    /** Re-measure when this changes (the board text). */
    rev?: unknown;
  }
  const { host, arrows, colorOf, hot = null, rev }: Props = $props();

  interface Geom { i: number; a: string; b: string; kind: 'branch' | 'return'; d: string; color: string; lx?: number; ly?: number }
  let geom = $state<Geom[]>([]);
  let w = $state(0);
  let h = $state(0);
  const uid = Math.random().toString(36).slice(2, 8);
  let drawn = false;

  function measure(): void {
    const b = host;
    if (!b) return;
    const o = b.getBoundingClientRect();
    const lanes = new Map<string, { l: number; r: number; t: number; b: number }>();
    let bottom = 0;
    b.querySelectorAll<HTMLElement>('[data-flow-lane]').forEach((el) => {
      const r = el.getBoundingClientRect();
      const box = { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top };
      lanes.set(el.dataset.flowLane ?? '', box);
      bottom = Math.max(bottom, box.b);
    });
    const out: Geom[] = [];
    let back = 0;
    arrows.forEach((ar, i) => {
      const A = lanes.get(ar.from);
      const B = lanes.get(ar.to);
      if (!A || !B) return;
      if (ar.kind === 'return') {
        const y = bottom + 26 + back * 24;
        back++;
        const x1 = A.l + 38;
        const x2 = B.r - 38;
        const rr = 14;
        const d = `M${x1},${A.b + 1} L${x1},${y - rr} Q${x1},${y} ${x1 - rr},${y} L${x2 + rr},${y} Q${x2},${y} ${x2},${y - rr} L${x2},${B.b + 3}`;
        out.push({ i, a: ar.from, b: ar.to, kind: 'return', d, color: 'var(--color-warning)', lx: (x1 + x2) / 2, ly: y + 15 });
      } else {
        const x = A.r - 26;
        const d = A.b <= B.t ? `M${x},${A.b + 1} L${x},${B.t - 3}` : `M${x},${A.t - 1} L${x},${B.b + 3}`;
        out.push({ i, a: ar.from, b: ar.to, kind: 'branch', d, color: colorOf(ar.to) });
      }
    });
    w = b.scrollWidth;
    h = Math.max(b.scrollHeight, bottom + 26 + back * 24 + 24);
    const first = !drawn && out.length > 0;
    geom = out;
    if (first) {
      drawn = true;
      if (motionAllowed()) {
        void tick().then(() => {
          b.querySelectorAll<SVGPathElement>(`svg[data-flow-arrows="${uid}"] path[data-t]`).forEach((p, k) => {
            const len = p.getTotalLength?.() ?? 0;
            if (len) animate(p, [{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], 520, 'cubic-bezier(.2,.8,.2,1)', 200 + k * 90);
          });
        });
      }
    }
  }

  $effect(() => {
    void arrows;
    void rev;
    void host;
    void tick().then(measure);
  });
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    });
    // The host keeps the visible height (LUMI-290): watch the lanes too,
    // whose heights follow their cards.
    const watch = () => host?.querySelectorAll<HTMLElement>('[data-flow-lane]').forEach((el) => ro.observe(el));
    const t = setInterval(() => host && (ro.observe(host), watch(), clearInterval(t)), 50);
    const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(watch) : null;
    const t2 = setInterval(() => host && (mo?.observe(host, { childList: true }), clearInterval(t2)), 50);
    return () => {
      clearInterval(t);
      clearInterval(t2);
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo?.disconnect();
    };
  });
</script>

<svg class="nfa" data-flow-arrows={uid} width={w} height={h} viewBox="0 0 {w} {h}" aria-hidden="true">
  <defs>
    {#each geom as g (g.i)}
      <marker id="nfa{uid}-{g.i}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill={g.color} /></marker>
    {/each}
  </defs>
  {#each geom as g (g.i)}
    <path data-t={g.i} class:ret={g.kind === 'return'} class:hot={hot === g.a} class:dim={!!hot && hot !== g.a} d={g.d} fill="none" stroke={g.color} stroke-width="1.6" stroke-linecap="round" stroke-dasharray={g.kind === 'return' ? '5 5' : undefined} marker-end="url(#nfa{uid}-{g.i})" />
    {#if g.kind === 'return' && g.lx != null}
      <text x={g.lx} y={g.ly} text-anchor="middle" fill={g.color} class:dim={!!hot && hot !== g.a}>{fmt(tq.board.returnLabel, { from: g.a, to: g.b })}</text>
    {/if}
  {/each}
</svg>

<style>
  /* The flow board's grid (the Kanban view keeps only the class toggles). */
  /* LUMI-290: the grid is the visible height minus the return tracks
     (--kb-flow-pad); stacked lanes above take their content (at most 45 %
     of the board), the last row takes the rest, so every column is as tall
     as its cards up to the visible height and scrolls inside itself. */
  :global(.kb .kb-lanes.flow) { display: grid; grid-auto-flow: column; grid-auto-columns: var(--kb-lane-w); grid-template-rows: var(--kb-flow-tpl, minmax(0, 1fr)); align-items: start; row-gap: 22px; padding-bottom: var(--kb-flow-pad, 90px); min-height: 0; }
  :global(.kb .kb-lanes.flow > .kb-lane) { position: relative; z-index: 1; width: auto; max-width: none; }
  :global(.kb .kb-lanes.flow > .kb-lane.kb-stack-up) { max-height: 45cqh; }
  :global(.kb-flow-warn) { font: 11px var(--font-mono); color: var(--color-warning); border: 1px solid color-mix(in oklch, var(--color-warning) 45%, var(--hairline)); border-radius: 4px; padding: 0 6px; }
  .nfa { position: absolute; left: 0; top: 0; pointer-events: none; z-index: 0; overflow: visible; }
  .nfa path { opacity: 0.5; transition: opacity 200ms, stroke-width 200ms; }
  .nfa path.ret { opacity: 0.75; }
  .nfa path.hot { opacity: 1; stroke-width: 2.2; }
  .nfa path.dim { opacity: 0.28; }
  .nfa text { font: 10.5px var(--font-mono); opacity: 0.85; }
  .nfa text.dim { opacity: 0.35; }
</style>
