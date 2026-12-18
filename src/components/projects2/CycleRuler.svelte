<script lang="ts">
  // The sprint ruler (SPEC-NAVEGACAO-PROJETOS §6.1, §6.5–§6.7): one row, the
  // labelled window of `L` cycles centred on the viewed one, every other
  // cycle a tick in its slot (heights = the project's points from
  // `cycle.summary`). The ticks are ONE canvas redrawn per frame (O(n), no
  // DOM churn); the labels are `L` reused buttons. A viewed-cycle change
  // glides the fractional centre on the glide spring (retargeted, never
  // queued; Reduce Motion: jumps). Hover snaps to the nearest cycle; a drag
  // scrubs with the positions frozen at pointer-down; `Esc` during a drag
  // goes back.
  import { onDestroy } from 'svelte';
  import { Spring, SPRING, motionAllowed } from '../../lib/motion.ts';
  import { toneVar } from '../../lib/tones.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tc from '../../lib/i18n/catalog/cycles.ts';
  import type { SummaryRow } from '../../lib/ops/projects2-cycles.ts';
  import { buckets, groupSize, labelsForWidth, MIN_PITCH_PX, nameOf, nearest, positions, rulerWindow, stateOf, ticks as ticksOf, activeIndex, type Tick } from '../../lib/projects2/nav/ruler.ts';
  import { shortDayLabel } from '../../lib/date-chips.ts';

  interface Props {
    cycles: readonly SummaryRow[];
    /** `max_points` of the whole set. */
    max: number;
    viewed: number;
    today: string;
    calculating?: boolean;
    onpick: (i: number) => void;
    /** Live while a drag scrubs (one call per frame). */
    onscrub?: (i: number) => void;
    onall: () => void;
  }
  const { cycles, max, viewed, today, calculating = false, onpick, onscrub, onall }: Props = $props();

  let rowW = $state(0);
  let trackW = $state(0);
  let canvas = $state<HTMLCanvasElement | null>(null);
  const n = $derived(cycles.length);
  const L = $derived(labelsForWidth(rowW || 800));
  const win = $derived(rulerWindow(n, viewed, L));
  /** The fractional centre: the glide spring's value. */
  let c = $state(0);
  const spring = new Spring(SPRING.glide.params, 0, 0, { restDelta: 0.002, restSpeed: 0.01 });
  let raf = 0;
  let lastT = 0;

  $effect(() => {
    const target = win?.centre ?? 0;
    if (!motionAllowed() || !lastT) {
      spring.x = target;
      spring.v = 0;
      spring.setTarget(target);
      c = target;
      lastT = 1;
      return;
    }
    spring.setTarget(target);
    if (!raf) raf = requestAnimationFrame(frame);
  });

  function frame(t: number): void {
    const dt = lastT > 1 ? Math.min(0.05, (t - lastT) / 1000) : 1 / 60;
    lastT = t;
    const done = spring.step(dt);
    c = spring.x;
    raf = done ? 0 : requestAnimationFrame(frame);
    if (done) lastT = 1;
  }
  onDestroy(() => cancelAnimationFrame(raf));

  const xs = $derived(positions(n, L, c));
  const ts = $derived<Tick[]>(ticksOf(cycles, max || undefined));
  const act = $derived(activeIndex(cycles));
  const labelIdx = $derived(win ? Array.from({ length: win.last - win.first + 1 }, (_, k) => win.first + k) : []);
  const labelW = $derived(n <= L ? 100 / Math.max(1, n) : 40 / L);

  /** Past 200 cycles adjacent ticks merge (groups counted outward from the window). */
  const bucketsNow = $derived(win && trackW ? buckets(ts, win.first, win.last, groupSize(n, L, trackW, MIN_PITCH_PX)) : []);

  const stateWord = (r: SummaryRow): string => tc.state[stateOf(r)];
  const ariaOf = (r: SummaryRow): string => fmt(tc.ruler.tick, { name: nameOf(r), state: stateWord(r), done: r.done, planned: r.planned }) + (stateOf(r) === 'closed' && r.planned > 0 && r.done < 0.8 * r.planned ? tc.ruler.under : '');

  // ---- the ticks: one canvas ------------------------------------------------------------
  const H = 34;
  $effect(() => {
    const cv = canvas;
    const w = trackW;
    if (!cv || !w || !win) return;
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
    if (cv.height !== Math.round(H * dpr)) cv.height = Math.round(H * dpr);
    const g = cv.getContext?.('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, H);
    const css = getComputedStyle(cv);
    const color = (tone: string): string => {
      const v = /var\((--[^)]+)\)/.exec(toneVar(tone) ?? '')?.[1];
      return (v && css.getPropertyValue(v).trim()) || css.color;
    };
    const marks = bucketsNow;
    // The prototype's ticks: standing on the track's baseline, 4 px + height × 22 px;
    // 2 px wide (the active one 3 px, full strength); planned ticks an outline.
    const base = H - 1;
    for (const b of marks) {
      let x = 0;
      for (let k = b.from; k <= b.to; k++) x += xs[k];
      x = ((x / (b.to - b.from + 1)) * w) / 100;
      const h = 4 + b.height * 22;
      const primary = b.tone === 'primary' && !calculating;
      const wide = primary || b.style === 'outline' ? 3 : 2;
      g.fillStyle = g.strokeStyle = calculating ? color('muted') : color(b.tone);
      g.globalAlpha = primary ? 1 : b.style === 'outline' ? 0.45 : 0.75;
      if (b.style === 'solid') g.fillRect(Math.round(x - wide / 2), base - h, wide, h);
      else {
        g.lineWidth = 1;
        g.setLineDash(b.style === 'dotted' ? [1, 2] : []);
        g.strokeRect(Math.round(x - wide / 2) + 0.5, base - h + 0.5, wide - 1, h - 1);
        g.setLineDash([]);
      }
    }
    g.globalAlpha = 1;
  });

  // ---- hover, click, drag -------------------------------------------------------------
  let hover = $state(-1);
  let drag: { frozen: number[]; from: number; moved: boolean; at: number } | null = null;
  let scrubRaf = 0;
  let scrubTo = -1;

  const pct = (e: PointerEvent, el: HTMLElement): number => {
    const r = el.getBoundingClientRect();
    return r.width ? ((e.clientX - r.left) / r.width) * 100 : 0;
  };

  function down(e: PointerEvent): void {
    if (e.button !== 0 || !n) return;
    const el = e.currentTarget as HTMLElement;
    drag = { frozen: [...xs], from: viewed, moved: false, at: nearest(xs, pct(e, el)) };
    el.setPointerCapture?.(e.pointerId);
    window.addEventListener('keydown', escDrag, true);
  }

  function move(e: PointerEvent): void {
    const el = e.currentTarget as HTMLElement;
    const x = pct(e, el);
    if (!drag) {
      hover = nearest(xs, x);
      return;
    }
    const i = nearest(drag.frozen, x);
    hover = i;
    if (i === drag.at && !drag.moved) return;
    drag.moved = true;
    drag.at = i;
    scrubTo = i;
    if (!scrubRaf)
      scrubRaf = requestAnimationFrame(() => {
        scrubRaf = 0;
        if (drag && scrubTo >= 0) onscrub?.(scrubTo);
      });
  }

  function up(): void {
    window.removeEventListener('keydown', escDrag, true);
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.moved) onpick(d.at);
    else if (d.at >= 0) onpick(d.at);
  }

  function escDrag(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || !drag) return;
    e.preventDefault();
    e.stopPropagation();
    const from = drag.from;
    drag = null;
    window.removeEventListener('keydown', escDrag, true);
    onpick(from);
  }
  onDestroy(() => {
    window.removeEventListener('keydown', escDrag, true);
    cancelAnimationFrame(scrubRaf);
  });

  function sliderKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    onpick(Math.max(0, Math.min(n - 1, viewed + (e.key === 'ArrowLeft' ? -1 : 1))));
  }

  const card = $derived(hover >= 0 && hover < n ? cycles[hover] : null);
  /** A merged mark's card names its range ("S12–S14") with the summed points. */
  const group = $derived.by(() => {
    if (hover < 0) return null;
    const b = bucketsNow.find((x) => x.from <= hover && hover <= x.to);
    if (!b || b.from === b.to) return null;
    const ms = cycles.slice(b.from, b.to + 1);
    const sum = (k: 'done' | 'planned'): number => Math.round(ms.reduce((t, r) => t + r[k], 0) * 100) / 100;
    return { name: fmt(tc.ruler.range, { first: nameOf(ms[0]), last: nameOf(ms[ms.length - 1]) }), start: ms[0].start, end: ms[ms.length - 1].end, done: sum('done'), planned: sum('planned') };
  });
  // The card sits under the hovered cycle, kept inside the row (200 px wide).
  const cardX = $derived(hover >= 0 ? Math.max(100, Math.min(Math.max(100, rowW - 100), ((xs[hover] ?? 50) * trackW) / 100)) : 0);
  const dates = (r: SummaryRow): string => (r.start ? `${shortDayLabel(r.start, today)}${r.end ? ' → ' + shortDayLabel(r.end, today) : ''}` : '');
  const cur = $derived(cycles[viewed] ?? null);
</script>

<div class="cr" bind:clientWidth={rowW} data-testid="cycle-ruler">
  {#if L === 1 && cur}
    <!-- The compact stepper (< 360 px): same keys. -->
    <div class="cr-step">
      <button type="button" tabindex="-1" class="cr-arr" disabled={viewed <= 0} onclick={() => onpick(viewed - 1)} aria-label={tc.edge.firstCycle}>‹</button>
      <span class="cr-sname">{nameOf(cur)} · {stateWord(cur)}</span>
      <button type="button" tabindex="-1" class="cr-arr" disabled={viewed >= n - 1} onclick={() => onpick(viewed + 1)} aria-label={tc.edge.lastCycle}>›</button>
    </div>
  {:else}
    <div
      class="cr-track"
      bind:clientWidth={trackW}
      role="slider"
      tabindex="-1"
      aria-label={tc.ruler.aria}
      aria-valuemin={1}
      aria-valuemax={n}
      aria-valuenow={viewed + 1}
      aria-valuetext={cur ? ariaOf(cur) : ''}
      onkeydown={sliderKey}
      onpointerdown={down}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
      onpointerleave={() => { if (!drag) hover = -1; }}
    >
      <canvas bind:this={canvas} class="cr-ticks" style="width: {trackW}px; height: {H}px" aria-hidden="true"></canvas>
      {#each labelIdx as i, k (k)}
        {@const r = cycles[i]}
        {@const st = stateOf(r)}
        <button
          type="button"
          tabindex="-1"
          class="cr-label"
          class:viewed={i === viewed}
          data-state={st}
          style="left: {xs[i]}%; max-width: calc({labelW}% - 4px); --tone: {calculating ? toneVar('muted') : toneVar(i === act ? 'primary' : st === 'closed' && r.planned > 0 && r.done < 0.8 * r.planned ? 'warning' : 'muted')}"
          aria-label={ariaOf(r)}
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => onpick(i)}
          data-testid="cycle-label"
        >{#if i === act}<span class="cr-dot" aria-hidden="true"></span>{/if}<span class="cr-name">{nameOf(r)}</span></button>
      {/each}
    </div>
  {/if}
  <button type="button" tabindex="-1" class="cr-all" onclick={onall} data-testid="cycle-all">{fmt(tc.ruler.all, { n })}</button>
  {#if calculating}<span class="cr-calc" aria-live="polite">{tc.ruler.calculating}</span>{/if}
  {#if card}
    <div class="cr-card" style="left: {cardX}px" role="tooltip" data-testid="cycle-card">
      {#if group}
        <strong>{group.name}</strong>
        {#if group.start}<span>{dates({ ...card, start: group.start, end: group.end })}</span>{/if}
        <span class="cr-p">{fmt(tc.ruler.delivered, { done: group.done, planned: group.planned })}</span>
      {:else}
      <strong>{nameOf(card)} · {stateWord(card)}</strong>
      {#if dates(card)}<span>{dates(card)}</span>{/if}
      {#if card.goal}<span class="cr-g">{card.goal}</span>{/if}
      <span class="cr-p">{stateOf(card) === 'planned' ? fmt(tc.ruler.plannedPts, { n: card.planned }) : fmt(tc.ruler.delivered, { done: card.done, planned: card.planned })}</span>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* The prototype's ruler (lab/projetos ruler.js + projetos.css): one 34 px row. */
  .cr { position: relative; display: flex; align-items: center; gap: 14px; height: 34px; margin: 4px var(--sp-3) 14px; user-select: none; }
  .cr-track { position: relative; flex: 1; min-width: 0; height: 100%; outline: none; touch-action: pan-y; cursor: ew-resize; color: var(--ink-3); border-bottom: 1px solid var(--hairline); }
  .cr-track:focus-visible { box-shadow: var(--focus-ring); border-radius: 6px; }
  .cr-ticks { position: absolute; inset: 0; pointer-events: none; }
  .cr-label {
    all: unset; position: absolute; bottom: 5px; transform: translateX(-50%); box-sizing: border-box; display: inline-flex; align-items: center; gap: 5px;
    padding: 2px 9px; border-radius: 6px; font-size: 12.5px; font-weight: 600; color: var(--ink-2); white-space: nowrap; overflow: hidden; cursor: pointer;
    border-bottom: 2px solid color-mix(in oklch, var(--tone) 70%, transparent);
  }
  .cr-label[data-state='planned'] { color: var(--ink-3); border-bottom-style: dashed; }
  .cr-label:hover { color: var(--ink-1); }
  .cr-label.viewed { color: var(--ink-1); background: color-mix(in oklch, var(--accent) 18%, var(--surface-2)); box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--accent) 55%, transparent); }
  .cr-name { overflow: hidden; text-overflow: ellipsis; }
  .cr-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-primary); flex: none; }
  .cr-all { all: unset; cursor: pointer; flex: none; padding: 1px 10px; border: 1px solid var(--hairline); border-radius: 999px; font-size: 11.5px; color: var(--ink-2); white-space: nowrap; transition: border-color 90ms, color 90ms; }
  .cr-all:hover { color: var(--ink-1); border-color: color-mix(in oklch, var(--accent) 50%, var(--hairline)); }
  .cr-calc { font-size: var(--text-xs); color: var(--ink-3); }
  .cr-step { flex: 1; display: flex; align-items: center; justify-content: center; gap: var(--sp-2); height: 100%; font-size: 12.5px; font-weight: 600; border-bottom: 1px solid var(--hairline); }
  .cr-arr { all: unset; cursor: pointer; padding: 0 8px; color: var(--ink-2); }
  .cr-arr:disabled { opacity: 0.35; cursor: default; }
  .cr-card {
    position: absolute; top: calc(100% + 6px); transform: translateX(-50%); z-index: 12; width: 200px; display: grid; gap: 2px; padding: 8px 10px; pointer-events: none;
    font-size: 12px; color: var(--ink-3); background: var(--surface-2); border: 1px solid var(--hairline); border-radius: 9px; box-shadow: var(--elev-3);
  }
  .cr-card strong { color: var(--ink-1); font-weight: 600; }
  .cr-g { color: var(--ink-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cr-p { font: 11px var(--font-mono); font-variant-numeric: tabular-nums; }
</style>
