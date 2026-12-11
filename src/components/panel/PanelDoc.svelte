<script lang="ts" module>
  export type PanelRowKind = 'field' | 'task' | 'flow' | 'comment' | 'note' | 'action';
  export interface PanelRow {
    kind: PanelRowKind;
    el: HTMLElement;
    /** A body task's index (the renderer's `data-task`); -1 otherwise. */
    index: number;
    /** `data-prow-id` (fields: the field id, comments: `c:<root>`). */
    id: string;
  }
</script>

<script lang="ts">
  // The floating panel's one document (SPEC-QUADRO-VIVO §11, LUMI-271/272),
  // shared by both issue shapes so they look and key the same: a note issue
  // ("the panel IS the note") and an issue / card without its own note.
  // Top to bottom: compact header, properties (collapsible, remembered per
  // device), the body (rendered, directly interactive), what comes after
  // (flow strip, supporting notes) and the tail (comments + composer, or
  // the card's actions). One scroll. `j`/`k` walk ONE list of rows in
  // document order (`[data-prow]` plus the body's task markers); the row's
  // kind scopes `x`/Space, `X`, `r`, `Enter` (E18). The keyboard stays on
  // this element: the cursor is a highlight, never a DOM focus move.
  import { onMount, tick, type Snippet } from 'svelte';
  import { NavKeymap } from '../../lib/nav/nav-keys.ts';
  import { legendWhileFocused, type ViewLegend } from '../../lib/view-legend.svelte.ts';
  import { dueLabel } from '../../lib/kanban/card-view.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import { panel } from '../../lib/panel.svelte.ts';

  interface Props {
    testid: string;
    label: string;
    head: Snippet;
    /** The properties: always the main ones, the rest when `all` (`+N`,
     *  `z a`; remembered per device). */
    props?: Snippet<[boolean]>;
    /** How many properties fold behind `+N` (0: no toggle). */
    hidden?: number;
    main: Snippet;
    after?: Snippet;
    tail?: Snippet;
    /** The comment composer holds the keyboard (every key is text). */
    composing?: boolean;
    legend: (kind: PanelRowKind) => ViewLegend;
    /** A command on the row under the cursor; true = handled. */
    oncommand: (cmd: string, row: PanelRow | null) => boolean;
    /** Keys nobody took (the card sheet closes on Esc, keeps the board out). */
    onunhandled?: (e: KeyboardEvent) => void;
    root?: HTMLElement | null;
    class?: string;
    role?: string;
    today?: string;
    /** Issue notes: the properties may sit in a side rail (SPEC-QUADRO-VIVO
     *  §11; placement and hidden state remembered per device). */
    railable?: boolean;
  }
  let { testid, label, head, props, hidden = 0, main, after, tail, composing = false, legend, oncommand, onunhandled, root = $bindable(null), class: cls = '', role, today = '', railable = false }: Props = $props();

  // The side rail (owner v0.4.1): properties as a vertical list on the
  // right, label above value. `Space v p` / the button hide it; placement
  // rail | top is a per-device setting; narrow panes fall back to the top
  // line on their own.
  const PLACE_KEY = 'lumi.issue.props.place';
  const RAIL_KEY = 'lumi.issue.props.rail';
  const stored = (k: string): string | null => {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  };
  const store = (k: string, v: string): void => {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  };
  let place = $state<'rail' | 'top'>(stored(PLACE_KEY) === 'top' ? 'top' : 'rail');
  let railShown = $state(stored(RAIL_KEY) !== '0');
  let width = $state(0);
  const rail = $derived(railable && !!props && place === 'rail' && width >= 720);
  function toggleRail(): void {
    if (railable && place === 'rail' && width >= 720) {
      railShown = !railShown;
      store(RAIL_KEY, railShown ? '1' : '0');
    } else toggleProps();
  }
  function setPlace(p: 'rail' | 'top'): void {
    place = p;
    store(PLACE_KEY, p);
    if (p === 'rail' && !railShown) {
      railShown = true;
      store(RAIL_KEY, '1');
    }
  }

  const PROPS_KEY = 'lumi.panel.props';
  let propsOpen = $state(readOpen());
  function readOpen(): boolean {
    try {
      return localStorage.getItem(PROPS_KEY) === '1';
    } catch {
      return false;
    }
  }
  function toggleProps(): void {
    propsOpen = !propsOpen;
    try {
      localStorage.setItem(PROPS_KEY, propsOpen ? '1' : '0');
    } catch {
      /* storage unavailable */
    }
  }

  const ROWS = '[data-prow], .pd-body input[data-task], .pd-body span.md-task[data-task]';
  let at = $state(-1);
  let curKey = '';
  let kind = $state<PanelRowKind>('field');
  const nk = new NavKeymap();
  let prefix = '';

  function rowsNow(): HTMLElement[] {
    return root ? [...root.querySelectorAll<HTMLElement>(ROWS)].filter((el) => !el.closest('[data-prow-skip]')) : [];
  }
  function keyOf(el: HTMLElement): string {
    return el.dataset.prow ? `${el.dataset.prow}:${el.dataset.prowId ?? ''}` : `task:${el.dataset.task}`;
  }
  function rowOf(el: HTMLElement): PanelRow {
    return { kind: (el.dataset.prow as PanelRowKind | undefined) ?? 'task', el, index: el.dataset.task != null ? Number(el.dataset.task) : -1, id: el.dataset.prowId ?? '' };
  }
  function hl(el: HTMLElement): HTMLElement {
    return el.dataset.prow ? el : (el.closest<HTMLElement>('li') ?? el);
  }

  /** Paint the cursor (after any re-render the row is found again by key). */
  function paint(scroll = false): void {
    if (!root) return;
    for (const x of root.querySelectorAll('.pd-cur')) x.classList.remove('pd-cur');
    if (at < 0) return void (kind = 'field');
    const rows = rowsNow();
    let i = curKey ? rows.findIndex((r) => keyOf(r) === curKey) : -1;
    if (i < 0) i = Math.min(at, rows.length - 1);
    at = i;
    const el = rows[i];
    if (!el) return void (kind = 'field');
    curKey = keyOf(el);
    kind = rowOf(el).kind;
    hl(el).classList.add('pd-cur');
    if (scroll) hl(el).scrollIntoView?.({ block: 'nearest' });
  }
  function go(i: number): void {
    const rows = rowsNow();
    if (!rows.length) return;
    at = Math.max(0, Math.min(rows.length - 1, i));
    curKey = keyOf(rows[at]);
    paint(true);
  }
  export function current(): PanelRow | null {
    const el = at >= 0 ? rowsNow()[at] : null;
    return el ? rowOf(el) : null;
  }
  export function focus(): void {
    root?.focus({ preventScroll: true });
  }

  // Dates in the body read as chips ("7 dez", "hoje"), not raw tokens;
  // the overdue state stays the renderer's (`md-overdue`).
  function chipDates(): void {
    if (!root || !today) return;
    for (const el of root.querySelectorAll<HTMLElement>('.pd-body .md-due[data-due]:not([data-pd])')) {
      const d = el.dataset.due ?? '';
      el.title = el.textContent ?? d;
      el.textContent = dueLabel(today, d);
      el.dataset.pd = '1';
    }
  }

  onMount(() => {
    let raf = 0;
    const mo = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        chipDates();
        paint();
      });
    });
    if (root) mo.observe(root, { childList: true, subtree: true });
    chipDates();
    return () => {
      mo.disconnect();
      cancelAnimationFrame(raf);
    };
  });

  function onclick(e: MouseEvent): void {
    const t = e.target as HTMLElement;
    const el = t.closest<HTMLElement>(ROWS);
    if (!el || !root?.contains(el)) return;
    const i = rowsNow().indexOf(el);
    if (i >= 0) {
      at = i;
      curKey = keyOf(el);
      paint();
    }
  }

  function run(cmd: string, row: PanelRow | null): boolean {
    if (oncommand(cmd, row)) return true;
    // Generic: Enter / e on a note or action row presses it; e on a field
    // row puts the caret in its first control.
    if (row && (row.kind === 'note' || row.kind === 'action' || row.kind === 'flow') && (cmd === 'project.item.open' || cmd === 'project.item.edit' || (row.kind === 'flow' && cmd === 'project.item.toggle'))) {
      row.el.click();
      return true;
    }
    if (row && row.kind === 'field' && cmd === 'project.item.edit') {
      const c = row.el.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button');
      if (c) {
        c.focus();
        return true;
      }
    }
    return false;
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    const t = e.target as HTMLElement;
    if (t !== root && t.closest('input, select, textarea, [contenteditable="true"], [role="dialog"], [role="listbox"]') && !t.matches('input[data-task]')) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const row = current();
    let cmd: string | null = null;
    if (plain && !composing && nk.pending == null) {
      // Space toggles the task under the cursor; `c` comments (owner, LUMI-271).
      // `c` comments from any row but a property (there it stays issue.cycle);
      // J / K jump past the properties / back to the first row; gg / G the ends;
      // z a folds the properties (SPEC-QUADRO-VIVO §11).
      const pre = prefix;
      prefix = '';
      if (pre === 'z' && e.key === 'a') cmd = 'props.toggle';
      else if (pre === 'g' && e.key === 'g') cmd = 'cursor.top';
      else if (e.key === 'z' || e.key === 'g') {
        prefix = e.key;
        e.preventDefault();
        e.stopPropagation();
        return;
      } else if (e.key === 'c' && row?.kind !== 'field') cmd = 'comment.new';
      else if (e.key === 'G') cmd = 'cursor.bottom';
      else if (e.key === 'J') cmd = 'cursor.body';
      else if (e.key === 'K') cmd = 'cursor.top';
    }
    if (!cmd) {
      const navRow = row?.kind === 'task' || row?.kind === 'comment' ? row.kind : 'field';
      const res = nk.feed(e, 'panel', { row: navRow, composer: composing, panel: true });
      if (!res) return void onunhandled?.(e);
      if (res.command === 'pending') return;
      cmd = res.command;
    }
    let done = true;
    switch (cmd) {
      case 'cursor.down':
        go(at + 1);
        break;
      case 'cursor.up':
        go(at <= 0 ? 0 : at - 1);
        break;
      case 'cursor.bottom':
        go(Number.MAX_SAFE_INTEGER);
        break;
      case 'cursor.top':
        go(0);
        break;
      case 'cursor.body': {
        const rows = rowsNow();
        const i = rows.findIndex((r) => !r.closest('.pd-props'));
        go(i < 0 ? rows.length - 1 : i);
        break;
      }
      case 'props.toggle':
        toggleProps();
        break;
      case 'issue.props.toggle':
        toggleRail();
        break;
      case 'panel.close':
        // Esc leaves full screen first; a second Esc closes the panel.
        if (panel.zoomed && e.key === 'Escape') panel.setZoom(false);
        else done = run(cmd, row);
        break;
      case 'panel.zoom':
        // `Ctrl-w z`: the panel full screen (SPEC-QUADRO-VIVO §11).
        panel.setZoom(!panel.zoomed);
        break;
      default:
        done = run(cmd, row);
    }
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    } else onunhandled?.(e);
  }

  const lg = $derived(legend(kind));
  $effect(() => {
    void propsOpen;
    void tick().then(() => paint());
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex, a11y_click_events_have_key_events -->
<section class="pd {cls}" bind:this={root} bind:clientWidth={width} tabindex="0" {role} aria-label={label} data-testid={testid} data-space-leader {onkeydown} {onclick} use:legendWhileFocused={lg}>
  {@render head()}
  <div class="pd-cols" class:rail>
  <div class="pd-scroll">
    {#if props && !rail}
      <div class="pd-props" data-testid="panel-props">
        {@render props(propsOpen)}
        {#if hidden > 0 || propsOpen}
          <button type="button" class="pd-more" data-prow="action" data-prow-id="props-more" aria-expanded={propsOpen} title={tq.panel.props} onclick={toggleProps} data-testid="panel-props-more">{propsOpen ? tq.panel.less : `+${hidden}`}</button>
        {/if}
        {#if railable && width >= 720}<button type="button" class="pd-more pd-place" onclick={() => setPlace('rail')} title={tq.panel.railSide} aria-label={tq.panel.railSide} data-testid="panel-props-side">⇥</button>{/if}
      </div>
    {/if}
    <div class="pd-body">{@render main()}</div>
    {#if after}{@render after()}{/if}
    {#if tail}{@render tail()}{/if}
  </div>
  {#if rail && props}
    {#if railShown}
      <aside class="pd-props pd-rail" aria-label={tq.panel.props} data-testid="panel-props-rail">
        <div class="pd-rail-head">
          <span>{tq.panel.props}</span>
          <button type="button" class="pd-more" onclick={() => setPlace('top')} title={tq.panel.railTop} aria-label={tq.panel.railTop} data-testid="panel-props-top">⤒</button>
          <button type="button" class="pd-more" onclick={toggleRail} title={tq.panel.railHide} aria-label={tq.panel.railHide} data-testid="panel-props-hide">⇥</button>
        </div>
        {@render props(propsOpen)}
        {#if hidden > 0 || propsOpen}
          <button type="button" class="pd-more" data-prow="action" data-prow-id="props-more" aria-expanded={propsOpen} title={tq.panel.props} onclick={toggleProps} data-testid="panel-props-more">{propsOpen ? tq.panel.less : `+${hidden}`}</button>
        {/if}
      </aside>
    {:else}
      <button type="button" class="pd-more pd-rail-show" onclick={toggleRail} title={tq.panel.railShow} aria-label={tq.panel.railShow} data-testid="panel-props-show">⇤</button>
    {/if}
  {/if}
  </div>
</section>

<style>
  .pd { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; position: relative; font-size: var(--text-sm); color: var(--color-text); }
  .pd-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 4px 16px 20px; display: flex; flex-direction: column; gap: 14px; }
  /* Full screen: the same document at the reader's measure, centred. */
  :global(.side-panel.zoomed) .pd-scroll { padding-inline: max(16px, calc((100% - var(--md-measure, 72ch)) / 2)); }
  .pd-props { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; margin: 0 -6px; padding-bottom: 10px; border-bottom: 1px solid var(--hairline-soft, var(--hairline)); }
  .pd-props:not(:has(*)) { display: none; }
  .pd-more { all: unset; cursor: pointer; font-size: 12.5px; color: var(--ink-3); padding: 1px 6px; border-radius: 6px; }
  .pd-more:hover { color: var(--ink-1); }
  .pd-body { min-width: 0; }
  .pd-cols { flex: 1; min-height: 0; display: flex; flex-direction: column; position: relative; }
  .pd-cols.rail { flex-direction: row; }
  .pd-cols.rail > .pd-scroll { flex: 1; min-width: 0; }
  .pd-rail { flex: none; width: 232px; overflow: auto; margin: 0; padding: 6px 14px 20px; display: flex; flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 10px; border-bottom: 0; border-left: 1px solid var(--hairline-soft, var(--hairline)); }
  .pd-rail-head { display: flex; align-items: center; gap: 2px; font-size: 11.5px; letter-spacing: 0.02em; color: var(--ink-3); }
  .pd-rail-head span { flex: 1; }
  .pd-rail :global(.pchip) { display: flex; flex-direction: column; align-items: stretch; min-height: 0; padding: 2px 6px; }
  .pd-rail :global(.pchip button) { flex-direction: column; align-items: flex-start; gap: 2px; white-space: normal; }
  .pd-rail :global(.pchip .pl) { font-size: 11.5px; }
  .pd-rail > .pd-more { align-self: flex-start; }
  .pd-rail-show { position: absolute; top: 4px; right: 8px; z-index: 1; }
  .pd-place { margin-left: auto; }
  /* The one row cursor (fields, body tasks, flow, notes, comments). */
  .pd :global(.pd-cur) { border-radius: 6px; background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .pd-body :global(li.pd-cur) { margin-left: -6px; padding-left: 6px; }
</style>
