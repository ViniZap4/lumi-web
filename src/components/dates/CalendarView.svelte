<script lang="ts">
  // Calendar (CONTRACT §3): month and week over agenda items. Cards are
  // tinted by lane, tasks show a box, reminders a bell, notes with a
  // start–end span cover their days; a dot marks a day with a daily
  // note. Click a day's number → its daily note (created on demand);
  // drag an item onto another day (week: onto an hour) = reschedule.
  // Pure on its items: the book sheet feeds agenda.read, the Kanban
  // "Calendário" toggle feeds the board's own cards.
  //
  // Keys: h/l dia, j/k semana, [ ] mês (semana na vista semanal),
  // t hoje, m mês, w semana, Enter abre a nota do dia, o abre o item.
  import { tick } from 'svelte';
  import type { AgendaItem } from '../../lib/ops/dates-ops.ts';
  import { WEEK_HEADER, addDays, addMonths, monthGrid, monthTitle, weekStart, MONTHS_SHORT, diffDays } from '../../lib/dates/when.ts';
  import { inlineTitle } from '../../lib/dates/inline.ts';
  import DateIcon from '../DateIcon.svelte';

  interface Props {
    items: AgendaItem[];
    today: string;
    anchor: string;
    mode: 'month' | 'week';
    readOnly?: boolean;
    /** Days that have a daily note (dots). Defaults to the daily items. */
    dailyDays?: Set<string>;
    /** Show the daily-note affordance (the book calendar; not a board). */
    daily?: boolean;
    onanchor: (d: string) => void;
    onmode: (m: 'month' | 'week') => void;
    onday?: (date: string) => void;
    onmove?: (item: AgendaItem, date: string, time?: string) => void;
    onopen?: (item: AgendaItem, split: boolean) => void;
    /** Right click on an item: the item menu (… Transformar em nota). */
    onmenu?: (item: AgendaItem, x: number, y: number) => void;
  }
  const { items, today, anchor, mode, readOnly = false, dailyDays, daily = true, onanchor, onmode, onday, onmove, onopen, onmenu }: Props = $props();
  function ctx(e: MouseEvent, it: AgendaItem): void {
    if (!onmenu) return;
    e.preventDefault();
    e.stopPropagation();
    onmenu(it, e.clientX, e.clientY);
  }

  const days = $derived(mode === 'month' ? monthGrid(anchor) : Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i)));
  const first = $derived(days[0]);
  const last = $derived(days[days.length - 1]);
  const dots = $derived(dailyDays ?? new Set(items.filter((i) => i.kind === 'daily').map((i) => i.date!)));

  /** Items per day: dated items on their date, spans on every covered day. */
  const byDay = $derived.by(() => {
    const m = new Map<string, AgendaItem[]>();
    const push = (d: string, it: AgendaItem) => {
      if (d < first || d > last) return;
      let a = m.get(d);
      if (!a) m.set(d, (a = []));
      a.push(it);
    };
    for (const it of items) {
      if (it.kind === 'daily' || !it.date) continue;
      const s = it.start || it.date;
      const e = it.end || it.due || it.date;
      if (s && e && e > s && diffDays(s, e) <= 62) {
        for (let d = s; d <= e; d = addDays(d, 1)) push(d, it);
      } else push(it.date, it);
    }
    for (const a of m.values()) a.sort((x, y) => (x.time ?? '').localeCompare(y.time ?? '') || x.title.localeCompare(y.title));
    return m;
  });

  const title = $derived(
    mode === 'month'
      ? monthTitle(anchor)
      : `${+first.slice(8)} ${MONTHS_SHORT[+first.slice(5, 7) - 1]} – ${+last.slice(8)} ${MONTHS_SHORT[+last.slice(5, 7) - 1]} ${last.slice(0, 4)}`,
  );

  /** A stable hue per lane (cards tinted by lane). */
  function laneHue(lane = ''): number {
    let h = 0;
    for (let i = 0; i < lane.length; i++) h = (h * 31 + lane.charCodeAt(i)) % 360;
    return h;
  }
  const CANVAS_COLORS: Record<string, string> = { '1': 'var(--color-error)', '2': 'var(--color-warning)', '3': 'var(--color-warning)', '4': 'var(--color-success)', '5': 'var(--color-info)', '6': 'var(--color-primary)' };
  function tint(it: AgendaItem): string {
    if (it.kind === 'card') return `hsl(${laneHue(it.lane)} 55% 55%)`;
    if (it.kind === 'canvas' && it.color) return CANVAS_COLORS[it.color] ?? it.color;
    if (it.kind === 'note') return 'var(--color-secondary)';
    return 'var(--accent)';
  }
  const glyph = (it: AgendaItem) => (it.kind === 'task' ? (it.done ? '☑' : '☐') : it.kind === 'card' ? '▭' : it.kind === 'canvas' ? '◇' : it.kind === 'note' ? '▤' : '');

  let root = $state<HTMLDivElement | null>(null);
  let drag = $state<AgendaItem | null>(null);
  let over = $state<string | null>(null);

  function shift(n: number, unit: 'day' | 'week' | 'month'): void {
    onanchor(unit === 'month' ? addMonths(anchor, n).slice(0, 8) + String(Math.min(+anchor.slice(8), 28)).padStart(2, '0') : addDays(anchor, unit === 'week' ? 7 * n : n));
  }

  function onkey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT') return;
    let done = true;
    switch (e.key) {
      case 'h': case 'ArrowLeft': shift(-1, 'day'); break;
      case 'l': case 'ArrowRight': shift(1, 'day'); break;
      case 'j': case 'ArrowDown': shift(1, 'week'); break;
      case 'k': case 'ArrowUp': shift(-1, 'week'); break;
      case '[': shift(-1, mode === 'month' ? 'month' : 'week'); break;
      case ']': shift(1, mode === 'month' ? 'month' : 'week'); break;
      case 't': onanchor(today); break;
      case 'm': onmode('month'); break;
      case 'w': onmode('week'); break;
      case 'Enter': if (daily && onday) onday(anchor); break;
      case 'o': { const it = byDay.get(anchor)?.[0]; if (it) onopen?.(it, false); break; }
      default: done = false;
    }
    if (done) {
      e.preventDefault();
      void tick().then(() => root?.querySelector<HTMLElement>(`[data-day="${anchor}"]`)?.scrollIntoView({ block: 'nearest' }));
    }
  }

  function dragStart(e: DragEvent, it: AgendaItem): void {
    if (readOnly || !onmove || it.kind === 'daily') return e.preventDefault();
    drag = it;
    e.dataTransfer?.setData('text/plain', it.title);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }
  function dragOver(e: DragEvent, key: string): void {
    if (!drag) return;
    e.preventDefault();
    over = key;
  }
  function drop(e: DragEvent, date: string, time?: string): void {
    e.preventDefault();
    const it = drag;
    drag = null;
    over = null;
    if (!it || !onmove) return;
    if (date === it.date && (time == null || time === it.time)) return;
    onmove(it, date, time);
  }

  const HOURS = Array.from({ length: 24 }, (_, i) => i);
  const hh = (h: number) => String(h).padStart(2, '0') + ':00';
  const timedOf = (d: string) => (byDay.get(d) ?? []).filter((i) => i.time && !(i.end && i.end !== i.date));
  const alldayOf = (d: string) => (byDay.get(d) ?? []).filter((i) => !i.time || (i.end && i.end !== i.date));
  const top = (t: string) => (+t.slice(0, 2) + +t.slice(3, 5) / 60) * 40;

  let weekScroll = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (mode === 'week' && weekScroll) weekScroll.scrollTop = 7 * 40 - 10;
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="cal" bind:this={root} tabindex="0" onkeydown={onkey} role="region" aria-label="Calendário" data-testid="calendar-view" data-mode={mode}>
  <div class="cal-bar">
    <button type="button" class="ui-btn ghost sm icon" onclick={() => shift(-1, mode === 'month' ? 'month' : 'week')} aria-label="Anterior" title="Anterior ([)">‹</button>
    <button type="button" class="ui-btn sm" onclick={() => onanchor(today)} title="Hoje (t)">Hoje</button>
    <button type="button" class="ui-btn ghost sm icon" onclick={() => shift(1, mode === 'month' ? 'month' : 'week')} aria-label="Próximo" title="Próximo (])">›</button>
    <h3 class="cal-title">{title}</h3>
    <div class="ui-seg" role="group" aria-label="Vista">
      <button type="button" aria-pressed={mode === 'month'} onclick={() => onmode('month')} title="Mês (m)">Mês</button>
      <button type="button" aria-pressed={mode === 'week'} onclick={() => onmode('week')} title="Semana (w)">Semana</button>
    </div>
  </div>

  {#if mode === 'month'}
    <div class="cal-head">{#each WEEK_HEADER as w (w)}<span>{w}</span>{/each}</div>
    <div class="cal-grid" style="grid-template-rows: repeat({days.length / 7}, minmax(92px, 1fr))">
      {#each days as d (d)}
        {@const list = byDay.get(d) ?? []}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div
          class="cal-day"
          class:out={d.slice(5, 7) !== anchor.slice(5, 7)}
          class:today={d === today}
          class:sel={d === anchor}
          class:over={over === d}
          data-day={d}
          ondragover={(e) => dragOver(e, d)}
          ondragleave={() => over === d && (over = null)}
          ondrop={(e) => drop(e, d)}
          onclick={() => onanchor(d)}
        >
          <div class="cal-dnum">
            {#if daily && onday}
              <button type="button" class="dnum" onclick={(e) => { e.stopPropagation(); onday(d); }} title="Nota do dia {d}" aria-label="Nota do dia {d}">{+d.slice(8)}</button>
            {:else}
              <span class="dnum">{+d.slice(8)}</span>
            {/if}
            {#if dots.has(d)}<span class="dot" title="Tem nota do dia" aria-label="tem nota do dia"></span>{/if}
          </div>
          <ul class="cal-items">
            {#each list.slice(0, 4) as it (it.note + it.order + it.kind)}
              <li>
                <button
                  type="button"
                  class="cal-it kind-{it.kind}"
                  class:done={it.done}
                  class:overdue={it.overdue}
                  class:span={!!(it.end && it.end !== it.date) || !!(it.start && it.due && it.start !== it.due)}
                  style="--tint: {tint(it)}"
                  draggable={!readOnly && !!onmove}
                  ondragstart={(e) => dragStart(e, it)}
                  ondragend={() => { drag = null; over = null; }}
                  onclick={(e) => { e.stopPropagation(); onopen?.(it, e.metaKey || e.ctrlKey); }}
                  title="{it.title}{it.time ? ' · ' + it.time : ''}{it.lane ? ' · ' + it.lane : ''}"
                  oncontextmenu={(e) => ctx(e, it)} data-testid="calendar-item"
                >
                  <span class="g" aria-hidden="true">{glyph(it)}</span>
                  {#if it.time}<span class="t">{it.time}</span>{/if}
                  <span class="x">{@html inlineTitle(it.title)}</span>
                  {#if it.linked_note}<span class="ic lk" aria-label="tem nota" title="Nota: {it.linked_note} (menu → Abrir nota)">↗</span>{/if}
                  {#if it.recurrence}<span class="ic" aria-label="repete"><DateIcon kind="repeat" size={11} /></span>{/if}
                  {#if it.remind}<span class="bell ic" aria-label="lembrete"><DateIcon kind="bell" size={11} /></span>{/if}
                </button>
              </li>
            {/each}
            {#if list.length > 4}<li class="more">+{list.length - 4}</li>{/if}
          </ul>
        </div>
      {/each}
    </div>
  {:else}
    <div class="wk">
      <div class="wk-head">
        <span class="wk-gutter"></span>
        {#each days as d, i (d)}
          <div class="wk-col-head" class:today={d === today} class:sel={d === anchor}>
            <span class="wd">{WEEK_HEADER[i]}</span>
            {#if daily && onday}
              <button type="button" class="dnum" onclick={() => onday(d)} title="Nota do dia {d}">{+d.slice(8)}</button>
            {:else}<span class="dnum">{+d.slice(8)}</span>{/if}
            {#if dots.has(d)}<span class="dot"></span>{/if}
          </div>
        {/each}
      </div>
      <div class="wk-allday">
        <span class="wk-gutter">dia todo</span>
        {#each days as d (d)}
          <div class="wk-cell" class:over={over === d} ondragover={(e) => dragOver(e, d)} ondrop={(e) => drop(e, d)} role="list" data-day={d}>
            {#each alldayOf(d) as it (it.note + it.order + it.kind)}
              <button type="button" class="cal-it kind-{it.kind}" class:done={it.done} class:overdue={it.overdue} style="--tint: {tint(it)}" draggable={!readOnly && !!onmove} ondragstart={(e) => dragStart(e, it)} onclick={(e) => onopen?.(it, e.metaKey || e.ctrlKey)} title={it.title} oncontextmenu={(e) => ctx(e, it)} data-testid="calendar-item">
                <span class="g" aria-hidden="true">{glyph(it)}</span><span class="x">{@html inlineTitle(it.title)}</span>{#if it.linked_note}<span class="ic lk" aria-label="tem nota">↗</span>{/if}{#if it.remind}<span class="bell ic" aria-label="lembrete"><DateIcon kind="bell" size={11} /></span>{/if}
              </button>
            {/each}
          </div>
        {/each}
      </div>
      <div class="wk-scroll" bind:this={weekScroll}>
        <div class="wk-body">
          <div class="wk-gutter hours">{#each HOURS as h (h)}<span style="top: {h * 40}px">{hh(h)}</span>{/each}</div>
          {#each days as d (d)}
            <div class="wk-day" class:today={d === today}>
              {#each HOURS as h (h)}
                <div class="wk-slot" class:over={over === d + h} ondragover={(e) => dragOver(e, d + h)} ondrop={(e) => drop(e, d, hh(h))} role="presentation"></div>
              {/each}
              {#each timedOf(d) as it (it.note + it.order + it.kind)}
                <button type="button" class="wk-ev cal-it kind-{it.kind}" class:done={it.done} style="--tint: {tint(it)}; top: {top(it.time!)}px" draggable={!readOnly && !!onmove} ondragstart={(e) => dragStart(e, it)} onclick={(e) => onopen?.(it, e.metaKey || e.ctrlKey)} title="{it.time} · {it.title}" oncontextmenu={(e) => ctx(e, it)} data-testid="calendar-item">
                  <span class="t">{it.time}</span><span class="x">{@html inlineTitle(it.title)}</span>{#if it.linked_note}<span class="ic lk" aria-label="tem nota">↗</span>{/if}{#if it.remind}<span class="bell ic" aria-label="lembrete"><DateIcon kind="bell" size={11} /></span>{/if}
                </button>
              {/each}
              {#if d === today}
                {@const now = new Date()}
                <div class="now" style="top: {(now.getHours() + now.getMinutes() / 60) * 40}px" aria-hidden="true"></div>
              {/if}
            </div>
          {/each}
        </div>
      </div>
    </div>
  {/if}
</div>

<style>
  .cal { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4) var(--sp-4); outline: none; min-height: 0; flex: 1; }
  .cal-bar { display: flex; align-items: center; gap: 6px; }
  .cal-title { margin: 0 0 0 6px; flex: 1; font-size: var(--text-lg); font-weight: 600; text-transform: capitalize; letter-spacing: var(--tracking-tight); }
  .cal-head { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .cal-head span { padding: 0 6px; }
  .cal-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 1px; background: var(--hairline-soft); border: 1px solid var(--hairline-soft); border-radius: var(--radius); overflow: hidden; flex: 1; }
  .cal-day { background: var(--surface-0); padding: 4px; display: flex; flex-direction: column; gap: 2px; min-width: 0; cursor: default; transition: background var(--dur-1) var(--ease); }
  .cal-day.out { background: color-mix(in srgb, var(--surface-0) 55%, transparent); }
  .cal-day.out .dnum { color: var(--ink-4); }
  .cal-day.sel { box-shadow: inset 0 0 0 1.5px var(--accent-line); }
  .cal-day.over, .wk-cell.over, .wk-slot.over { background: var(--accent-wash); }
  .cal-dnum { display: flex; align-items: center; gap: 4px; }
  .dnum { all: unset; cursor: pointer; font-size: var(--text-sm); font-variant-numeric: tabular-nums; color: var(--ink-2); min-width: 22px; height: 22px; display: inline-grid; place-items: center; border-radius: 999px; }
  button.dnum:hover { background: var(--tint-hover); color: var(--color-text); }
  button.dnum:focus-visible { box-shadow: var(--focus-ring); }
  .today .dnum { background: var(--accent); color: var(--surface-0); font-weight: 700; }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: var(--accent); opacity: 0.8; }
  .cal-items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .cal-items .more { font-size: var(--text-2xs, 10px); color: var(--ink-3); padding-left: 4px; }
  .cal-it {
    all: unset; box-sizing: border-box; cursor: pointer; width: 100%;
    display: flex; align-items: center; gap: 4px; min-width: 0;
    font-size: var(--text-xs); line-height: 1.3; padding: 1px 5px; border-radius: 5px;
    color: var(--color-text);
    background: color-mix(in srgb, var(--tint) 14%, transparent);
    box-shadow: inset 2px 0 0 var(--tint);
    transition: background var(--dur-1) var(--ease), transform var(--dur-tap) var(--ease);
  }
  .cal-it:hover { background: color-mix(in srgb, var(--tint) 24%, transparent); }
  .cal-it:active { transform: scale(0.97); }
  .cal-it:focus-visible { box-shadow: var(--focus-ring); }
  .cal-it.done { opacity: 0.55; }
  .cal-it.done .x { text-decoration: line-through; }
  .cal-it.overdue { box-shadow: inset 2px 0 0 var(--color-error); }
  .cal-it.span { border-radius: 2px; }
  .cal-it .g { color: var(--tint); flex: none; font-size: 0.95em; }
  .cal-it .t { color: var(--ink-3); font-variant-numeric: tabular-nums; flex: none; }
  .cal-it .x { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
  .cal-it .ic { flex: none; display: inline-flex; color: var(--ink-3); }
  .wk { display: flex; flex-direction: column; flex: 1; min-height: 0; border: 1px solid var(--hairline-soft); border-radius: var(--radius); overflow: hidden; }
  .wk-head, .wk-allday, .wk-body { display: grid; grid-template-columns: 52px repeat(7, minmax(0, 1fr)); }
  .wk-head { border-bottom: 1px solid var(--hairline-soft); }
  .wk-col-head { display: flex; align-items: center; gap: 4px; padding: 6px; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; }
  .wk-col-head.sel { box-shadow: inset 0 -2px 0 var(--accent); }
  .wk-gutter { font-size: var(--text-2xs, 10px); color: var(--ink-3); padding: 4px; }
  .wk-allday { border-bottom: 1px solid var(--hairline-soft); min-height: 30px; }
  .wk-cell { display: flex; flex-direction: column; gap: 2px; padding: 3px; border-left: 1px solid var(--hairline-soft); min-width: 0; }
  .wk-scroll { overflow-y: auto; flex: 1; min-height: 240px; }
  .wk-body { position: relative; height: 960px; }
  .wk-gutter.hours { position: relative; }
  .wk-gutter.hours span { position: absolute; right: 6px; transform: translateY(-50%); }
  .wk-day { position: relative; border-left: 1px solid var(--hairline-soft); }
  .wk-day.today { background: color-mix(in srgb, var(--accent) 4%, transparent); }
  .wk-slot { height: 40px; border-top: 1px solid var(--hairline-soft); box-sizing: border-box; }
  .wk-ev { position: absolute; left: 3px; right: 3px; height: 36px; align-items: flex-start; flex-direction: column; gap: 0; padding: 3px 18px 3px 5px; overflow: hidden; }
  .wk-ev .x { flex: none; width: 100%; }
  .wk-ev .bell { position: absolute; top: 4px; right: 4px; }
  .now { position: absolute; left: 0; right: 0; height: 0; border-top: 2px solid var(--color-error); pointer-events: none; }
  @media (max-width: 720px) {
    .cal-it .x { display: none; }
    .cal-it .g { display: inline; }
  }
</style>
