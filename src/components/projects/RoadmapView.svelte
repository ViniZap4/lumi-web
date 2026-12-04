<script lang="ts">
  // Roadmap (SPEC-PROJECTS §4.4): a timeline over `roadmap.read` —
  // sprints as background bands (the current one highlighted),
  // milestones as diamonds, epics as bars from start to target with
  // their progress, and a today line. Dragging a diamond moves `due`;
  // dragging a bar moves `start`+`target`, its edges one of them
  // (note.meta.set, optimistic, reverted on error). Keys: j/k select,
  // h/l move a day (Shift: a week), Enter opens, w/m zoom, t today.
  // At phone width the timeline becomes a dated list.
  import { untrack } from 'svelte';
  import { roadmap as readRoadmap, setNoteMeta, ProjectOpError, type Roadmap } from '../../lib/projects/api.ts';
  import type { ProjectStore } from '../../lib/projects/store.svelte.ts';
  import { usePaneNotes } from '../../lib/pane-notes.ts';
  import type { ProjectCreate, ProjectView } from '../../views/vault/workspace.svelte.ts';
  import {
    bands as bandsOf,
    items as itemsOf,
    makeScale,
    ticks as ticksOf,
    dayOf,
    isoOf,
    dragChange,
    withChange,
    colorCSS,
    stateLabel,
    shortDate,
    type DragMode,
    type RoadItem,
    type Zoom,
  } from '../../lib/projects/roadmap-scale.ts';
  import tp from '../../lib/i18n/catalog/projects.ts';
  import { fmt } from '../../lib/i18n/core.svelte.ts';

  interface Props {
    store: ProjectStore;
    readOnly?: boolean;
    plan?: boolean;
    oncreate?: (c: ProjectCreate) => void;
    onview?: (v: ProjectView) => void;
    open: (path: string | null | undefined, split?: boolean) => void;
    onflash: (text: string, tone?: 'info' | 'warn' | 'error') => void;
  }
  const { store, readOnly = false, open, onflash }: Props = $props();
  const paneNotes = usePaneNotes();

  let data = $state.raw<Roadmap | null>(null);
  let error = $state<string | null>(null);
  let zoom = $state<Zoom>('weeks');
  /** Optimistic edits by note path (cleared on a fresh read). */
  let overrides = $state.raw<Record<string, RoadItem>>({});
  let sel = $state(0);
  let scroller = $state<HTMLDivElement | null>(null);
  let root = $state<HTMLElement | null>(null);

  $effect(() => {
    void store.rev;
    const p = store.path;
    if (!p) return;
    const ctl = new AbortController();
    readRoadmap(store.vaultID, p, ctl.signal).then(
      (r) => {
        data = r;
        overrides = {};
        error = null;
      },
      (e) => {
        if (!ctl.signal.aborted) error = e instanceof ProjectOpError ? e.message : tp.roadmap.readFailed;
      },
    );
    return () => ctl.abort();
  });

  const rows = $derived(data ? itemsOf(data).map((it) => overrides[it.path] ?? it) : []);
  const sprintBands = $derived(data ? bandsOf(data) : []);
  const scale = $derived(data ? makeScale(data.from, data.to, data.today, zoom) : null);
  const axis = $derived(scale ? ticksOf(scale) : []);
  const today = $derived(data ? dayOf(data.today) : null);

  const ROW = 34;
  const HEAD = 30;
  const BAND_ROW = 30;
  const height = $derived(HEAD + BAND_ROW + rows.length * ROW + 12);

  // First read: months when the weeks view would be much wider than the pane.
  let zoomPicked = false;
  $effect(() => {
    const d = data;
    const el = scroller;
    if (!d || !el || untrack(() => zoomPicked)) return;
    zoomPicked = true;
    if (makeScale(d.from, d.to, d.today, 'weeks').width > el.clientWidth * 1.6) zoom = 'months';
  });

  // Scroll today into view on first paint and on zoom.
  let scrolledFor = '';
  $effect(() => {
    const s = scale;
    const el = scroller;
    if (!s || !el || today === null) return;
    const k = zoom + (data?.project ?? '');
    if (k === untrack(() => scrolledFor)) return;
    scrolledFor = k;
    // Today a third in, or the project's first date when both fit.
    const first = dayOf(data?.from);
    const t = s.x(today) - el.clientWidth / 3;
    el.scrollLeft = Math.max(0, first !== null && s.x(today) - s.x(first) < el.clientWidth - 80 ? Math.min(t, s.x(first) - 24) : t);
  });

  function toToday(): void {
    if (scale && scroller && today !== null) scroller.scrollTo({ left: Math.max(0, scale.x(today) - scroller.clientWidth / 3), behavior: 'smooth' });
  }

  // ---- writes --------------------------------------------------------------------------

  /** One date change = one note.meta.set = one `u`; `.` moves the row
   *  under the cursor by the same days on the same edge(s). */
  async function commit(orig: RoadItem, ch: Record<string, string>, days = 0, mode: DragMode = 'move'): Promise<void> {
    if (!Object.keys(ch).length) return;
    const id = paneNotes().find((n) => n.path === orig.path)?.id;
    if (!id) return onflash(tp.roadmap.noteNotFound, 'warn');
    overrides = { ...overrides, [orig.path]: withChange(orig, ch) };
    try {
      await setNoteMeta(store.vaultID, id, ch, (cs) => store.wrote(cs, days ? { tab: 'roadmap', run: () => shiftNow(days, mode) } : null));
      void store.changed();
    } catch (e) {
      const { [orig.path]: _drop, ...rest } = overrides;
      overrides = rest;
      onflash(e instanceof ProjectOpError ? e.message : tp.roadmap.dateFailed, 'warn');
    }
  }

  // ---- drag -----------------------------------------------------------------------------

  let drag = $state<{ it: RoadItem; mode: DragMode; x0: number; days: number; moved: boolean } | null>(null);
  const preview = $derived(drag && drag.days ? withChange(drag.it, dragChange(drag.it, drag.mode, drag.days)) : null);

  function shown(it: RoadItem): RoadItem {
    return preview && drag && drag.it.path === it.path ? preview : it;
  }

  function down(e: PointerEvent, it: RoadItem, i: number): void {
    if (e.button !== 0) return;
    sel = i;
    if (readOnly || it.start === null) {
      drag = { it, mode: 'move', x0: e.clientX, days: 0, moved: false };
      return;
    }
    let mode: DragMode = 'move';
    if (it.kind === 'epic') {
      const r = (e.currentTarget as Element).getBoundingClientRect();
      if (e.clientX - r.left < 8) mode = 'start';
      else if (r.right - e.clientX < 8) mode = 'end';
    }
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag = { it, mode, x0: e.clientX, days: 0, moved: false };
  }

  function move(e: PointerEvent): void {
    if (!drag || !scale) return;
    const dx = e.clientX - drag.x0;
    if (Math.abs(dx) > 3) drag.moved = true;
    if (readOnly || drag.it.start === null) return;
    drag.days = Math.round(dx / scale.pxPerDay);
  }

  function up(): void {
    const d = drag;
    drag = null;
    if (!d) return;
    if (!d.moved) return open(d.it.path);
    if (d.days) void commit(d.it, dragChange(d.it, d.mode, d.days), d.days, d.mode);
  }

  // ---- keys -----------------------------------------------------------------------------

  /** `.` reaches this tab only while it is on screen (the view re-mounts
   *  a tab on every switch). */
  let alive = true;
  $effect(() => () => (alive = false));
  /** `.`: the cursor row's dates move by `days` on `mode`'s edge(s) at once. */
  function shiftNow(days: number, mode: DragMode): boolean {
    const it = rows[sel];
    if (!alive) return false;
    if (!it || readOnly || it.start === null) return true;
    flushNudge();
    void commit(it, dragChange(it, it.kind === 'milestone' ? 'move' : mode, days), days, mode);
    return true;
  }

  let nudge: { it: RoadItem; days: number; mode: 'move' | 'end'; t: ReturnType<typeof setTimeout> } | null = null;
  function shiftSel(days: number, mode: 'move' | 'end' = 'move'): void {
    const it = rows[sel];
    if (!it || readOnly || it.start === null) return;
    if (it.kind === 'milestone') mode = 'move';
    if (nudge && (nudge.it.path !== it.path || nudge.mode !== mode)) flushNudge();
    if (!nudge) nudge = { it, days: 0, mode, t: setTimeout(flushNudge, 600) };
    nudge.days += days;
    clearTimeout(nudge.t);
    nudge.t = setTimeout(flushNudge, 600);
    overrides = { ...overrides, [it.path]: withChange(nudge.it, dragChange(nudge.it, nudge.mode, nudge.days)) };
  }
  function flushNudge(): void {
    const n = nudge;
    nudge = null;
    if (!n) return;
    clearTimeout(n.t);
    const ch = dragChange(n.it, n.mode, n.days);
    if (Object.keys(ch).length) void commit(n.it, ch, n.days, n.mode);
    else {
      const { [n.it.path]: _drop, ...rest } = overrides;
      overrides = rest;
    }
  }
  $effect(() => () => flushNudge());
  // `:roadmap months|weeks` (the project view's command line).
  $effect(() => {
    try {
      const z = sessionStorage.getItem('lumi.roadmap.zoom');
      if (z === 'weeks' || z === 'months') zoom = z;
      sessionStorage.removeItem('lumi.roadmap.zoom');
    } catch {
      /* storage unavailable */
    }
    const on = (e: Event) => {
      const z = (e as CustomEvent<string>).detail;
      if (z === 'weeks' || z === 'months') zoom = z;
    };
    window.addEventListener('lumi-roadmap-zoom', on);
    return () => window.removeEventListener('lumi-roadmap-zoom', on);
  });

  function onkey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const n = rows.length;
    switch (e.key) {
      // Projects v2 keymap: J/K (and j/k) rows, h/l move the dates by a
      // day (a week in the weeks zoom… of months), H/L move the end,
      // +/- zoom, t today.
      case 'j':
      case 'J':
      case 'ArrowDown':
        sel = Math.min(n - 1, sel + 1);
        break;
      case 'k':
      case 'K':
      case 'ArrowUp':
        sel = Math.max(0, sel - 1);
        break;
      case 'h':
        shiftSel(zoom === 'months' ? -7 : -1);
        break;
      case 'l':
        shiftSel(zoom === 'months' ? 7 : 1);
        break;
      case 'H':
        shiftSel(zoom === 'months' ? -7 : -1, 'end');
        break;
      case 'L':
        shiftSel(zoom === 'months' ? 7 : 1, 'end');
        break;
      case '+':
      case '=':
        zoom = 'weeks';
        break;
      case '-':
        zoom = 'months';
        break;
      case 'Enter':
        if (rows[sel]) open(rows[sel].path);
        break;
      case 'w':
        zoom = 'weeks';
        break;
      case 'm':
        zoom = 'months';
        break;
      case 't':
        toToday();
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
    root?.querySelector<HTMLElement>(`[data-row="${sel}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // ---- hover tooltip ----------------------------------------------------------------------

  let tip = $state<{ x: number; y: number; it: RoadItem } | null>(null);
  function hover(e: PointerEvent, it: RoadItem): void {
    if (drag) return;
    const r = root?.getBoundingClientRect();
    tip = { x: e.clientX - (r?.left ?? 0) + 14, y: e.clientY - (r?.top ?? 0) + 14, it };
  }

  function dateRange(it: RoadItem): string {
    if (it.start === null) return tp.roadmap.noDate;
    if (it.kind === 'milestone') return fmt(tp.roadmap.due, { date: shortDate(isoOf(it.start)) });
    return `${shortDate(isoOf(it.start))} → ${shortDate(isoOf(it.end ?? it.start))}`;
  }

  function stateTone(s: string): string {
    return s === 'atrasado' ? 'var(--color-error)' : s === 'concluído' ? 'var(--ok)' : 'var(--ink-2)';
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section class="rm" bind:this={root} tabindex="0" onkeydown={onkey} aria-label={tp.roadmap.label} data-testid="roadmap-view">
  <div class="rm-bar">
    <div class="ui-seg" role="tablist" aria-label={tp.roadmap.scale}>
      <button type="button" role="tab" aria-selected={zoom === 'weeks'} class:active={zoom === 'weeks'} onclick={() => (zoom = 'weeks')} title={tp.roadmap.weeksKey}>{tp.roadmap.weeks}</button>
      <button type="button" role="tab" aria-selected={zoom === 'months'} class:active={zoom === 'months'} onclick={() => (zoom = 'months')} title={tp.roadmap.monthsKey}>{tp.roadmap.months}</button>
    </div>
    <button type="button" class="ui-btn ghost sm" onclick={toToday} title={tp.roadmap.todayKey}>{tp.roadmap.today}</button>
    <ul class="rm-legend" aria-label={tp.roadmap.legend}>
      <li><span class="lg-band"></span>{tp.roadmap.sprint}</li>
      <li><span class="lg-dia"></span>{tp.roadmap.milestone}</li>
      <li><span class="lg-bar"></span>{tp.roadmap.epic}</li>
      <li><span class="lg-today"></span>{tp.roadmap.today}</li>
    </ul>
    <span class="rm-hint">{readOnly ? tp.roadmap.hintRead : tp.roadmap.hintEdit}</span>
  </div>

  {#if error}<p class="rm-err" role="alert">{error}</p>{/if}

  {#if data && scale}
    {#if !rows.length && !sprintBands.length}
      <p class="rm-empty">{tp.roadmap.empty}</p>
    {:else}
      <div class="rm-wide">
        <div class="rm-labels" style:height="{height}px">
          <div class="rm-lh" style:height="{HEAD}px"></div>
          <div class="rm-lrow band-label" style:height="{BAND_ROW}px">{tp.roadmap.sprints}</div>
          {#each rows as it, i (it.path)}
            <button
              type="button"
              class="rm-lrow"
              class:sel={sel === i}
              style:height="{ROW}px"
              data-row={i}
              data-item={it.kind}
              data-path={it.path}
              data-done={it.state === 'concluído'}
              data-label={it.title}
              data-cur={sel === i}
              onclick={() => { sel = i; open(it.path); }}
              title={it.title}
            >
              <span class="rm-kind" aria-hidden="true">{it.kind === 'milestone' ? '◆' : '▬'}</span>
              <span class="rm-lt">{it.title}</span>
            </button>
          {/each}
        </div>
        <div class="rm-scroll" role="presentation" bind:this={scroller} onpointermove={move} onpointerup={up} onpointercancel={() => (drag = null)}>
          <svg width={scale.width} height={height} role="img" aria-label={tp.roadmap.timeline} class:dragging={!!drag}>
            <!-- grid -->
            {#each axis as t (t.day)}
              <line x1={t.x} x2={t.x} y1={HEAD - 6} y2={height} class="grid" class:major={t.major} />
              <text x={t.x + 4} y={HEAD - 12} class="tick">{t.label}</text>
            {/each}
            <!-- sprint bands (full height) -->
            {#each sprintBands as b (b.path)}
              {@const x = scale.x(b.start)}
              {@const w = (b.end - b.start + 1) * scale.pxPerDay}
              <rect {x} y={HEAD} width={w} height={height - HEAD} class="band" class:current={b.current} class:closed={b.closed} rx="4" />
              <g class="band-chip" role="button" tabindex="-1" onclick={() => open(b.path)} onkeydown={() => {}}>
                <rect x={x + 2} y={HEAD + 4} width={Math.max(0, w - 4)} height={BAND_ROW - 8} rx="4" class="band-pill" class:current={b.current} />
                <text x={x + 8} y={HEAD + BAND_ROW / 2 + 4} class="band-text">{b.name}{b.goal && w > 160 ? ' · ' + b.goal : ''}</text>
              </g>
            {/each}
            <!-- items -->
            {#each rows as it0, i (it0.path)}
              {@const it = shown(it0)}
              {@const cy = HEAD + BAND_ROW + i * ROW + ROW / 2}
              {#if sel === i}<rect x="0" y={cy - ROW / 2} width={scale.width} height={ROW} class="selrow" />{/if}
              {#if it.start !== null}
                {#if it.kind === 'milestone'}
                  {@const cx = scale.x(it.start) + scale.pxPerDay / 2}
                  <g
                    class="dia"
                    class:late={it.state === 'atrasado'}
                    class:done={it.state === 'concluído'}
                    class:ro={readOnly}
                    role="button"
                    tabindex="-1"
                    aria-label={fmt(tp.roadmap.ariaMilestone, { title: it.title, range: dateRange(it), state: stateLabel(it.state) })}
                    onpointerdown={(e) => down(e, it0, i)}
                    onpointerenter={(e) => hover(e, it)}
                    onpointermove={(e) => hover(e, it)}
                    onpointerleave={() => (tip = null)}
                    data-testid="roadmap-milestone"
                  >
                    <rect x={cx - 14} y={cy - 14} width="28" height="28" fill="transparent" />
                    <rect x={cx - 7} y={cy - 7} width="14" height="14" rx="2" transform={`rotate(45 ${cx} ${cy})`} class="dia-mark" />
                    <text x={cx + 14} y={cy + 4} class="lbl">{it.title}</text>
                  </g>
                {:else}
                  {@const x = scale.x(it.start)}
                  {@const w = Math.max(scale.pxPerDay, ((it.end ?? it.start) - it.start + 1) * scale.pxPerDay)}
                  {@const col = colorCSS(it.color)}
                  <g
                    class="bar"
                    class:late={it.state === 'atrasado'}
                    class:ro={readOnly}
                    role="button"
                    tabindex="-1"
                    aria-label={fmt(tp.roadmap.ariaEpic, { title: it.title, range: dateRange(it), pct: it.percent })}
                    onpointerdown={(e) => down(e, it0, i)}
                    onpointerenter={(e) => hover(e, it)}
                    onpointermove={(e) => hover(e, it)}
                    onpointerleave={() => (tip = null)}
                    data-testid="roadmap-epic"
                    style:--c={col}
                  >
                    <rect {x} y={cy - 9} width={w} height="18" rx="4" class="bar-track" />
                    <rect {x} y={cy - 9} width={(w * Math.min(100, Math.max(0, it.percent))) / 100} height="18" rx="4" class="bar-fill" />
                    {#if !readOnly}
                      <rect {x} y={cy - 9} width="6" height="18" class="edge" />
                      <rect x={x + w - 6} y={cy - 9} width="6" height="18" class="edge" />
                    {/if}
                    <text x={x + w + 8} y={cy + 4} class="lbl">{it.title} <tspan class="pct">{it.percent}%</tspan></text>
                  </g>
                {/if}
              {:else}
                <text x={8} y={cy + 4} class="lbl undated">{it.title} — {tp.roadmap.noDate}</text>
              {/if}
            {/each}
            <!-- today -->
            {#if today !== null}
              {@const tx = scale.x(today) + scale.pxPerDay / 2}
              <line x1={tx} x2={tx} y1={HEAD - 4} y2={height} class="today" />
              <text x={tx + 4} y={height - 4} class="today-t">{tp.roadmap.todayLower}</text>
            {/if}
          </svg>
        </div>
      </div>

      <!-- Phone width: a dated list (the same items, no dragging). -->
      <div class="rm-list">
        {#if sprintBands.length}
          <h3>{tp.roadmap.sprints}</h3>
          <ul>
            {#each sprintBands as b (b.path)}
              <li>
                <button type="button" onclick={() => open(b.path)} class:current={b.current}>
                  <span class="rl-t">{b.name}{b.current ? ' ' + tp.roadmap.current : ''}</span>
                  <span class="rl-d">{shortDate(isoOf(b.start))} → {shortDate(isoOf(b.end))}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if rows.some((r) => r.kind === 'milestone')}
          <h3>{tp.roadmap.milestones}</h3>
          <ul>
            {#each rows.filter((r) => r.kind === 'milestone') as it (it.path)}
              <li>
                <button type="button" onclick={() => open(it.path)}>
                  <span class="rl-t"><span class="rl-dia" style:color={stateTone(it.state)}>◆</span> {it.title}</span>
                  <span class="rl-d" style:color={stateTone(it.state)}>{dateRange(it)} · {stateLabel(it.state)}</span>
                  <span class="rl-prog"><span style:width="{it.percent}%"></span></span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if rows.some((r) => r.kind === 'epic')}
          <h3>{tp.roadmap.epics}</h3>
          <ul>
            {#each rows.filter((r) => r.kind === 'epic') as it (it.path)}
              <li>
                <button type="button" onclick={() => open(it.path)} style:--c={colorCSS(it.color)}>
                  <span class="rl-t"><span class="rl-sw"></span> {it.title}</span>
                  <span class="rl-d">{dateRange(it)} · {it.percent}%</span>
                  <span class="rl-prog epic"><span style:width="{it.percent}%"></span></span>
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
  {:else if !error}
    <p class="rm-empty">{tp.roadmap.loading}</p>
  {/if}

  {#if tip}
    {@const it = tip.it}
    <div class="rm-tip" style:left="{tip.x}px" style:top="{tip.y}px" role="tooltip">
      <strong>{it.title}</strong>
      <span>{it.kind === 'milestone' ? tp.roadmap.milestone : tp.roadmap.epic} · {dateRange(it)}</span>
      <span>{it.percent}% · {fmt(tp.roadmap.tipIssues, { done: (it.src as { done?: number }).done ?? 0, total: (it.src as { issues?: number }).issues ?? 0 })} · <b style:color={stateTone(it.state)}>{stateLabel(it.state)}</b></span>
    </div>
  {/if}
</section>

<style>
  .rm {
    /* Epic colours 1–6: the JSON Canvas presets, as CanvasView maps them. */
    --canvas-1: var(--color-error);
    --canvas-2: color-mix(in oklch, var(--color-error) 50%, var(--color-warning));
    --canvas-3: var(--color-warning);
    --canvas-4: color-mix(in oklch, var(--color-info) 50%, var(--color-warning));
    --canvas-5: var(--color-info);
    --canvas-6: var(--color-secondary);
    position: relative; display: flex; flex-direction: column; min-height: 0; flex: 1; outline: none; }
  .rm-bar { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); flex-wrap: wrap; }
  .rm-hint { flex: 1; text-align: right; font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .rm-legend { display: flex; gap: var(--sp-3); list-style: none; margin: 0 0 0 var(--sp-2); padding: 0; font-size: var(--text-xs); color: var(--ink-2); }
  .rm-legend li { display: flex; align-items: center; gap: 6px; }
  .lg-band { width: 14px; height: 10px; border-radius: 3px; background: var(--accent-soft); }
  .lg-dia { width: 8px; height: 8px; transform: rotate(45deg); background: var(--ink-2); border-radius: 1px; }
  .lg-bar { width: 16px; height: 6px; border-radius: 3px; background: var(--accent); }
  .lg-today { width: 2px; height: 12px; background: var(--color-error); }
  .rm-err { color: var(--color-warning); font-size: var(--text-sm); margin: 0 var(--sp-4); }
  .rm-empty { color: var(--ink-3); font-size: var(--text-sm); text-align: center; margin: var(--sp-6) auto; }

  .rm-wide { display: flex; min-height: 0; flex: 1; overflow: auto; border-top: 1px solid var(--hairline-soft); }
  .rm-labels { flex: none; width: 190px; position: sticky; left: 0; z-index: 2; background: var(--glass-bg-strong); border-right: 1px solid var(--hairline-soft); }
  .rm-lrow { display: flex; align-items: center; gap: 6px; width: 100%; padding: 0 var(--sp-3); border: 0; background: none; font: inherit; font-size: var(--text-sm); color: var(--ink-1); text-align: left; cursor: pointer; min-width: 0; }
  .rm-lrow.band-label { color: var(--ink-3); font-size: var(--text-xs); text-transform: uppercase; letter-spacing: 0.06em; cursor: default; }
  .rm-lrow.sel { background: var(--tint-active); }
  .rm-lrow:hover:not(.band-label) { background: var(--surface-2); }
  .rm-kind { color: var(--ink-3); font-size: 10px; }
  .rm-lt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rm-scroll { flex: 1; overflow-x: auto; overflow-y: hidden; min-width: 0; }
  svg { display: block; user-select: none; touch-action: pan-y; }
  svg.dragging { cursor: grabbing; }
  .grid { stroke: var(--hairline-soft); stroke-width: 1; }
  .grid.major { stroke: var(--hairline); }
  .tick { font-size: 11px; fill: var(--ink-3); font-variant-numeric: tabular-nums; }
  .band { fill: var(--surface-2); opacity: 0.55; }
  .band.closed { opacity: 0.3; }
  .band.current { fill: var(--accent-wash); opacity: 1; }
  .band-chip { cursor: pointer; }
  .band-pill { fill: var(--surface-3); stroke: var(--hairline-soft); }
  .band-pill.current { fill: var(--accent-soft); stroke: var(--accent-line); }
  .band-text { font-size: 11px; fill: var(--ink-2); pointer-events: none; }
  .selrow { fill: var(--tint-active); opacity: 0.6; }
  .lbl { font-size: 12px; fill: var(--ink-1); pointer-events: none; }
  .lbl.undated { fill: var(--ink-3); font-style: italic; }
  .pct { fill: var(--ink-3); font-variant-numeric: tabular-nums; }
  .dia { cursor: grab; }
  .dia.ro, .bar.ro { cursor: pointer; }
  .dia-mark { fill: var(--ink-2); stroke: var(--surface-0); stroke-width: 2; }
  .dia.late .dia-mark { fill: var(--color-error); }
  .dia.done .dia-mark { fill: var(--ok); }
  .bar { cursor: grab; }
  .bar-track { fill: color-mix(in oklch, var(--c) 22%, transparent); stroke: color-mix(in oklch, var(--c) 55%, transparent); stroke-width: 1; }
  .bar-fill { fill: var(--c); }
  .bar.late .bar-track { stroke: var(--color-error); stroke-dasharray: 3 2; }
  .edge { fill: transparent; cursor: ew-resize; }
  .today { stroke: var(--color-error); stroke-width: 2; }
  .today-t { font-size: 10px; fill: var(--color-error); }
  .rm-tip {
    position: absolute; z-index: 5; pointer-events: none;
    display: flex; flex-direction: column; gap: 2px;
    padding: var(--sp-2) var(--sp-3); max-width: 280px;
    background: var(--surface-1); border: 1px solid var(--hairline); border-radius: var(--radius-sm);
    box-shadow: var(--elev-2); font-size: var(--text-xs); color: var(--ink-2);
  }
  .rm-tip strong { color: var(--ink-1); font-size: var(--text-sm); }

  .rm-list { display: none; padding: 0 var(--sp-3) var(--sp-4); }
  .rm-list h3 { font-size: var(--text-xs); text-transform: uppercase; letter-spacing: 0.06em; color: var(--ink-3); margin: var(--sp-3) 0 var(--sp-1); }
  .rm-list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .rm-list button { width: 100%; display: grid; grid-template-columns: 1fr auto; gap: 2px var(--sp-2); align-items: center; padding: var(--sp-2); border: 1px solid var(--hairline-soft); border-radius: var(--radius-sm); background: var(--surface-1); font: inherit; color: var(--ink-1); text-align: left; cursor: pointer; }
  .rm-list button.current { border-color: var(--accent-line); background: var(--accent-wash); }
  .rl-t { font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rl-d { font-size: var(--text-xs); color: var(--ink-3); white-space: nowrap; }
  .rl-sw { display: inline-block; width: 10px; height: 10px; border-radius: 3px; background: var(--c); vertical-align: -1px; }
  .rl-prog { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: var(--surface-3); overflow: hidden; }
  .rl-prog span { display: block; height: 100%; background: var(--ink-3); border-radius: 2px; }
  .rl-prog.epic span { background: var(--c); }

  @media (max-width: 720px) {
    .rm-wide, .rm-legend, .rm-hint { display: none; }
    .rm-list { display: block; }
  }
</style>
