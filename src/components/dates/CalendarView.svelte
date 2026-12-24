<script lang="ts">
  // Calendar (redesign 2026-12-03, owner: "resolva o calendário, ele está
  // feio e não muito bom"): month, week and day over agenda items.
  //
  //   Month  a calm grid: today ring, dimmed other months, subtle weekend
  //          tint; each day lists single-line rows (time · status icon ·
  //          title, a 3 px tint bar); multi-day spans run as continuous
  //          bars across the week row, stacked, clipped at its edges;
  //          "+N" opens the day's list.
  //   Week   hour grid (07–22, widened to the items; `z` = 24 h), an
  //          all-day lane (date-only items and spans), timed blocks by
  //          time (30 min default), overlaps side by side, now-line.
  //   Day    the day's agenda list and its hour grid, the daily note on top.
  //
  // Pure on its items (the book calendar feeds agenda.read, the Kanban
  // "Calendário" toggle the board's own cards). Every write is a callback.
  //
  // Keys: h/l dia · j/k semana (mês) / hora (semana, dia) · H/L mês /
  // semana · t hoje · m/w/d vista · Tab item · ⏎ abre (dia → vista do dia)
  // · o ao lado · a novo · x conclui · > < ±1 dia · + - ±15 min · counts
  // · u desfaz (the host's journal) · . repete x / > < / + - no item.
  import { tick } from 'svelte';
  import type { AgendaItem } from '../../lib/ops/dates-ops.ts';
  import { weekHeader, addDays, addMonths, monthGrid, monthTitle, weekStart, shortDate, weekday } from '../../lib/dates/when.ts';
  import t from '../../lib/i18n/catalog/dates.ts';
  import tc from '../../lib/i18n/catalog/common.ts';
  import { fmt, plural } from '../../lib/i18n/core.svelte.ts';
  const WEEK_HEADER = $derived(weekHeader());
  import { inlineTitle } from '../../lib/dates/inline.ts';
  import { STATUS_ICON_PATH } from '../../lib/task-status-icons.ts';
  import { NOTE_ICON_PATH } from '../../lib/note-icons.ts';
  import { motionAllowed } from '../../lib/motion.ts';
  import {
    weekSpans, dayItems, allOfDay, timedBlocks, hourRange, weeksOf, weekNumber, listDays, itemKey, itemSpan, isTimed,
    minutesOf, hhmm, snap, SNAP_MINUTES,
  } from '../../lib/dates/calendar-layout.ts';
  import DateIcon from '../DateIcon.svelte';
  import { ChangeFlash } from '../../lib/change-flash.ts';
  import type { CalMode } from '../../lib/dates/calendar-layout.ts';
  import { heldOnce } from '../../lib/held-key.ts';

  interface Props {
    items: AgendaItem[];
    today: string;
    anchor: string;
    mode: CalMode;
    readOnly?: boolean;
    /** Days that have a daily note (dots). Defaults to the daily items. */
    dailyDays?: Set<string>;
    /** Show the daily-note affordance (the book calendar; not a board). */
    daily?: boolean;
    /** Week numbers in the month grid. */
    weekNumbers?: boolean;
    /** Day view: the daily note's body (markdown) for its preview. */
    dailyBody?: string | null;
    onanchor: (d: string) => void;
    onmode: (m: CalMode) => void;
    onday?: (date: string, split?: boolean) => void;
    onmove?: (item: AgendaItem, date: string, time?: string) => void;
    onopen?: (item: AgendaItem, split: boolean) => void;
    /** Right click / ⋯ on an item: the item menu. */
    onmenu?: (item: AgendaItem, x: number, y: number) => void;
    /** Quick add (title + optional time) at a day; null = done, else the error. */
    onadd?: (date: string, title: string, time?: string) => Promise<string | null>;
    ontoggle?: (item: AgendaItem) => void;
    /** `/` in the calendar: the host's filter. */
    onfilter?: () => void;
    /** Drag a timed note's bottom edge: its new end (HH:MM, same day). */
    onresize?: (item: AgendaItem, end: string) => void;
    /** A tint for an item (another book's hue), else the kind's. */
    bookTint?: (it: AgendaItem) => string | null;
    /** `u`: undo the host's last write from this calendar. */
    onundo?: () => void;
  }
  const {
    items, today, anchor, mode, readOnly = false, dailyDays, daily = true, weekNumbers = false, dailyBody = null,
    onanchor, onmode, onday, onmove, onopen, onmenu, onadd, ontoggle, onfilter, bookTint, onresize, onundo,
  }: Props = $props();

  // ---- what is on screen -------------------------------------------------------
  const days = $derived(
    mode === 'month' ? monthGrid(anchor) : mode === 'week' ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i)) : [anchor],
  );
  const weeks = $derived(weeksOf(mode === 'month' ? days : []));
  const first = $derived(days[0]);
  const last = $derived(days[days.length - 1]);
  const dots = $derived(dailyDays ?? new Set(items.filter((i) => i.kind === 'daily').map((i) => i.date!)));
  const visible = $derived(items.filter((it) => it.kind !== 'daily'));
  // Items that changed on a re-read (a collaborator, another pane) pulse once.
  const changes = new ChangeFlash();
  let flashing = $state<Set<string>>(new Set());
  $effect(() => {
    const v = visible;
    const ch = changes.next(v, itemKey, (it) => `${it.date}|${it.time ?? ''}|${it.title}|${it.done}`);
    if (!ch.size || !motionAllowed()) return;
    flashing = ch;
    const t = setTimeout(() => (flashing = new Set()), 1100);
    return () => clearTimeout(t);
  });

  let width = $state(1000);
  const narrow = $derived(width < 560);
  /** 390 px: month and week are an agenda-style list per day. */
  const monthList = $derived(narrow && mode !== 'day');

  const title = $derived.by(() => {
    if (mode === 'month') return monthTitle(anchor);
    if (mode === 'day') return fmt(t.weekdayDay, { weekday: t.weekdaysMid[weekday(anchor)], date: fmt(tc.date.dayMonthLong, { d: +anchor.slice(8), month: tc.date.monthsLong[+anchor.slice(5, 7) - 1] }) });
    return fmt(t.calendar.weekRange, { from: shortDate(first), to: shortDate(last), y: last.slice(0, 4) });
  });

  // ---- look ---------------------------------------------------------------------
  function laneHue(lane = ''): number {
    let h = 0;
    for (let i = 0; i < lane.length; i++) h = (h * 31 + lane.charCodeAt(i)) % 360;
    return h;
  }
  const CANVAS_COLORS: Record<string, string> = { '1': 'var(--color-error)', '2': 'var(--color-warning)', '3': 'var(--color-warning)', '4': 'var(--color-success)', '5': 'var(--color-info)', '6': 'var(--color-primary)' };
  function tint(it: AgendaItem): string {
    if (it.overdue && !it.done) return 'var(--color-error)';
    const bt = bookTint?.(it);
    if (bt) return bt;
    if (it.kind === 'card') return `oklch(0.68 0.12 ${laneHue(it.lane)})`;
    if (it.kind === 'canvas' && it.color) return CANVAS_COLORS[it.color] ?? it.color;
    if (it.kind === 'note') return 'var(--color-secondary)';
    return 'var(--accent)';
  }
  /** The item's line icon (status for tasks and cards, kind otherwise). */
  const CARD = 'M2.75 4.25a1.5 1.5 0 0 1 1.5-1.5h7.5a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5h-7.5a1.5 1.5 0 0 1-1.5-1.5z M5.25 6h5.5 M5.25 8.5h3.5';
  function iconPath(it: AgendaItem): string {
    const t = it.status?.type;
    if (it.kind === 'task' || (it.kind === 'card' && (t || it.done))) {
      if (t === 'CANCELLED') return STATUS_ICON_PATH.cancel;
      if (it.done || t === 'DONE') return STATUS_ICON_PATH.check;
      if (t === 'IN_PROGRESS') return STATUS_ICON_PATH.half;
      return it.kind === 'card' ? CARD : STATUS_ICON_PATH.circle;
    }
    if (it.kind === 'card') return CARD;
    if (it.kind === 'canvas') return NOTE_ICON_PATH.canvas;
    return NOTE_ICON_PATH.markdown;
  }
  const kindLabel = (it: AgendaItem) => (it.kind === 'task' ? t.kind.task : it.kind === 'card' ? t.kind.card : it.kind === 'canvas' ? t.kind.canvas : t.kind.note);

  // ---- cursor, selection, counts ---------------------------------------------------
  let root = $state<HTMLDivElement | null>(null);
  /** The focused item (Tab cycles the cursor day's items). */
  let sel = $state<string | null>(null);
  /** Week / day: the cursor hour. */
  let hour = $state(9);
  let count = '';
  /** `.`: the last change verb (x, >, <, +, -) and its count. */
  let lastChange: { key: string; n: number } | null = null;
  const selItem = $derived(sel ? (visible.find((it) => itemKey(it) === sel) ?? null) : null);

  function shift(n: number, unit: 'day' | 'week' | 'month'): void {
    sel = null;
    onanchor(unit === 'month' ? addMonths(anchor, n).slice(0, 8) + String(Math.min(+anchor.slice(8), 28)).padStart(2, '0') : addDays(anchor, unit === 'week' ? 7 * n : n));
  }

  function cycleItem(dir: 1 | -1): void {
    const list = allOfDay(visible, anchor);
    if (!list.length) return;
    const i = sel ? list.findIndex((it) => itemKey(it) === sel) : -1;
    const next = list[(i + dir + list.length) % list.length];
    sel = itemKey(next);
    if (next.time && mode !== 'month') hour = Math.floor((minutesOf(next.time) ?? hour * 60) / 60);
    void tick().then(() => root?.querySelector<HTMLElement>(`[data-key="${CSS.escape(sel!)}"]`)?.scrollIntoView?.({ block: 'nearest' }));
  }

  // Zoom direction of the last mode switch (month → week → day = in).
  const ORDER: CalMode[] = ['month', 'week', 'day'];
  let zoomDir = $state(0);
  function setMode(m: CalMode): void {
    if (m === mode) return;
    zoomDir = ORDER.indexOf(m) > ORDER.indexOf(mode) ? 1 : -1;
    onmode(m);
  }

  /** A change verb on the focused item: x conclui, > < ±n dias, + - ±n×15
   *  min. False when it did not apply (no item, read-only, a span). */
  function change(key: string, n: number): boolean {
    if (!selItem || readOnly) return false;
    if (key === 'x') {
      if (!ontoggle) return false;
      ontoggle(selItem);
      return true;
    }
    if (!onmove) return false;
    if (key === '>' || key === '<') {
      // Multi-day spans keep their length: they move in their note.
      if (itemSpan(selItem)) return false;
      const d = addDays(selItem.date ?? anchor, key === '>' ? n : -n);
      onmove(selItem, d, selItem.time);
      onanchor(d);
      return true;
    }
    const m0 = minutesOf(selItem.time) ?? hour * 60;
    const m = Math.max(0, Math.min(24 * 60 - SNAP_MINUTES, m0 + (key === '-' ? -SNAP_MINUTES : SNAP_MINUTES) * n));
    onmove(selItem, selItem.date ?? anchor, hhmm(m));
    return true;
  }

  /** The button pressed goes away with the press: the keys stay with the calendar. */
  function foldAllDay(open: boolean): void {
    allDayOpen = open;
    root?.focus({ preventScroll: true });
  }
  function onkey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select') || heldOnce(e, 'HL[]')) return;
    // "+n" and "−" are pressed, not the item under the cursor opened.
    if ((e.key === 'Enter' || e.key === ' ') && t.closest('.more, .less')) {
      count = '';
      return;
    }
    if (/^[0-9]$/.test(e.key) && (count || e.key !== '0')) {
      count += e.key;
      e.preventDefault();
      return;
    }
    const count0 = count;
    const n = Math.max(1, Math.min(999, Number(count || '1')));
    count = '';
    let done = true;
    switch (e.key) {
      case 'h': case 'ArrowLeft': shift(-n, 'day'); break;
      case 'l': case 'ArrowRight': shift(n, 'day'); break;
      case 'j': case 'ArrowDown':
        if (mode === 'month') shift(n, 'week');
        else hour = Math.min(23, hour + n);
        break;
      case 'k': case 'ArrowUp':
        if (mode === 'month') shift(-n, 'week');
        else hour = Math.max(0, hour - n);
        break;
      case 'H': case '[': shift(-n, mode === 'month' ? 'month' : mode === 'week' ? 'week' : 'day'); break;
      case 'L': case ']': shift(n, mode === 'month' ? 'month' : mode === 'week' ? 'week' : 'day'); break;
      case 't': sel = null; onanchor(today); break;
      case 'm': setMode('month'); break;
      case 'w': setMode('week'); break;
      case 'd': setMode('day'); break;
      case 'z': fullDay = !fullDay; break;
      case 'Tab': cycleItem(e.shiftKey ? -1 : 1); break;
      case 'Enter':
        if (selItem) onopen?.(selItem, false);
        else if (mode !== 'day') setMode('day');
        else if (daily && onday) onday(anchor);
        break;
      case 'o':
        if (selItem) onopen?.(selItem, true);
        else if (daily && onday) onday(anchor, true);
        break;
      case 'a': startAdd(anchor, mode === 'month' ? undefined : hhmm(hour * 60)); break;
      case 'x': case '>': case '<': case '+': case '=': case '-':
        if (change(e.key, n)) lastChange = { key: e.key, n };
        break;
      case '.':
        // Repeat the last change on the item under the cursor; a count
        // replaces the old one (vim).
        if (lastChange) change(lastChange.key, count0 ? n : lastChange.n);
        break;
      case 'u': if (onundo && !readOnly) onundo(); else done = false; break;
      case '/': if (onfilter) onfilter(); else done = false; break;
      case 'Escape':
        if (dayPop) dayPop = null;
        else if (adding) adding = null;
        else if (sel) sel = null;
        else done = false;
        break;
      default: done = false;
    }
    if (done) {
      e.preventDefault();
      void tick().then(() => {
        root?.querySelector<HTMLElement>(`[data-day="${anchor}"]`)?.scrollIntoView?.({ block: 'nearest' });
        if (mode !== 'month') hourEl(hour)?.scrollIntoView?.({ block: 'nearest' });
      });
    }
  }
  const hourEl = (h: number) => root?.querySelector<HTMLElement>(`[data-hour="${h}"]`);
  // A new anchor outside the selected item's day drops the selection.
  $effect(() => {
    const a = anchor;
    if (selItem && !allOfDay(visible, a).some((it) => itemKey(it) === sel)) sel = null;
  });

  // ---- quick add -------------------------------------------------------------------
  let adding = $state<{ date: string; time: string; title: string; busy: boolean; error: string | null } | null>(null);
  let addInput = $state<HTMLInputElement | null>(null);
  function startAdd(date: string, time?: string): void {
    if (readOnly || !onadd) return;
    adding = { date, time: time ?? '', title: '', busy: false, error: null };
    void tick().then(() => addInput?.focus());
  }
  async function commitAdd(): Promise<void> {
    const a = adding;
    if (!a || a.busy || !onadd) return;
    if (!a.title.trim()) return void (adding = null);
    if (a.time && minutesOf(a.time) == null) return void (a.error = t.err.badTime);
    a.busy = true;
    const err = await onadd(a.date, a.title, a.time || undefined);
    if (err) {
      if (adding) {
        adding.busy = false;
        adding.error = err;
      }
      return;
    }
    adding = null;
    root?.focus({ preventScroll: true });
  }
  function onAddKey(e: KeyboardEvent): void {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      adding = null;
      root?.focus({ preventScroll: true });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void commitAdd();
    }
  }

  // ---- day popover ("+N") ------------------------------------------------------------
  let dayPop = $state<string | null>(null);

  // ---- drag to reschedule ----------------------------------------------------------
  let drag = $state<AgendaItem | null>(null);
  let over = $state<string | null>(null);
  /** Week / day: the snapped minute under the pointer while dragging. */
  let overMin = $state<number | null>(null);
  function dragStart(e: DragEvent, it: AgendaItem): void {
    if (readOnly || !onmove || it.kind === 'daily') return e.preventDefault();
    drag = it;
    sel = itemKey(it);
    e.dataTransfer?.setData('text/plain', it.title);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }
  function dragOver(e: DragEvent, key: string): void {
    if (!drag) return;
    e.preventDefault();
    over = key;
  }
  function dragEnd(): void {
    drag = null;
    over = null;
    overMin = null;
  }
  function drop(e: DragEvent, date: string, time?: string): void {
    e.preventDefault();
    const it = drag;
    dragEnd();
    if (!it || !onmove) return;
    if (date === it.date && (time == null || time === it.time)) return;
    onmove(it, date, time);
  }

  // ---- hour grid --------------------------------------------------------------------
  const PX_H = 48;
  let fullDay = $state(false);
  const range = $derived(hourRange(visible.filter((it) => it.date && it.date >= first && it.date <= last), fullDay));
  const hours = $derived(Array.from({ length: range[1] - range[0] }, (_, i) => range[0] + i));
  const yOf = (min: number) => ((min - range[0] * 60) / 60) * PX_H;
  function colMinute(e: DragEvent | MouseEvent, el: HTMLElement): number {
    const r = el.getBoundingClientRect();
    return snap(range[0] * 60 + ((e.clientY - r.top) / PX_H) * 60);
  }
  function colDragOver(e: DragEvent, d: string): void {
    if (!drag) return;
    e.preventDefault();
    over = 'col' + d;
    overMin = colMinute(e, e.currentTarget as HTMLElement);
  }
  function colDrop(e: DragEvent, d: string): void {
    const m = colMinute(e, e.currentTarget as HTMLElement);
    drop(e, d, hhmm(m));
  }
  function colClick(e: MouseEvent, d: string): void {
    if ((e.target as HTMLElement).closest('button')) return;
    const m = Math.floor(colMinute(e, e.currentTarget as HTMLElement) / 30) * 30;
    onanchor(d);
    hour = Math.floor(m / 60);
    startAdd(d, hhmm(m));
  }
  // ---- resize a block's end (timed notes with a known end) ---------------------
  let resizing = $state<{ key: string; start: number; end: number; item: AgendaItem; col: HTMLElement } | null>(null);
  const resizable = (it: AgendaItem) => !readOnly && !!onresize && it.kind === 'note';
  function resizeDown(e: PointerEvent, b: { item: AgendaItem; start: number; end: number }): void {
    if (!resizable(b.item)) return;
    e.preventDefault();
    e.stopPropagation();
    const col = (e.currentTarget as HTMLElement).closest<HTMLElement>('.hg-col');
    if (!col) return;
    resizing = { key: itemKey(b.item), start: b.start, end: b.end, item: b.item, col };
    const move = (ev: PointerEvent) => {
      const r = resizing;
      if (!r) return;
      const rect = r.col.getBoundingClientRect();
      const m = snap(range[0] * 60 + ((ev.clientY - rect.top) / PX_H) * 60);
      resizing = { ...r, end: Math.max(r.start + SNAP_MINUTES, Math.min(24 * 60 - 1, m)) };
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const r = resizing;
      resizing = null;
      if (r && r.end !== b.end) onresize?.(r.item, hhmm(r.end));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  let nowMin = $state(0);
  $effect(() => {
    const tickNow = () => {
      const n = new Date();
      nowMin = n.getHours() * 60 + n.getMinutes();
    };
    tickNow();
    const t = setInterval(tickNow, 60_000);
    return () => clearInterval(t);
  });
  let gridScroll = $state<HTMLDivElement | null>(null);
  $effect(() => {
    if (mode === 'month' || !gridScroll) return;
    void range;
    const target = days.includes(today) ? Math.max(range[0] * 60, nowMin - 90) : (range[0] + 1) * 60;
    gridScroll.scrollTop = Math.max(0, yOf(target) - 8);
  });

  const spansOf = (week: readonly string[]) => weekSpans(visible, week);
  /** A row is a target: 24 px. */
  const ROW_H = 24;
  /** Rows of the "dia todo" strip before "+n". */
  const ALLDAY_ROWS = 5;
  let allDayOpen = $state(false);
  /** Bars over day `ci` that the closed strip has no row for. */
  const hiddenBars = (bars: readonly { from: number; to: number; row: number }[], rows: number, ci: number): number => bars.filter((b) => b.row >= rows && b.from <= ci && b.to >= ci).length;
  // Tab reached an item the closed strip doesn't show: open it.
  $effect(() => {
    if (!sel || mode === 'month') return;
    const key = sel;
    void tick().then(() => {
      if (!root || root.querySelector(`[data-key="${CSS.escape(key)}"]`)) return;
      allDayOpen = true;
      void tick().then(() => root?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView?.({ block: 'nearest' }));
    });
  });
  /** One-line rows a month cell fits (measured; ≥ 3). */
  let gridH = $state(0);
  const monthLines = $derived(Math.max(3, Math.floor(((gridH || 640) / Math.max(1, weeks.length) - 34) / ROW_H)));
  function ctx(e: MouseEvent, it: AgendaItem): void {
    if (!onmenu) return;
    e.preventDefault();
    e.stopPropagation();
    onmenu(it, e.clientX, e.clientY);
  }
  function itemTitle(it: AgendaItem): string {
    const sp = itemSpan(it);
    const bk = (it as AgendaItem & { book?: string }).book;
    return `${bk ? bk + ' · ' : ''}${it.title}${it.time ? ' · ' + it.time : ''}${sp ? ` · ${sp.s.slice(8)}/${sp.s.slice(5, 7)}–${sp.e.slice(8)}/${sp.e.slice(5, 7)}` : ''}${it.lane ? ' · ' + it.lane : ''} (${kindLabel(it)})`;
  }
  const stagger = (i: number) => (motionAllowed() ? Math.min(i, 12) * 18 : 0);
</script>

{#snippet icon(it: AgendaItem)}
  <svg class="ic-st" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d={iconPath(it)} fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" /></svg>
{/snippet}

{#snippet row(it: AgendaItem, i: number, compact = false)}
  <button
    type="button"
    class="ev kind-{it.kind}"
    class:done={it.done}
    class:overdue={it.overdue && !it.done}
    class:sel={sel === itemKey(it)}
    class:lifted={drag === it}
    class:flash={flashing.has(itemKey(it))}
    style="--tint: {tint(it)}; --d: {stagger(i)}ms"
    data-key={itemKey(it)}
    draggable={!readOnly && !!onmove}
    ondragstart={(e) => dragStart(e, it)}
    ondragend={dragEnd}
    onclick={(e) => { e.stopPropagation(); sel = itemKey(it); onopen?.(it, e.metaKey || e.ctrlKey); }}
    oncontextmenu={(e) => ctx(e, it)}
    title={itemTitle(it)}
    data-testid="calendar-item"
  >
    {#if it.time && !compact}<span class="t">{it.time}</span>{/if}
    <span class="st">{@render icon(it)}</span>
    <span class="x">{@html inlineTitle(it.title)}</span>
    {#if it.recurrence}<span class="ic" aria-label={t.calendar.repeats}><DateIcon kind="repeat" size={11} /></span>{/if}
    {#if it.remind}<span class="ic" aria-label={t.calendar.reminder}><DateIcon kind="bell" size={11} /></span>{/if}
    {#if it.linked_note}<span class="ic lk" aria-label={t.calendar.hasNote} title={fmt(t.calendar.noteNamed, { note: it.linked_note })}>↗</span>{/if}
  </button>
{/snippet}

{#snippet spanBars(week: readonly string[], top: number, max = Infinity)}
  {@const sp = spansOf(week)}
  {#each sp.bars.filter((b) => b.row < max) as b, i (itemKey(b.item))}
    <button
      type="button"
      class="bar kind-{b.item.kind}"
      class:done={b.item.done}
      class:clip-s={b.clipStart}
      class:clip-e={b.clipEnd}
      class:sel={sel === itemKey(b.item)}
      style="--tint: {tint(b.item)}; left: calc({b.from} / {week.length} * 100% + 3px); width: calc({b.to - b.from + 1} / {week.length} * 100% - 6px); top: {top + b.row * ROW_H}px; --d: {stagger(i)}ms"
      data-key={itemKey(b.item)}
      onclick={(e) => { e.stopPropagation(); sel = itemKey(b.item); onopen?.(b.item, e.metaKey || e.ctrlKey); }}
      oncontextmenu={(e) => ctx(e, b.item)}
      title={itemTitle(b.item)}
      data-testid="calendar-span"
    >
      <span class="st">{@render icon(b.item)}</span><span class="x">{@html inlineTitle(b.item.title)}</span>
    </button>
  {/each}
{/snippet}

{#snippet hourGrid(cols: readonly string[])}
  <div class="hg" style="--cols: {cols.length}">
    <div class="hg-head">
      <span class="hg-gutter"></span>
      {#each cols as d (d)}
        <div class="hg-col-head" class:today={d === today} class:cur={d === anchor} class:we={weekday(d) === 0 || weekday(d) === 6} data-day={d}>
          <span class="wd">{WEEK_HEADER[(weekday(d) + 6) % 7]}</span>
          {#if daily && onday}
            <button type="button" class="dn" onclick={() => onday(d)} title={fmt(t.calendar.dailyOf, { date: d })} aria-label={fmt(t.calendar.dailyOf, { date: d })}>{+d.slice(8)}</button>
          {:else}<span class="dn">{+d.slice(8)}</span>{/if}
          {#if dots.has(d)}<span class="dot" title={t.calendar.hasDaily}></span>{/if}
        </div>
      {/each}
    </div>
    {#if true}
      {@const sp = spansOf(cols)}
      {@const lanes = cols.map((d) => dayItems(visible, d).filter((it) => !isTimed(it)))}
      {@const allRows = sp.rows + Math.max(0, ...lanes.map((l) => l.length))}
      <!-- At most ALLDAY_ROWS until asked for: the hours are what this view is for. -->
      {@const cut = !allDayOpen && allRows > ALLDAY_ROWS}
      {@const barRows = cut ? Math.min(sp.rows, ALLDAY_ROWS - 1) : sp.rows}
      {@const room = cut ? ALLDAY_ROWS - barRows : Infinity}
      <div class="hg-allday" class:open={allDayOpen && allRows > ALLDAY_ROWS} style="min-height: {cut ? ALLDAY_ROWS * ROW_H + 8 : Math.min(ALLDAY_ROWS, Math.max(1, allRows)) * ROW_H + 8}px">
        <span class="hg-gutter lbl">{t.calendar.allDay}
          {#if allDayOpen && allRows > ALLDAY_ROWS}<button type="button" class="less" onclick={() => foldAllDay(false)} aria-label={t.calendar.allDayLess} title={t.calendar.allDayLess}>−</button>{/if}
        </span>
        <div class="hg-allday-cols">
          {#each cols as d, ci (d)}
            {@const hid = hiddenBars(sp.bars, barRows, ci)}
            {@const total = hid + lanes[ci].length}
            <!-- A hidden bar has no row of its own to come back to: it needs the "+n". -->
            {@const fit = hid || total > room ? room - 1 : room}
            <div class="hg-allday-cell" class:over={over === 'ad' + d} class:today={d === today} ondragover={(e) => dragOver(e, 'ad' + d)} ondrop={(e) => drop(e, d)} role="list" data-day={d} style="padding-top: {barRows * ROW_H + 4}px">
              {#each lanes[ci].slice(0, fit) as it, i (itemKey(it))}{@render row(it, i, true)}{/each}
              {#if total > fit}<button type="button" class="more" onclick={() => foldAllDay(true)} aria-expanded="false" data-testid="calendar-allday-more">+{total - fit}</button>{/if}
            </div>
          {/each}
          {@render spanBars(cols, 4, barRows)}
        </div>
      </div>
    {/if}
    <div class="hg-scroll" bind:this={gridScroll}>
      <div class="hg-body" style="height: {hours.length * PX_H}px">
        <div class="hg-gutter hours">
          {#each hours as h (h)}<span style="top: {(h - range[0]) * PX_H}px" class:cur={h === hour}>{String(h).padStart(2, '0')}:00</span>{/each}
        </div>
        {#each cols as d (d)}
          {@const blocks = timedBlocks(dayItems(visible, d))}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="hg-col"
            class:today={d === today}
            class:cur={d === anchor}
            class:over={over === 'col' + d}
            data-day={d}
            ondragover={(e) => colDragOver(e, d)}
            ondragleave={() => over === 'col' + d && ((over = null), (overMin = null))}
            ondrop={(e) => colDrop(e, d)}
            ondblclick={(e) => colClick(e, d)}
          >
            {#each hours as h (h)}<div class="hg-slot" class:cur={d === anchor && h === hour} data-hour={d === anchor ? h : undefined} style="height: {PX_H}px"></div>{/each}
            {#if over === 'col' + d && overMin != null && drag}
              <div class="hg-ghost" style="top: {yOf(overMin)}px; height: {PX_H / 2}px" aria-hidden="true"><span>{hhmm(overMin)}</span></div>
            {/if}
            {#each blocks as b, i (itemKey(b.item))}
              <button
                type="button"
                class="blk kind-{b.item.kind}"
                class:done={b.item.done}
                class:overdue={b.item.overdue && !b.item.done}
                class:sel={sel === itemKey(b.item)}
                class:lifted={drag === b.item}
                class:flash={flashing.has(itemKey(b.item))}
                class:resizing={resizing?.key === itemKey(b.item)}
                style="--tint: {tint(b.item)}; top: {yOf(b.start)}px; height: {Math.max(24, (((resizing?.key === itemKey(b.item) ? resizing.end : b.end) - b.start) / 60) * PX_H - 2)}px; left: calc({b.col} / {b.cols} * 100% + 2px); width: calc(100% / {b.cols} - 4px); --d: {stagger(i)}ms"
                data-key={itemKey(b.item)}
                draggable={!readOnly && !!onmove}
                ondragstart={(e) => dragStart(e, b.item)}
                ondragend={dragEnd}
                onclick={(e) => { e.stopPropagation(); sel = itemKey(b.item); onopen?.(b.item, e.metaKey || e.ctrlKey); }}
                oncontextmenu={(e) => ctx(e, b.item)}
                title={itemTitle(b.item)}
                data-testid="calendar-item"
              >
                <span class="bt"><span class="st">{@render icon(b.item)}</span><span class="t">{b.item.time}{#if resizing?.key === itemKey(b.item)}–{hhmm(resizing.end)}{/if}</span></span> <span class="x">{@html inlineTitle(b.item.title)}</span>
                {#if resizable(b.item)}<span class="blk-rs" role="presentation" title={t.calendar.resize} onpointerdown={(e) => resizeDown(e, b)} data-testid="calendar-resize"></span>{/if}
              </button>
            {/each}
            {#if d === today && nowMin >= range[0] * 60 && nowMin <= range[1] * 60}
              <div class="now" style="top: {yOf(nowMin)}px" aria-hidden="true"><span class="now-dot"></span></div>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="cal" bind:this={root} bind:clientWidth={width} tabindex="0" onkeydown={onkey} role="region" aria-label={t.calendar.label} data-testid="calendar-view" data-mode={mode} class:narrow>
  <div class="cal-bar">
    <div class="nav">
      <button type="button" class="ui-btn ghost sm icon" onclick={() => shift(-1, mode === 'month' ? 'month' : mode === 'week' ? 'week' : 'day')} aria-label={t.calendar.prev} title={t.calendar.prevKey}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
      <button type="button" class="ui-btn sm today-btn" onclick={() => onanchor(today)} title={t.calendar.todayKey} disabled={days.includes(today) && anchor === today}>{t.calendar.today}</button>
      <button type="button" class="ui-btn ghost sm icon" onclick={() => shift(1, mode === 'month' ? 'month' : mode === 'week' ? 'week' : 'day')} aria-label={t.calendar.next} title={t.calendar.nextKey}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
      </button>
    </div>
    <h3 class="cal-title" class:cap={mode === 'month'}>{title}</h3>
    {#if !readOnly && onadd}
      <button type="button" class="ui-btn ghost sm" onclick={() => startAdd(anchor, mode === 'month' ? undefined : hhmm(hour * 60))} title={t.calendar.newKey}>{t.calendar.new}</button>
    {/if}
    <div class="ui-seg" role="group" aria-label={t.calendar.view}>
      <button type="button" aria-pressed={mode === 'month'} class:active={mode === 'month'} onclick={() => setMode('month')} title={t.calendar.monthKey}>{t.calendar.month}</button>
      <button type="button" aria-pressed={mode === 'week'} class:active={mode === 'week'} onclick={() => setMode('week')} title={t.calendar.weekKey}>{t.calendar.week}</button>
      <button type="button" aria-pressed={mode === 'day'} class:active={mode === 'day'} onclick={() => setMode('day')} title={t.calendar.dayKey}>{t.calendar.dayMode}</button>
    </div>
  </div>

  {#if adding}
    <form class="qa" onsubmit={(e) => { e.preventDefault(); void commitAdd(); }} data-testid="calendar-quick-add">
      <span class="qa-when">
        <DateIcon kind="calendar" size={12} />
        {shortDate(adding.date)}
      </span>
      <input class="qa-title" bind:this={addInput} bind:value={adding.title} onkeydown={onAddKey} placeholder={t.calendar.newTaskPh} aria-label={t.calendar.title} disabled={adding.busy} />
      <input class="qa-time" bind:value={adding.time} onkeydown={onAddKey} placeholder="HH:MM" aria-label={t.calendar.timeOpt} inputmode="numeric" maxlength="5" disabled={adding.busy} />
      <button type="submit" class="ui-btn sm primary" disabled={adding.busy || !adding.title.trim()}>{t.calendar.create}</button>
      <span class="qa-hint">{t.calendar.addHint}</span>
      {#if adding.error}<span class="qa-err" role="alert">{adding.error}</span>{/if}
    </form>
  {/if}

  {#key mode}
    <div class="cal-body" class:zoom={zoomDir !== 0 && motionAllowed()} style="--z: {zoomDir}">
      {#if monthList}
        <!-- 390 px: an agenda-style list per day. -->
        <ol class="ml">
          {#each mode === 'week' ? days : listDays(visible, days.filter((d) => d.slice(5, 7) === anchor.slice(5, 7)), today) as d (d)}
            {@const list = allOfDay(visible, d)}
            <li class="ml-day" class:today={d === today} class:cur={d === anchor} data-day={d}>
              <button type="button" class="ml-date" onclick={() => { onanchor(d); setMode('day'); }}>
                <span class="ml-n">{+d.slice(8)}</span>
                <span class="ml-wd">{WEEK_HEADER[(weekday(d) + 6) % 7]}</span>
              </button>
              <div class="ml-items">
                {#each list as it, i (itemKey(it))}{@render row(it, i)}{:else}<span class="ml-empty">{d === today ? t.calendar.nothingToday : t.calendar.free}</span>{/each}
              </div>
            </li>
          {/each}
        </ol>
      {:else if mode === 'month'}
        <div class="mh" class:wn={weekNumbers}>
          {#if weekNumbers}<span class="wn-h">{t.calendar.weekAbbr}</span>{/if}
          {#each WEEK_HEADER as w, i (w)}<span class:we={i >= 5}>{w}</span>{/each}
        </div>
        <div class="mg" bind:clientHeight={gridH} style="grid-template-rows: repeat({weeks.length}, minmax(104px, 1fr))">
          {#each weeks as week (week[0])}
            {@const sp = spansOf(week)}
            {@const room = Math.max(1, monthLines - sp.rows)}
            <div class="mw" class:wn={weekNumbers}>
              {#if weekNumbers}<span class="wn-c">{weekNumber(week)}</span>{/if}
              <div class="mw-days">
                {#each week as d (d)}
                  {@const list = dayItems(visible, d)}
                  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                  <div
                    class="md"
                    class:out={d.slice(5, 7) !== anchor.slice(5, 7)}
                    class:today={d === today}
                    class:cur={d === anchor}
                    class:we={weekday(d) === 0 || weekday(d) === 6}
                    class:over={over === d}
                    data-day={d}
                    ondragover={(e) => dragOver(e, d)}
                    ondragleave={() => over === d && (over = null)}
                    ondrop={(e) => drop(e, d)}
                    onclick={() => { sel = null; onanchor(d); }}
                    ondblclick={() => startAdd(d)}
                  >
                    <div class="md-head">
                      {#if daily && onday}
                        <button type="button" class="dn" onclick={(e) => { e.stopPropagation(); onday(d); }} title={fmt(t.calendar.dailyOf, { date: d })} aria-label={fmt(t.calendar.dailyOf, { date: d })}>{+d.slice(8)}</button>
                      {:else}
                        <span class="dn">{+d.slice(8)}</span>
                      {/if}
                      {#if dots.has(d)}<span class="dot" title={t.calendar.hasDaily} aria-label={t.calendar.hasDailyLower}></span>{/if}
                    </div>
                    <div class="md-items" style="margin-top: {sp.rows * ROW_H}px">
                      {#each list.slice(0, list.length > room ? room - 1 : room) as it, i (itemKey(it))}{@render row(it, i)}{/each}
                      {#if list.length > room}
                        <button type="button" class="more" onclick={(e) => { e.stopPropagation(); onanchor(d); dayPop = d; }} data-testid="calendar-more">+{list.length - room + 1}</button>
                      {/if}
                    </div>
                  </div>
                {/each}
                <div class="mw-bars">{@render spanBars(week, 30)}</div>
              </div>
            </div>
          {/each}
        </div>
      {:else if mode === 'week'}
        {@render hourGrid(days)}
      {:else}
        <div class="dv">
          <section class="dv-side">
            {#if daily}
              <div class="dv-daily" data-testid="calendar-daily">
                <div class="dv-daily-head">
                  <span>{t.calendar.daily}</span>
                  {#if onday}<button type="button" class="ui-btn ghost sm" onclick={() => onday(anchor)} title={t.calendar.openDailyKey}>{t.calendar.openDaily}</button>{/if}
                </div>
                {#if dailyBody}<pre class="dv-daily-body">{dailyBody.trim().slice(0, 600)}</pre>{:else}<p class="dv-daily-empty">{dots.has(anchor) ? t.calendar.loading : t.calendar.noDaily}</p>{/if}
              </div>
            {/if}
            <h4 class="dv-h">{t.calendar.dayAgenda}</h4>
            <div class="dv-list">
              {#each allOfDay(visible, anchor) as it, i (itemKey(it))}{@render row(it, i)}{:else}<p class="dv-empty">{t.calendar.nothingSet} <kbd>a</kbd> {t.calendar.addsKey}</p>{/each}
            </div>
          </section>
          <section class="dv-grid">{@render hourGrid([anchor])}</section>
        </div>
      {/if}
    </div>
  {/key}

  {#if dayPop}
    {@const list = allOfDay(visible, dayPop)}
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <div class="pop-scrim" onclick={() => (dayPop = null)}>
      <div class="pop" role="dialog" aria-label={fmt(t.calendar.itemsOf, { date: dayPop })} tabindex="-1" onclick={(e) => e.stopPropagation()} data-testid="calendar-day-popover">
        <header><strong>{shortDate(dayPop)}</strong><span>{plural(tc.count.items, list.length)}</span></header>
        <div class="pop-list">{#each list as it, i (itemKey(it))}{@render row(it, i)}{/each}</div>
      </div>
    </div>
  {/if}
</div>

<style>
  .cal { position: relative; display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-3) var(--sp-4) var(--sp-3); outline: none; min-height: 0; flex: 1; }
  .cal-bar { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
  .cal-title.cap { text-transform: capitalize; }
  .nav { display: inline-flex; align-items: center; gap: 2px; }
  .cal-title { margin: 0 0 0 4px; flex: 1; min-width: 10ch; font-size: var(--text-lg); font-weight: 650; letter-spacing: var(--tracking-tight); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ui-seg button.active { color: var(--color-text); }

  /* ── quick add ───────────────────────────────────────────── */
  .qa { display: flex; align-items: center; gap: var(--sp-2); padding: 6px 8px; border: 1px solid var(--accent-line); border-radius: var(--radius); background: var(--accent-wash); flex-wrap: wrap; animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; }
  .qa-when { display: inline-flex; align-items: center; gap: 4px; font-size: var(--text-xs); color: var(--accent-ink, var(--accent)); font-weight: 600; font-variant-numeric: tabular-nums; }
  .qa input { font: inherit; font-size: var(--text-sm); color: var(--color-text); background: var(--surface-0); border: 1px solid var(--hairline); border-radius: var(--radius-sm); padding: 3px 8px; }
  .qa-title { flex: 1; min-width: 12ch; }
  .qa-time { width: 6.5ch; font-variant-numeric: tabular-nums; }
  .qa-hint { font-size: var(--text-xs); color: var(--ink-3); }
  .qa-err { font-size: var(--text-xs); color: var(--color-error); width: 100%; }

  .cal-body { flex: 1; min-height: 0; display: flex; flex-direction: column; }
  /* month ↔ week ↔ day: a shared-axis zoom on the snappy spring. */
  .cal-body.zoom { animation: cal-zoom var(--spring-snappy-ms, 200ms) var(--spring-snappy, ease-out) both; }
  @keyframes cal-zoom {
    from { opacity: 0; transform: scale(calc(1 - var(--z) * 0.03)); }
    to { opacity: 1; transform: none; }
  }

  /* ── month ───────────────────────────────────────────────── */
  .mh { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); padding: 0 0 4px; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .mh.wn { grid-template-columns: 28px repeat(7, minmax(0, 1fr)); }
  .mh span { padding: 0 8px; }
  .mh .we { color: var(--ink-3); }
  .wn-h, .wn-c { font-size: 10px; color: var(--ink-4, var(--ink-3)); font-variant-numeric: tabular-nums; text-align: center; }
  .wn-c { padding-top: 10px; }
  .mg { display: grid; flex: 1; min-height: 0; border: 1px solid var(--hairline-soft); border-radius: var(--radius-lg); overflow: hidden; background: var(--surface-0); }
  .mw { display: grid; grid-template-columns: minmax(0, 1fr); min-height: 0; border-top: 1px solid var(--hairline-soft); }
  .mw:first-child { border-top: 0; }
  .mw.wn { grid-template-columns: 28px minmax(0, 1fr); }
  .mw-days { position: relative; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); min-height: 0; }
  .mw-bars { position: absolute; inset: 0; pointer-events: none; }
  .mw-bars :global(.bar) { pointer-events: auto; }
  .md { position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 0; min-height: 0; padding: 6px 4px 4px; border-left: 1px solid var(--hairline-soft); cursor: default; transition: background var(--dur-1) var(--ease); overflow: hidden; }
  .md:first-child { border-left: 0; }
  .md.we { background: color-mix(in oklch, var(--ink-1) 2.5%, transparent); }
  .md.out { background: color-mix(in oklch, var(--ink-1) 1.5%, transparent); }
  .md.out .dn, .md.out :global(.ev) { color: var(--ink-3); }
  .md.cur { box-shadow: inset 0 0 0 1.5px var(--accent-line); z-index: 1; }
  .md.over { background: var(--accent-wash); }
  .md-head { display: flex; align-items: center; gap: 4px; height: 22px; padding-left: 2px; }
  .md-items { display: flex; flex-direction: column; gap: 0; min-width: 0; }
  .dn { all: unset; box-sizing: border-box; cursor: pointer; font-size: var(--text-sm); font-variant-numeric: tabular-nums; color: var(--ink-2); min-width: 24px; height: 24px; padding: 0 4px; display: inline-grid; place-items: center; border-radius: 999px; transition: background var(--dur-1) var(--ease); }
  button.dn:hover { background: var(--tint-hover); color: var(--color-text); }
  button.dn:focus-visible { box-shadow: var(--focus-ring); }
  .today .dn { box-shadow: inset 0 0 0 1.5px var(--accent); color: var(--accent-ink, var(--accent)); font-weight: 700; }
  .today.cur .dn, .md.today .dn { background: var(--accent); color: var(--surface-0); box-shadow: none; }
  .dot { width: 5px; height: 5px; border-radius: 50%; background: var(--accent); opacity: 0.7; }
  .more { all: unset; cursor: pointer; font-size: 11px; color: var(--ink-3); min-width: 24px; box-sizing: border-box; padding: 0 6px; line-height: 24px; border-radius: 5px; align-self: flex-start; font-variant-numeric: tabular-nums; }
  .more:hover { background: var(--tint-hover); color: var(--color-text); }

  /* one-line rows: time · icon · title, a 3 px tint bar */
  .ev {
    all: unset; box-sizing: border-box; cursor: pointer; width: 100%; min-width: 0; height: 24px;
    display: flex; align-items: center; gap: 5px;
    font-size: 12px; line-height: 24px; padding: 0 5px 0 7px; border-radius: 5px;
    color: var(--color-text);
    position: relative;
    transition: background var(--dur-1) var(--ease), transform var(--dur-tap) var(--ease), opacity var(--dur-1) var(--ease);
    animation: ev-in var(--spring-gentle-ms, 260ms) var(--spring-gentle, ease-out) var(--d, 0ms) both;
  }
  .ev::before { content: ''; position: absolute; left: 1px; top: 5px; bottom: 5px; width: 3px; border-radius: 2px; background: var(--tint); }
  .ev:hover { background: color-mix(in oklch, var(--tint) 12%, transparent); }
  .ev:focus-visible, .ev.sel { background: color-mix(in oklch, var(--tint) 16%, transparent); box-shadow: inset 0 0 0 1.5px color-mix(in oklch, var(--tint) 70%, transparent); }
  .ev.done, .bar.done, .blk.done { color: var(--ink-3); }
  .ev.done .x { text-decoration: line-through; text-decoration-color: var(--ink-3); }
  .ev.lifted { opacity: 0.35; transform: scale(0.98); }
  .ev .t { color: var(--ink-3); font-variant-numeric: tabular-nums; flex: none; font-size: 11px; }
  .st { display: inline-flex; flex: none; color: var(--tint); }
  .ev .x, .bar .x, .blk .x { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; flex: 1; }
  .ev .ic { flex: none; display: inline-flex; color: var(--ink-3); }
  .x :global(code) { font-size: 0.92em; }
  .ev.flash, .blk.flash { animation: ev-flash 1000ms var(--ease) both; }
  @keyframes ev-flash { 0%, 30% { background: color-mix(in oklch, var(--accent) 26%, transparent); } }
  @keyframes ev-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }

  /* multi-day bars: continuous, rounded ends, square where clipped */
  .bar {
    all: unset; box-sizing: border-box; position: absolute; height: 22px; cursor: pointer;
    display: flex; align-items: center; gap: 5px; padding: 0 8px; min-width: 0;
    font-size: 11.5px; line-height: 20px; font-weight: 550;
    color: var(--ink-1);
    background: color-mix(in srgb, var(--tint) 14%, var(--surface-0));
    border: 1px solid color-mix(in oklch, var(--tint) 38%, transparent);
    border-radius: 9px;
    z-index: 2;
    animation: ev-in var(--spring-gentle-ms, 260ms) var(--spring-gentle, ease-out) var(--d, 0ms) both;
    transition: background var(--dur-1) var(--ease);
  }
  .bar.clip-s { border-top-left-radius: 2px; border-bottom-left-radius: 2px; border-left-style: dashed; }
  .bar.clip-e { border-top-right-radius: 2px; border-bottom-right-radius: 2px; border-right-style: dashed; }
  .bar:hover, .bar.sel { background: color-mix(in oklch, var(--tint) 30%, var(--surface-0)); }
  .bar:focus-visible { box-shadow: var(--focus-ring); }

  /* ── hour grid (week, day) ───────────────────────────────── */
  .hg { display: flex; flex-direction: column; flex: 1; min-height: 0; border: 1px solid var(--hairline-soft); border-radius: var(--radius-lg); overflow: hidden; background: var(--surface-0); }
  .hg-head, .hg-allday, .hg-body { display: grid; grid-template-columns: 56px minmax(0, 1fr); }
  .hg-head { grid-template-columns: 56px repeat(var(--cols), minmax(0, 1fr)); border-bottom: 1px solid var(--hairline-soft); }
  .hg-body { grid-template-columns: 56px repeat(var(--cols), minmax(0, 1fr)); position: relative; }
  .hg-col-head { display: flex; align-items: center; gap: 6px; padding: 6px 8px; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); border-left: 1px solid var(--hairline-soft); }
  .hg-col-head.we { color: var(--ink-3); }
  .hg-col-head.cur { box-shadow: inset 0 -2px 0 var(--accent); }
  .hg-col-head.today .dn { background: var(--accent); color: var(--surface-0); font-weight: 700; }
  .hg-gutter { font-size: 10.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .hg-gutter.lbl { padding: 6px 6px 0; text-align: right; text-transform: lowercase; }
  .hg-allday { border-bottom: 1px solid var(--hairline-soft); flex: none; }
  .hg-allday.open { max-height: 30%; overflow-y: auto; }
  .less { all: unset; cursor: pointer; width: 24px; height: 24px; text-align: center; color: var(--ink-2); border-radius: var(--radius-xs); }
  .less:hover { background: var(--tint-hover); }
  .less:focus-visible, .more:focus-visible { box-shadow: var(--focus-ring); }
  .hg-allday-cols { position: relative; display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); }
  .hg-allday-cell { display: flex; flex-direction: column; gap: 0; padding: 4px 3px; border-left: 1px solid var(--hairline-soft); min-width: 0; }
  .hg-allday-cell.today { background: color-mix(in oklch, var(--accent) 4%, transparent); }
  .hg-allday-cell.over { background: var(--accent-wash); }
  .hg-scroll { overflow-y: auto; flex: 1; min-height: 220px; scrollbar-gutter: stable; }
  .hg-gutter.hours { position: relative; }
  .hg-gutter.hours span { position: absolute; right: 8px; transform: translateY(-50%); }
  .hg-gutter.hours span:first-child { transform: none; }
  .hg-gutter.hours span.cur { color: var(--accent-ink, var(--accent)); font-weight: 600; }
  .hg-col { position: relative; border-left: 1px solid var(--hairline-soft); }
  .hg-col.today { background: color-mix(in oklch, var(--accent) 3.5%, transparent); }
  .hg-col.over { background: color-mix(in oklch, var(--accent) 6%, transparent); }
  .hg-slot { border-top: 1px solid var(--hairline-soft); box-sizing: border-box; position: relative; }
  .hg-slot::after { content: ''; position: absolute; left: 0; right: 0; top: 50%; border-top: 1px dashed color-mix(in oklch, var(--hairline-soft) 60%, transparent); }
  .hg-slot.cur { background: color-mix(in oklch, var(--accent) 7%, transparent); box-shadow: inset 2px 0 0 var(--accent); }
  .hg-ghost { position: absolute; left: 2px; right: 2px; border-radius: 6px; border: 1.5px dashed var(--accent); background: var(--accent-wash); pointer-events: none; z-index: 3; }
  .hg-ghost span { font-size: 10.5px; font-variant-numeric: tabular-nums; color: var(--accent-ink, var(--accent)); padding: 1px 5px; }
  .blk {
    all: unset; box-sizing: border-box; position: absolute; cursor: pointer; overflow: hidden;
    display: block; padding: 2px 6px 2px 8px; min-width: 0;
    font-size: 11.5px; line-height: 16px; color: var(--color-text);
    background: color-mix(in oklch, var(--tint) 16%, var(--surface-0));
    border: 1px solid color-mix(in oklch, var(--tint) 30%, transparent);
    border-radius: 7px; z-index: 2;
    animation: ev-in var(--spring-gentle-ms, 260ms) var(--spring-gentle, ease-out) var(--d, 0ms) both;
    transition: background var(--dur-1) var(--ease), transform var(--dur-tap) var(--ease), box-shadow var(--dur-1) var(--ease);
  }
  .blk::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--tint); }
  .blk:hover { background: color-mix(in oklch, var(--tint) 24%, var(--surface-0)); box-shadow: var(--elev-1); }
  .blk.sel, .blk:focus-visible { box-shadow: 0 0 0 1.5px var(--tint), var(--elev-2); z-index: 3; }
  .blk.lifted { opacity: 0.35; }
  .blk.done .x { text-decoration: line-through; }
  .blk-rs { position: absolute; left: 0; right: 0; bottom: 0; height: 7px; cursor: ns-resize; }
  .blk-rs::after { content: ''; position: absolute; left: 50%; bottom: 2px; width: 18px; height: 2px; margin-left: -9px; border-radius: 2px; background: color-mix(in oklch, var(--tint) 60%, transparent); opacity: 0; transition: opacity var(--dur-1) var(--ease); }
  .blk:hover .blk-rs::after, .blk.resizing .blk-rs::after { opacity: 1; }
  .blk.resizing { box-shadow: 0 0 0 1.5px var(--tint), var(--elev-2); z-index: 4; }
  .bt { display: inline-flex; align-items: center; gap: 3px; color: var(--ink-3); font-variant-numeric: tabular-nums; font-size: 10.5px; vertical-align: top; }
  .blk .x { display: inline; white-space: normal; }
  .blk { overflow-wrap: anywhere; }
  .now { position: absolute; left: 0; right: 0; height: 0; border-top: 2px solid var(--accent); pointer-events: none; z-index: 4; }
  .now-dot { position: absolute; left: -5px; top: -6px; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 3px var(--accent-glow, transparent); }

  /* ── day view ────────────────────────────────────────────── */
  .dv { display: grid; grid-template-columns: minmax(240px, 340px) minmax(0, 1fr); gap: var(--sp-3); flex: 1; min-height: 0; }
  .dv-side { display: flex; flex-direction: column; gap: var(--sp-2); min-height: 0; overflow: auto; }
  .dv-grid { display: flex; flex-direction: column; min-height: 0; }
  .dv-daily { border: 1px solid var(--hairline-soft); border-radius: var(--radius-lg); padding: var(--sp-2) var(--sp-3); background: var(--surface-1, var(--surface-0)); }
  .dv-daily-head { display: flex; align-items: center; justify-content: space-between; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); }
  .dv-daily-body { margin: 6px 0 0; font: inherit; font-size: var(--text-sm); color: var(--ink-2); white-space: pre-wrap; max-height: 9em; overflow: hidden; mask-image: linear-gradient(#000 70%, transparent); }
  .dv-daily-empty, .dv-empty, .ml-empty { margin: 6px 0 0; font-size: var(--text-sm); color: var(--ink-3); }
  .dv-h { margin: var(--sp-2) 0 0; font-size: var(--text-xs); color: var(--ink-3); text-transform: uppercase; letter-spacing: var(--tracking-caps); font-weight: 600; }
  .dv-list { display: flex; flex-direction: column; gap: 2px; }
  .dv-list .ev, .ml-items .ev, .pop-list .ev { height: 26px; line-height: 26px; font-size: var(--text-sm); }

  /* ── 390 px month list ───────────────────────────────────── */
  .ml { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; overflow: auto; }
  .ml-day { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 8px; padding: 8px 4px; border-bottom: 1px solid var(--hairline-soft); }
  .ml-date { all: unset; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 0; }
  .ml-n { font-size: var(--text-lg); font-weight: 650; font-variant-numeric: tabular-nums; width: 34px; height: 34px; display: grid; place-items: center; border-radius: 50%; }
  .ml-day.today .ml-n { background: var(--accent); color: var(--surface-0); }
  .ml-day.cur:not(.today) .ml-n { box-shadow: inset 0 0 0 1.5px var(--accent-line); }
  .ml-wd { font-size: 10.5px; color: var(--ink-3); text-transform: uppercase; }
  .ml-items { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding-top: 4px; }

  /* ── "+N" popover ────────────────────────────────────────── */
  .pop-scrim { position: absolute; inset: 0; z-index: 20; display: grid; place-items: center; background: color-mix(in oklch, var(--scrim) 50%, transparent); animation: ui-fade var(--dur-fade) var(--ease); }
  .pop { width: min(340px, calc(100% - 32px)); max-height: 70%; overflow: auto; padding: var(--sp-2) var(--sp-3) var(--sp-3); background: var(--glass-bg-strong); -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur); border: 1px solid var(--hairline); border-radius: var(--radius-lg); box-shadow: var(--elev-4); animation: settle-in var(--spring-snappy-ms) var(--spring-snappy) both; outline: none; }
  .pop header { display: flex; justify-content: space-between; align-items: baseline; padding: 4px 2px 8px; font-size: var(--text-sm); }
  .pop header span { color: var(--ink-3); font-size: var(--text-xs); }
  .pop-list { display: flex; flex-direction: column; gap: 2px; }

  @media (max-width: 720px) {
    .cal { padding: var(--sp-2) var(--sp-2) var(--sp-2); }
    .dv { grid-template-columns: minmax(0, 1fr); }
    .dv-grid { min-height: 360px; }
    .qa-hint { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .ev, .bar, .blk, .cal-body.zoom { animation: none; }
  }
</style>
