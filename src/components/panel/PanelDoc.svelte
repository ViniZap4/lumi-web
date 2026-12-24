<script lang="ts" module>
  import type { TaskPlace } from '../../lib/markdown.ts';
  export type PanelRowKind = 'field' | 'task' | 'flow' | 'body' | 'comment' | 'note' | 'action' | 'link';
  export interface PanelRow {
    kind: PanelRowKind;
    el: HTMLElement;
    /** A body task's place in the source it was drawn from. */
    task: TaskPlace | null;
    /** `data-prow-id` (fields: the field id, comments: `c:<root>`). */
    id: string;
  }
</script>

<script lang="ts">
  // The floating panel's one document (SPEC-QUADRO-VIVO §11, LUMI-271/272),
  // shared by both issue shapes so they look and key the same: a note issue
  // ("the panel IS the note") and an issue / card without its own note.
  // Top to bottom: compact header, the properties line (or its grid,
  // SPEC-QUADRO-VIVO §11.1), the body (rendered, directly interactive), what
  // comes after (supporting notes) and the tail (the card's actions). One
  // scroll, with the conversation line pinned below it (§10.5). `j`/`k` walk ONE list of rows in
  // document order (`[data-prow]` plus the body's task markers); the row's
  // kind scopes `x`/Space, `X`, `r`, `Enter` (E18). The keyboard stays on
  // this element: the cursor is a highlight, never a DOM focus move.
  import { onMount, tick, type Snippet } from 'svelte';
  import { taskPlaceOf } from '../../lib/rendered-enhance.ts';
  import { NavKeymap } from '../../lib/nav/nav-keys.ts';
  import { refuseShake } from '../../lib/motion.ts';
  import { legendWhileFocused, type ViewLegend } from '../../lib/view-legend.svelte.ts';
  import { dueLabel } from '../../lib/kanban/card-view.ts';
  import tq from '../../lib/i18n/catalog/quadro.ts';
  import { panel } from '../../lib/panel.svelte.ts';
  import { paneLetter, toBody } from '../../lib/panel-window.ts';
  import { maybeWorkspace } from '../../views/vault/context.ts';
  import { noteProps, railed } from '../../lib/props/placement.svelte.ts';
  import { heldOnce } from '../../lib/held-key.ts';

  interface Props {
    testid: string;
    label: string;
    head: Snippet;
    /** The properties: the quiet line (`open` false) or the open grid;
     *  `rail`: this copy is the full-screen rail's. Open / closed is
     *  remembered per device for the panel. */
    props?: Snippet<[boolean, boolean]>;
    /** Whose open / closed state the grid keeps (a card is not an issue). */
    propsContext?: 'panel' | 'card';
    /** Esc closes an open grid first (the issue panel); a card closes at once. */
    escClosesProps?: boolean;
    main: Snippet;
    after?: Snippet;
    tail?: Snippet;
    /** The conversation line, pinned under the scroll (§10.5). */
    conv?: Snippet;
    legend: (kind: PanelRowKind) => ViewLegend;
    /** A command on the row under the cursor; true = handled. */
    oncommand: (cmd: string, row: PanelRow | null, args?: Record<string, unknown>) => boolean;
    /** The body is one row (`row: body`, SPEC-QUADRO-VIVO §11 "Reading
     *  first"): `e` / `Enter` / `i` / `a` on it enter its editor. */
    bodyRow?: boolean;
    /** Keys nobody took (the card sheet closes on Esc, keeps the board out). */
    onunhandled?: (e: KeyboardEvent) => void;
    root?: HTMLElement | null;
    class?: string;
    role?: string;
    today?: string;
  }
  let { testid, label, head, props, propsContext = 'panel', escClosesProps = true, main, after, tail, conv, legend, oncommand, bodyRow = false, onunhandled, root = $bindable(null), class: cls = '', role, today = '' }: Props = $props();

  // The grid opens in place of the line; full screen with the device's
  // `Lateral` preference it takes a right rail (§11.1).
  let width = $state(0);
  const open = $derived(noteProps.isOpen(propsContext));
  const rail = $derived(!!props && open && railed(noteProps.place, { panel: true, zoomed: panel.zoomed, width }));
  export function toggleProps(): void {
    noteProps.toggle(propsContext);
    // Opening lands on the first property; closing back on the line.
    curKey = noteProps.isOpen(propsContext) ? '' : 'action:props-line';
    void tick().then(() => {
      const rows = rowsNow();
      const i = curKey ? rows.findIndex((r) => keyOf(r) === curKey) : rows.findIndex((r) => r.closest('.pd-props, .pd-rail') && r.dataset.prow === 'field');
      if (i >= 0) go(i);
    });
  }

  const ROWS = '[data-prow], .pd-body input[data-task], .pd-body span.md-task[data-task]';
  let at = $state(-1);
  let curKey = '';
  let kind = $state<PanelRowKind>('field');
  const nk = new NavKeymap();
  const ws = maybeWorkspace();
  let prefix = '';
  /** A board key was refused here: the margin notice, 1.2 s. */
  let refused = $state(false);
  /** The refused key was a window move in full screen (no window beside it). */
  let refusedWin = $state(false);
  let refusedAt: ReturnType<typeof setTimeout> | undefined;

  function rowsNow(): HTMLElement[] {
    return root ? [...root.querySelectorAll<HTMLElement>(ROWS)].filter((el) => !el.closest('[data-prow-skip]')) : [];
  }
  function keyOf(el: HTMLElement): string {
    return el.dataset.prow ? `${el.dataset.prow}:${el.dataset.prowId ?? ''}` : `task:${el.dataset.task}`;
  }
  function rowOf(el: HTMLElement): PanelRow {
    return { kind: (el.dataset.prow as PanelRowKind | undefined) ?? 'task', el, task: taskPlaceOf(el), id: el.dataset.prowId ?? '' };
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
  /** The keyboard back on the panel, the cursor on the body row (the
   *  editor's `Esc`, SPEC-QUADRO-VIVO §11 "Reading first"). */
  export function focusBody(): void {
    void tick().then(() => {
      const i = rowsNow().findIndex((r) => r.dataset.prow === 'body');
      if (i >= 0) go(i);
      focus();
    });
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
    const mo = new MutationObserver((recs) => {
      // Typing in the body's editor never repaints the rows.
      if (recs.every((r) => (r.target instanceof Element ? r.target : r.target.parentElement)?.closest('.cm-editor'))) return;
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

  function run(cmd: string, row: PanelRow | null, args?: Record<string, unknown>): boolean {
    if (oncommand(cmd, row, args)) return true;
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
    if (heldOnce(e, 'JK')) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    const row = current();
    let cmd: string | null = null;
    let winMove = false;
    let args: Record<string, unknown> | undefined;
    if (plain && nk.pending == null) {
      // `c` comments from any row but a property (there it stays issue.cycle);
      // J / K jump past the properties / back to the first row; gg / G the ends.
      const pre = prefix;
      prefix = '';
      if (pre === 'g') {
        if (e.key === 'g') cmd = 'cursor.top';
        else if (e.key === 'a') cmd = 'refuse'; // the sprint ruler is the board's
        else {
          // Prefixes belong to the shell (SPEC-NAVEGACAO-PROJETOS §3.1): replay
          // the `g` to it and let this key bubble on (`g b` is the book switcher).
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
          return;
        }
      }
      else if (e.key === 'g') {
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
      const navRow = row?.kind === 'task' || row?.kind === 'comment' || row?.kind === 'body' || row?.kind === 'link' ? row.kind : 'field';
      const docked = !!root?.closest('.side-panel');
      const afterCtrlW = nk.pending === '⌃w';
      const res = nk.feed(e, 'panel', { row: navRow, panel: true, dock: panel.side, zoom: panel.zoomed });
      if (!res) return void onunhandled?.(e);
      if (res.command === 'pending') return;
      // A window move (SPEC-NAVEGACAO-PROJETOS §3.2): spatial in the side
      // panel; anywhere else (the issue full screen) the shell's pane keys.
      const win = (afterCtrlW || e.ctrlKey) && (res.command === 'panel.focus' || res.command === 'pane.focus' || res.command === 'refuse');
      if (win && !docked) return void onunhandled?.(e);
      if (win) {
        winMove = true;
        // The shell armed its own `Ctrl-w` too: this key ends that chord.
        ws?.cmd.paneKeys.reset();
        if (ws) ws.cmd.panePending = false;
        if (res.command === 'panel.focus') cmd = 'panel.toBody';
      }
      cmd ??= res.command;
      args = res.args;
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
        const i = rows.findIndex((r) => !r.closest('.pd-props, .pd-rail'));
        go(i < 0 ? rows.length - 1 : i);
        break;
      }
      case 'issue.props.toggle':
        toggleProps();
        break;
      case 'panel.close':
        // Esc closes the grid first, then leaves full screen, then the panel.
        if (open && escClosesProps && e.key === 'Escape') toggleProps();
        else if (panel.zoomed && e.key === 'Escape') panel.setZoom(false);
        else done = run(cmd, row);
        break;
      case 'panel.toBody':
        // Toward the body it is docked beside (§3.2).
        toBody();
        break;
      case 'pane.focus': {
        // Beyond the panel: the neighbour pane of the pane that owns it.
        const d = paneLetter(args?.dir);
        if (d && ws?.panes.navigate(d)) panel.focused = false;
        break;
      }
      case 'panel.zoom':
        // `Ctrl-w z`: the panel full screen (SPEC-QUADRO-VIVO §11).
        panel.setZoom(!panel.zoomed);
        break;
      case 'refuse':
        // The focused panel owns its keys: a board key shakes here, never acts there.
        refuseShake(root);
        refusedWin = winMove;
        refused = true;
        clearTimeout(refusedAt);
        refusedAt = setTimeout(() => (refused = false), 1200);
        break;
      default:
        done = run(cmd, row, args);
    }
    if (done) {
      e.preventDefault();
      e.stopPropagation();
    } else onunhandled?.(e);
  }

  const lg = $derived(legend(kind));
  $effect(() => {
    void open;
    void tick().then(() => paint());
  });
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex, a11y_click_events_have_key_events -->
<section class="pd {cls}" bind:this={root} bind:clientWidth={width} tabindex="0" {role} aria-label={label} data-testid={testid} data-space-leader {onkeydown} {onclick} use:legendWhileFocused={lg}>
  {@render head()}
  <div class="pd-cols">
    <div class="pd-scroll">
      {#if props}<div class="pd-props" class:open={open && !rail} data-testid="panel-props">{@render props(open && !rail, false)}</div>{/if}
      <div class="pd-body" data-prow={bodyRow ? 'body' : undefined} data-prow-id={bodyRow ? 'body' : undefined}>{@render main()}</div>
      {#if after}{@render after()}{/if}
      {#if tail}{@render tail()}{/if}
    </div>
    {#if rail && props}<aside class="pd-rail" aria-label={tq.panel.props} data-testid="panel-props-rail">{@render props(true, true)}</aside>{/if}
  </div>
  {#if conv}{@render conv()}{/if}
  {#if refused}<p class="pd-refused" role="status" data-testid="panel-refused">{refusedWin ? tq.panel.noWindow : tq.panel.boardKey}</p>{/if}
</section>

<style>
  .pd { display: flex; flex-direction: column; height: 100%; min-height: 0; outline: none; position: relative; font-size: var(--text-sm); color: var(--color-text); }
  .pd-scroll { flex: 1; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 4px 16px 20px; display: flex; flex-direction: column; gap: 14px; }
  /* Full screen: the same document at the reader's measure, centred. */
  :global(.side-panel.zoomed) .pd-scroll { padding-inline: max(16px, calc((100% - var(--md-measure, 72ch)) / 2)); }
  .pd-refused { position: absolute; left: 16px; bottom: 8px; margin: 0; font-size: var(--text-xs); color: var(--ink-3); pointer-events: none; }
  .pd-props { display: grid; gap: 6px; }
  .pd-props:not(:has(*)) { display: none; }
  .pd-body { min-width: 0; }
  .pd-cols { flex: 1; min-height: 0; display: flex; }
  .pd-cols > .pd-scroll { flex: 1; min-width: 0; }
  .pd-rail { flex: none; width: 280px; box-sizing: border-box; overflow: auto; padding: 6px 10px 20px; border-left: 1px solid var(--hairline-soft, var(--hairline)); }
  /* The one row cursor (fields, body tasks, flow, notes, comments). */
  .pd :global(.pd-cur) { border-radius: 6px; background: var(--accent-wash); box-shadow: inset 2px 0 0 var(--accent); }
  .pd-body :global(li.pd-cur) { margin-left: -6px; padding-left: 6px; }
  /* The body row: a quiet bar beside the text, never a wash over it. */
  .pd-body.pd-cur { position: relative; background: none; box-shadow: none; border-radius: 0; }
  .pd-body.pd-cur::before { content: ''; position: absolute; left: -9px; top: 2px; bottom: 2px; width: 2px; border-radius: 1px; background: var(--accent); }
  .pd-body.pd-cur:has(:global([data-testid='panel-body-editor']))::before { display: none; }
</style>
