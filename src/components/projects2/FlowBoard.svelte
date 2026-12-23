<script lang="ts">
  // The flow Quadro (docs/SPEC-QUADRO-VIVO.md §3, §13): one column per step,
  // stacked stages inside a step, a short branch arrow inside a stacked
  // step and dashed return arrows routed under the board; no line between
  // columns (left to right is the flow). Cards glide (FLIP on the glide
  // spring) when their place changes, one focus ring glides between cards
  // to the card's RESTING rect, a return runs a short pulse along its arrow.
  // Renders its final layout first and animates transforms only; 0 frames
  // at rest. Lazy chunk (projects).
  import { onMount, tick, untrack } from 'svelte';
  import { animate, cascade, motionAllowed, refuseShake, springIn, springTo, stopSpring, valueOf } from '../../lib/motion.ts';
  import { endLinkDrag, writeLinkDrag, type LinkDrag } from '../../lib/link-drag.ts';
  import type { IssueRegistry } from '../../lib/ops/projects2-parse.ts';
  import type { IssueStats } from '../../lib/projects2/quadro.svelte.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import IssueCard from './IssueCard.svelte';
  import StageIcon from './StageIcon.svelte';
  import type { Row } from '../../lib/projects2/types.ts';
  import type { FlowArrowView, FlowStageView, FlowStepView } from '../../lib/projects2/flow-nav.ts';

  interface Props {
    steps: readonly FlowStepView[];
    arrows: readonly FlowArrowView[];
    reg: IssueRegistry;
    /** The focused card (path) and stage (an empty stage is a focus too). */
    cur: string | null;
    curStage: string | null;
    selected: ReadonlySet<string>;
    fresh: ReadonlySet<string>;
    /** Hide the ring (the keyboard is in the panel). */
    ringHidden?: boolean;
    /** px the viewport insets for the floating panel (LUMI-250). */
    inset?: number;
    insetSide?: 'right' | 'left';
    stats: (r: Row) => IssueStats | null;
    /** A drag from → to: in flow, off flow (warn) or blocked. */
    dragCheck: (from: string, to: string) => 'in' | 'off' | 'block';
    label: string;
    onpick: (r: Row, e: MouseEvent) => void;
    onpickstage: (stage: string) => void;
    onopen: (r: Row) => void;
    ondropcard: (path: string, stage: string, before?: Row) => void;
    /** A card of this board is over a stage, in front of `before` (else at the
     *  end); null: let go with no drop. */
    ondrag?: (d: { path: string; col: string | null; before?: string } | null) => void;
    /** The card's note as a lumi link drag (dropped on a pane: opens it). */
    linkOf?: (r: Row) => LinkDrag | null;
  }
  const { steps, arrows, reg, cur, curStage, selected, fresh, ringHidden = false, inset = 0, insetSide = 'right', stats, dragCheck, label, onpick, onpickstage, onopen, ondropcard, ondrag, linkOf }: Props = $props();

  const LIMIT = 60;
  let wrap = $state<HTMLElement | null>(null);
  let board = $state<HTMLElement | null>(null);
  let ring = $state<HTMLElement | null>(null);
  let svgW = $state(0);
  let svgH = $state(0);
  let stepsRO: ResizeObserver | null = null;
  let geom = $state.raw<{ i: number; a: string; b: string; kind: 'branch' | 'return'; d: string; color: string; lx?: number; ly?: number }[]>([]);
  let narrow = $state(false);
  let dragging = $state<{ path: string; from: string } | null>(null);
  let over = $state<string | null>(null);
  let expanded = $state<ReadonlySet<string>>(new Set());
  let first = true;

  const stageOf = $derived.by(() => {
    const m = new Map<string, FlowStageView>();
    for (const s of steps) for (const g of s.stages) m.set(g.id, g);
    return m;
  });
  const returns = $derived(arrows.filter((a) => a.kind === 'return' && stageOf.has(a.from) && stageOf.has(a.to)));
  /** Room under the board for the return tracks and their labels. */
  const bottomPad = $derived(narrow || !returns.length ? 10 : 40 + (returns.length - 1) * 24 + 22);
  /** Arrows leaving this stage are drawn hot, the others dimmed. */
  const hot = $derived(dragging?.from ?? (cur ? (steps.flatMap((s) => s.stages).find((g) => g.rows.some((r) => r.path === cur))?.id ?? curStage) : curStage));

  /** The return chip of a stage on narrow screens (arrows collapse). */
  function returnChip(id: string): string | null {
    const ts = returns.filter((a) => a.from === id).map((a) => stageOf.get(a.to)?.name ?? a.to);
    return ts.length ? fmt(tq.board.returnsChip, { to: ts.join(', ') }) : null;
  }

  export function reveal(path: string): void {
    for (const s of steps) {
      for (const g of s.stages) {
        const i = g.rows.findIndex((r) => r.path === path);
        if (i >= LIMIT && !expanded.has(g.id)) expanded = new Set([...expanded, g.id]);
      }
    }
    void tick().then(() => {
      const el = board?.querySelector<HTMLElement>(`[data-card="${CSS.escape(path)}"]`);
      el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' });
      placeRing();
    });
  }

  // ---- FLIP (§13): snapshot before the DOM changes, glide after -------------
  let before = new Map<string, DOMRect>();
  $effect.pre(() => {
    void steps;
    untrack(() => {
      before = new Map();
      board?.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => before.set(el.dataset.card!, el.getBoundingClientRect()));
    });
  });
  $effect(() => {
    void steps;
    untrack(() => {
      if (!board) return;
      const els = [...board.querySelectorAll<HTMLElement>('[data-card]')];
      if (first) {
        first = false;
        // First open: cards deal in on glide, 32 ms apart (fade + 10 px rise).
        cascade(els, { y: 10, opacity: 0 }, { step: 32, max: 400, limit: 24, spring: 'glide', delay: 40 });
      } else if (motionAllowed()) {
        for (const el of els) {
          const b = before.get(el.dataset.card!);
          if (!b) continue;
          const a = el.getBoundingClientRect();
          // The resting place: the rect minus any glide still in flight.
          const dx = b.left - (a.left - valueOf(el, 'x'));
          const dy = b.top - (a.top - valueOf(el, 'y'));
          if (Math.abs(dx) + Math.abs(dy) > 0.5) springIn(el, { x: dx, y: dy }, { spring: 'glide', absolute: true });
        }
      }
      measure();
      placeRing();
      board.querySelectorAll<HTMLElement>('.fb-step').forEach((el) => stepsRO?.observe(el));
    });
  });

  // ---- the focus ring: one ring that glides to the card's resting rect ----
  let ringShown = false;
  let ringAt = { x: 0, y: 0 };
  // The panel opened or closed: once the inset has glided, keep the cursor
  // card out from under it (scroll-padding marks the covered strip).
  let lastInset = untrack(() => inset);
  $effect(() => {
    const v = inset;
    if (v === lastInset) return;
    lastInset = v;
    const id = setTimeout(() => {
      const path = untrack(() => cur);
      if (path) reveal(path);
    }, motionAllowed() ? 440 : 0);
    return () => clearTimeout(id);
  });

  function placeRing(): void {
    const r = ring;
    if (!r || !board) return;
    const el = cur ? board.querySelector<HTMLElement>(`[data-card="${CSS.escape(cur)}"]`) : curStage ? board.querySelector<HTMLElement>(`[data-stage="${CSS.escape(curStage)}"] .fb-empty`) : null;
    if (!el) {
      r.style.opacity = '0';
      ringShown = false;
      return;
    }
    const o = board.getBoundingClientRect();
    const a = el.getBoundingClientRect();
    const v = el.closest<HTMLElement>('.fb-step')?.getBoundingClientRect();
    const out = !!v && (a.bottom <= v.top + 1 || a.top >= v.bottom - 1);
    const x = a.left - valueOf(el, 'x') - o.left;
    const y = a.top - valueOf(el, 'y') - o.top;
    r.style.width = `${a.width}px`;
    r.style.height = `${a.height}px`;
    r.style.opacity = ringHidden || out ? '0' : '1';
    // First placement (and Reduce Motion) jumps; later ones glide from
    // wherever the ring is now (a retarget keeps position and velocity).
    if (!ringShown || !springTo(r, { x, y }, { spring: 'glide', from: { x: ringAt.x, y: ringAt.y }, absolute: true })) {
      stopSpring(r);
      r.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    ringAt = { x, y };
    ringShown = true;
  }
  $effect(() => {
    void cur;
    void curStage;
    void ringHidden;
    untrack(() => void tick().then(placeRing));
  });

  // ---- arrows (§3): branch inside a step, returns under the board ----------
  function measure(): void {
    const b = board;
    if (!b) return;
    svgW = b.scrollWidth;
    svgH = b.scrollHeight;
    const o = b.getBoundingClientRect();
    const box = (id: string) => {
      const el = b.querySelector<HTMLElement>(`[data-stage="${CSS.escape(id)}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      // A step scrolls inside itself (LUMI-290): arrows leave and reach a
      // stage at the step's visible edge.
      const v = el.closest<HTMLElement>('.fb-step')?.getBoundingClientRect() ?? r;
      const top = Math.min(Math.max(r.top, v.top), v.bottom);
      const bot = Math.max(Math.min(r.bottom, v.bottom), v.top);
      return { l: r.left - o.left, r: r.right - o.left, t: top - o.top, b: bot - o.top };
    };
    const out: typeof geom = [];
    let back = 0;
    arrows.forEach((ar, i) => {
      const A = box(ar.from);
      const B = box(ar.to);
      if (!A || !B) return;
      const color = ar.kind === 'return' ? 'var(--color-warning)' : (stageOf.get(ar.to)?.color ?? 'var(--ink-3)');
      if (ar.kind === 'return') {
        if (narrow) return;
        const y = svgH - 40 - back * 24;
        back++;
        const x1 = A.l + 38;
        const x2 = B.r - 38;
        const rr = 14;
        const d = `M${x1},${A.b + 1} L${x1},${y - rr} Q${x1},${y} ${x1 - rr},${y} L${x2 + rr},${y} Q${x2},${y} ${x2},${y - rr} L${x2},${B.b + 3}`;
        out.push({ i, a: ar.from, b: ar.to, kind: 'return', d, color, lx: (x1 + x2) / 2, ly: y + 15 });
      } else {
        const x = A.r - 26;
        const top = Math.min(A.b, B.b) === A.b ? A.b + 1 : B.b + 1;
        const bot = Math.min(A.b, B.b) === A.b ? B.t - 3 : A.t - 3;
        const d = A.b <= B.t ? `M${x},${top} L${x},${bot}` : `M${x},${A.t - 1} L${x},${B.b + 3}`;
        out.push({ i, a: ar.from, b: ar.to, kind: 'branch', d, color });
      }
    });
    const firstDraw = !geom.length && out.length;
    geom = out;
    if (firstDraw && motionAllowed()) {
      // Arrows draw in once on the first open (stroke dash, 520 ms, 90 ms apart).
      void tick().then(() => {
        b.parentElement?.querySelectorAll<SVGPathElement>('svg.fb-arrows path[data-t]').forEach((p, k) => {
          const len = p.getTotalLength?.() ?? 0;
          if (!len) return;
          animate(p, [{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], 520, 'cubic-bezier(.2,.8,.2,1)', 260 + k * 90);
        });
      });
    }
  }

  /** A return lights its path once: a short bright dash runs along it (≈ 720 ms). */
  export function pulse(from: string, to: string): void {
    if (!motionAllowed()) return;
    const g = geom.find((x) => x.a === from && x.b === to && x.kind === 'return');
    const svg = board?.parentElement?.querySelector('svg.fb-arrows');
    if (!g || !svg) return;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', g.d);
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', g.color);
    p.setAttribute('stroke-width', '3');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
    const len = p.getTotalLength?.() ?? 0;
    const a = len ? animate(p, [{ strokeDasharray: `28 ${len}`, strokeDashoffset: 0, opacity: 1 }, { strokeDasharray: `28 ${len}`, strokeDashoffset: -len + 28, opacity: 0.2 }], 720, 'cubic-bezier(.45,.05,.3,1)') : null;
    if (a) a.finished.then(() => p.remove(), () => p.remove());
    else p.remove();
  }

  onMount(() => {
    const mq = window.matchMedia?.('(max-width: 640px)');
    const upd = () => (narrow = !!mq?.matches);
    upd();
    mq?.addEventListener?.('change', upd);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { measure(); placeRing(); }) : null;
    if (board) ro?.observe(board);
    // The board keeps the visible height (LUMI-290): the steps' own heights
    // follow their cards ("mais", a card added), so watch them too.
    stepsRO = ro;
    board?.querySelectorAll<HTMLElement>('.fb-step').forEach((el) => ro?.observe(el));
    // A step scrolled inside itself: arrows and the ring follow (one frame).
    let raf = 0;
    const onScroll = (e: Event) => {
      if (!(e.target as HTMLElement | null)?.classList?.contains('fb-step')) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { measure(); placeRing(); });
    };
    board?.addEventListener('scroll', onScroll, true);
    return () => {
      if (dragging) ondrag?.(null); // no dragend comes from a card that is gone
      cancelAnimationFrame(raf);
      board?.removeEventListener('scroll', onScroll, true);
      mq?.removeEventListener?.('change', upd);
      ro?.disconnect();
    };
  });

  // ---- drag and drop ---------------------------------------------------------
  function dropOn(e: DragEvent, stage: string, beforeRow?: Row): void {
    e.preventDefault();
    e.stopPropagation();
    over = null;
    const p = e.dataTransfer?.getData('text/x-lumi-issue') || dragging?.path;
    // A refused stage (policy `block`) shakes once; the view says why.
    if (p && dropState(stage) === 'block') refuseShake(board?.querySelector(`[data-stage="${CSS.escape(stage)}"]`));
    const own = !!dragging;
    dragging = null;
    if (p && p !== beforeRow?.path) ondropcard(p, stage, beforeRow);
    else if (own) ondrag?.(null);
  }
  function startDrag(e: DragEvent, r: Row, from: string): void {
    dragging = { path: r.path, from };
    ondrag?.({ path: r.path, col: null });
    const dt = e.dataTransfer;
    if (!dt) return;
    dt.setData('text/x-lumi-issue', r.path);
    const l = linkOf?.(r);
    if (l) writeLinkDrag(dt, l, (board?.closest('[data-leaf]') as HTMLElement | null)?.dataset.leaf ?? null);
    dt.effectAllowed = l ? 'all' : 'move';
  }
  function dragOver(e: DragEvent, g: FlowStageView): void {
    e.preventDefault();
    over = g.id;
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    if (!dragging || !ondrag) return;
    let i = g.rows.findIndex((r) => r.path === (e.target as Element | null)?.closest<HTMLElement>('[data-card]')?.dataset.card);
    if (i >= 0 && g.rows[i]!.path === dragging.path) i++;
    ondrag({ path: dragging.path, col: g.other ? null : g.id, before: i < 0 ? undefined : g.rows[i]?.path });
  }
  function dragEnd(): void {
    // After a drop there is nothing left to let go.
    if (dragging) ondrag?.(null);
    dragging = null;
    over = null;
    endLinkDrag();
  }
  const dropState = (stage: string): 'in' | 'off' | 'block' | null => (dragging && dragging.from !== stage ? dragCheck(dragging.from, stage) : null);
</script>

<div class="fb-wrap" bind:this={wrap} style="--inset: {inset}px" class:inset-left={insetSide === 'left'} role="group" aria-label={label} data-testid="flow-board">
  <div class="fb-board" bind:this={board} style="padding-bottom: {bottomPad}px">
    {#each steps as step (step.key)}
      <div class="fb-step" class:stacked={step.stages.length > 1}>
        {#each step.stages as g, gi (g.id)}
          {@const ds = dropState(g.id)}
          {@const shown = expanded.has(g.id) ? g.rows : g.rows.slice(0, LIMIT)}
          <section
            class="fb-stage"
            class:other={g.other}
            class:focus-stage={g.id === hot && !g.rows.some((r) => r.path === cur) ? g.id === curStage : g.id === hot}
            class:drop={over === g.id}
            class:target-in={ds === 'in'}
            class:target-off={ds === 'off'}
            class:target-block={over === g.id && ds === 'block'}
            class:target-dim={ds === 'block'}
            style="--tone: {g.color}"
            data-stage={g.id}
            aria-label={fmt(tq.board.stage, { name: g.name, n: g.rows.length })}
            ondragover={(e) => dragOver(e, g)}
            ondragleave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) over = over === g.id ? null : over; }}
            ondrop={(e) => dropOn(e, g.id)}
          >
            <header class="fb-head">
              <span class="fb-icon"><StageIcon icon={g.icon} /></span>
              <span class="fb-name">{g.name}</span>
              <span class="fb-n">{g.rows.length}</span>
              {#if narrow && returnChip(g.id)}<span class="fb-retchip">{returnChip(g.id)}</span>
              {:else if step.stages.length > 1}<span class="fb-hint">{gi < step.stages.length - 1 ? tq.board.stackDown : tq.board.stackUp}</span>{/if}
            </header>
            <div class="fb-cards">
              {#if !g.rows.length}
                <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                <div class="fb-empty" onclick={() => onpickstage(g.id)}>{tq.board.empty}</div>
              {/if}
              {#each shown as r (r.path)}
                <div class="fb-card" data-card={r.path}>
                  <IssueCard
                    id={'p2-r-' + r.path}
                    row={r}
                    {reg}
                    flow
                    stats={stats(r)}
                    cur={cur === r.path}
                    selected={selected.has(r.path)}
                    fresh={fresh.has(r.path)}
                    onpick={(e) => onpick(r, e)}
                    onopen={() => onopen(r)}
                    ondragstart={(e) => startDrag(e, r, g.id)}
                    ondragend={dragEnd}
                    ondrop={(e) => dropOn(e, g.id, r)}
                  />
                </div>
              {/each}
              {#if g.rows.length > shown.length}
                <button type="button" class="fb-more" tabindex="-1" onclick={() => (expanded = new Set([...expanded, g.id]))}>{fmt(tq.board.more, { n: g.rows.length - shown.length })}</button>
              {/if}
            </div>
          </section>
        {/each}
      </div>
    {/each}
    <div class="fb-ring" bind:this={ring} aria-hidden="true"></div>
  </div>
  <svg class="fb-arrows" width={svgW} height={svgH} viewBox="0 0 {svgW} {svgH}" aria-hidden="true">
    <defs>
      {#each geom as g (g.i)}
        <marker id="fbm{g.i}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,1 L9,5 L0,9 z" fill={g.color} /></marker>
      {/each}
    </defs>
    {#each geom as g (g.i)}
      <path
        data-t={g.i}
        class:hot={hot === g.a}
        class:dim={!!hot && hot !== g.a}
        class:ret={g.kind === 'return'}
        d={g.d}
        fill="none"
        stroke={g.color}
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-dasharray={g.kind === 'return' ? '5 5' : undefined}
        marker-end="url(#fbm{g.i})"
      />
      {#if g.kind === 'return' && g.lx != null}
        <text x={g.lx} y={g.ly} fill={g.color} class:dim={!!hot && hot !== g.a} text-anchor="middle">{fmt(tq.board.returnLabel, { from: stageOf.get(g.a)?.name ?? g.a, to: stageOf.get(g.b)?.name ?? g.b })}</text>
      {/if}
    {/each}
  </svg>
</div>

<style>
  .fb-wrap {
    --fb-col: minmax(220px, 1fr);
    position: relative;
    flex: 1;
    min-height: 0;
    /* LUMI-290: the board scrolls sideways only; each step (its stacked
       stages) is as tall as its cards up to the visible height, minus the
       return tracks (the board's bottom padding), and scrolls inside. */
    display: flex;
    flex-direction: column;
    overflow-x: auto;
    overflow-y: hidden;
    padding: var(--sp-2) var(--sp-3) 0;
    padding-right: calc(var(--sp-3) + var(--inset, 0px));
    scroll-padding-inline: var(--sp-3) calc(var(--sp-3) + var(--inset, 0px));
    transition: padding var(--spring-glide-ms, 420ms) var(--spring-glide, cubic-bezier(.2, .8, .2, 1));
    scrollbar-width: thin;
  }
  .fb-wrap.inset-left { padding-right: var(--sp-3); padding-left: calc(var(--sp-3) + var(--inset, 0px)); scroll-padding-inline: calc(var(--sp-3) + var(--inset, 0px)) var(--sp-3); }
  .fb-board { position: relative; z-index: 1; flex: 1; min-height: 0; box-sizing: border-box; display: grid; grid-auto-flow: column; grid-auto-columns: var(--fb-col); grid-template-rows: minmax(0, 1fr); align-items: start; gap: 14px; min-width: min-content; padding-top: 2px; }
  .fb-arrows { position: absolute; left: var(--sp-3); top: var(--sp-2); pointer-events: none; z-index: 0; overflow: visible; }
  .fb-wrap.inset-left .fb-arrows { left: calc(var(--sp-3) + var(--inset, 0px)); }
  .fb-arrows path { opacity: 0.5; transition: opacity 200ms, stroke-width 200ms; }
  .fb-arrows path.ret { opacity: 0.75; }
  .fb-arrows path.hot { opacity: 1; stroke-width: 2.2; }
  .fb-arrows path.dim { opacity: 0.28; }
  .fb-arrows text { font: 10.5px var(--font-mono); opacity: 0.85; transition: opacity 200ms; }
  .fb-arrows text.dim { opacity: 0.35; }
  .fb-step { display: flex; flex-direction: column; gap: 12px; min-width: 0; max-height: 100%; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; border-radius: 12px; }
  .fb-stage {
    --tone: var(--ink-3);
    flex: 1 0 auto;
    display: flex;
    flex-direction: column;
    min-height: 150px;
    position: relative;
    box-sizing: border-box;
    background: var(--surface-1, var(--surface-0));
    border: 1px solid var(--hairline);
    border-radius: 12px;
    padding: 12px 8px 10px;
    transition: border-color 180ms, background-color 180ms;
  }
  .fb-step.stacked .fb-stage { flex: none; min-height: 110px; }
  .fb-step.stacked .fb-stage:last-child { flex: 1 0 auto; }
  .fb-stage.other { border-style: dashed; }
  .fb-stage.focus-stage { border-color: color-mix(in oklch, var(--accent) 32%, var(--hairline)); }
  .fb-stage.target-in { border-color: color-mix(in oklch, var(--tone) 45%, var(--hairline)); }
  .fb-stage.drop { background-color: color-mix(in oklch, var(--tone) 8%, var(--surface-1, var(--surface-0))); border-color: color-mix(in oklch, var(--tone) 60%, var(--hairline)); }
  .fb-stage.target-off { border-color: var(--color-warning); border-style: dashed; background-color: color-mix(in oklch, var(--color-warning) 6%, var(--surface-1, var(--surface-0))); }
  .fb-stage.target-dim { opacity: 0.5; }
  .fb-stage.target-block { border-color: var(--color-error); border-style: dashed; cursor: not-allowed; }
  .fb-head { display: flex; align-items: center; gap: 8px; margin: 0 4px 10px; font-size: var(--text-sm); min-width: 0; }
  /* A long step scrolls inside itself (LUMI-290): its stage's name stays. */
  .fb-head { position: sticky; top: 0; z-index: 2; margin: -12px -4px 4px; padding: 12px 8px 6px; border-radius: 12px 12px 0 0; background: inherit; }
  .fb-icon { color: var(--tone); display: inline-flex; }
  .fb-name { font-weight: 600; color: var(--ink-1); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fb-n { color: var(--ink-3); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
  .fb-hint { margin-left: auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font: 10px var(--font-mono); color: var(--ink-3); opacity: 0.7; }
  .fb-retchip { margin-left: auto; font: 10px var(--font-mono); color: var(--color-warning); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .fb-cards { display: flex; flex-direction: column; gap: 8px; flex: 1; }
  .fb-card { will-change: auto; }
  .fb-empty { font-size: var(--text-xs); color: var(--ink-3); opacity: 0.6; text-align: center; padding: 16px 0; border: 1px dashed var(--hairline); border-radius: 9px; cursor: default; }
  .fb-more { all: unset; cursor: pointer; text-align: center; font-size: var(--text-xs); color: var(--ink-3); padding: 4px; border-radius: 6px; }
  .fb-more:hover { color: var(--ink-1); background: var(--surface-2); }
  .fb-ring {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    border-radius: 10px;
    pointer-events: none;
    z-index: 3;
    opacity: 0;
    box-shadow: 0 0 0 1.5px var(--accent), 0 0 0 5px color-mix(in oklch, var(--accent) 14%, transparent), 0 10px 30px -14px color-mix(in oklch, var(--accent) 70%, transparent);
    transition: opacity 150ms, width 200ms var(--spring-glide, ease), height 200ms var(--spring-glide, ease);
  }
  .fb-card :global(.ic) { margin: 0; }
  :global([data-motion='reduce']) .fb-wrap, :global([data-motion='reduce']) .fb-ring, :global([data-motion='reduce']) .fb-stage { transition: none; }
  @media (max-width: 640px) {
    .fb-wrap { --fb-col: 82%; scroll-snap-type: x proximity; }
    .fb-step { scroll-snap-align: start; }
  }
</style>
