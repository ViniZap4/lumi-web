<script lang="ts">
  // The floating side panel (SPEC-NAVEGACAO §4): the issue under the
  // board's cursor, beside the board, without leaving it. A rounded card
  // that floats over the layout (it never reflows it), docked right or
  // left, a bottom sheet on narrow screens. Lazy chunk. Esc / q close,
  // Tab moves focus back to the board, Enter opens the issue in the pane
  // (a navigation: back returns to the board), j / k / e work on its
  // fields (the issue view's own hands). `Ctrl-w z` / the expand button
  // grow it to the window's content area as the note (SPEC-QUADRO-VIVO
  // §11, LUMI-291); Esc leaves full screen first. A note-board card that is
  // only a link / embed of a note shows that note (LUMI-235).
  import { onMount, tick, type Component } from 'svelte';
  import { panel } from '../lib/panel.svelte.ts';
  import { exitGhost, motionAllowed, springIn } from '../lib/motion.ts';
  import { maybeWorkspace } from '../views/vault/context.ts';
  import IssuePaneView2 from './projects2/IssuePaneView2.svelte';
  import PanelBodyEditor from './PanelBodyEditor.svelte';
  import tn from '../lib/i18n/catalog/nav.ts';
  import tq from '../lib/i18n/catalog/quadro.ts';
  import { linkOnlyTarget, resolveLinkOnly } from '../lib/panel-body.ts';
  import type { NoteViewProps } from '../lib/note-views.ts';

  const ws = maybeWorkspace();
  const item = $derived(panel.item);
  let el = $state<HTMLElement | null>(null);
  let narrow = $state(false);

  /** LUMI-235: a card that is only a link / embed of a note → that note. */
  const linked = $derived.by((): { id: string; path: string; title: string } | null => {
    const it = item;
    if (!it?.card) return null;
    const c = it.card.props();
    const l = c ? linkOnlyTarget(String(c.text ?? '')) : null;
    if (!c || !l) return null;
    const notes = (c.bookNotes as { id: string; path: string; title?: string | null }[] | null) ?? [];
    const n = resolveLinkOnly(notes, l, String(c.boardPath ?? ''));
    return n ? { id: n.id, path: n.path, title: n.title || (n.path.split('/').pop() ?? '').replace(/\.md$/, '') } : null;
  });

  // A Kanban card: the board's own card detail, embedded (lazy chunk).
  let CardDetail = $state<Component<any> | null>(null);
  const cardProps = $derived.by(() => {
    const c = item?.card && !linked ? item.card.props() : null;
    return c ? { ...c, controls: ctl } : null;
  });
  $effect(() => {
    if (item?.card && !CardDetail) void import('./kanban/KanbanCardDetail.svelte').then((m) => (CardDetail = m.default as Component<any>));
  });

  const props = $derived.by((): NoteViewProps | null => {
    const it0 = item;
    if (!it0) return null;
    if (it0.card && !linked) return null;
    const it = it0.card && linked ? { ...it0, noteID: linked.id, path: linked.path, title: linked.title } : it0;
    return {
      panelKicker: it0.card ? tq.panel.kickerLinked : undefined,
      view: 'issue',
      vaultID: it.vault,
      noteID: it.noteID,
      notePath: it.path,
      body: '',
      title: it.title,
      active: panel.focused,
      openLink: (href, where) => ws?.followLink(href, where, it.path),
      acquireSession: async () => 'panel',
      releaseSession: () => {},
      opennote: (id, split) => ws?.openIn(id, split ? 'vsplit' : 'current'),
      onlink: (href, e) => ws?.followLink(href, e.ctrlKey || e.metaKey ? 'vsplit' : 'current', it.path),
      onsource: () => void panel.bodyEdit++,
      bodyEditor: PanelBodyEditor,
      paneControls: ctl,
    };
  });

  /** Enter / o: the issue in the pane, fullscreen. */
  function fullscreen(): void {
    const it = panel.item;
    const id = it?.card ? linked?.id : it?.noteID;
    if (!it || !id) return;
    panel.close();
    ws?.openIn(id, 'current');
  }
  function zoom(): void {
    panel.setZoom(!panel.zoomed);
  }

  $effect(() => {
    if (panel.focused && el) void tick().then(() => el?.querySelector<HTMLElement>('[data-testid="issue2-view"], [data-testid="kanban-card-detail"]')?.focus({ preventScroll: true }));
  });

  /** A card's detail keeps its own keys (it stops them); only its root (no field) answers the panel's. */
  function onCardKey(e: KeyboardEvent): void {
    if (!panel.item?.card || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(e.target as HTMLElement).matches('[data-testid="kanban-card-detail"]')) return;
    if (e.key === 'Tab') panel.swapFocus();
    else if (e.key === 'Escape' && panel.zoomed) panel.setZoom(false);
    else if (e.key === 'q') panel.close();
    else if (e.key === 'f' || e.key === 'F') ws?.cmd.openHints(null, e.key === 'F');
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function onkey(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    const inField = (e.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"], [role="dialog"], [role="listbox"]');
    if (inField) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'Escape':
        if (panel.zoomed) panel.setZoom(false);
        else panel.close();
        break;
      case 'q':
        panel.close();
        break;
      case 'Tab':
        panel.swapFocus();
        break;
      case 'Enter':
      case 'o':
        fullscreen();
        break;
      case 'f':
      case 'F':
        ws?.cmd.openHints(null, e.key === 'F');
        break;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  }

  onMount(() => {
    const mq = window.matchMedia?.('(max-width: 640px)');
    const upd = () => (narrow = panel.sheet = !!mq?.matches);
    upd();
    mq?.addEventListener?.('change', upd);
    // Slides in from its docked edge on the glide spring while boards inset
    // their viewport on the same spring (SPEC-QUADRO-VIVO §13, LUMI-250).
    if (motionAllowed() && el) {
      const w = el.offsetWidth || 360;
      springIn(el, narrow ? { y: 48, opacity: 0 } : { x: (panel.dock === 'right' ? 1 : -1) * Math.min(w + 24, 420), opacity: 0.4 }, { spring: 'glide', absolute: true });
    }
    const ro = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(() => (panel.shownWidth = el?.offsetWidth ?? 0)) : null;
    if (el) {
      ro?.observe(el);
      panel.shownWidth = el.offsetWidth;
    }
    const dock = panel.dock;
    return () => {
      mq?.removeEventListener?.('change', upd);
      ro?.disconnect();
      panel.sheet = false;
      panel.shownWidth = 0;
      // Closing reverses faster (an exit, ≤ 140 ms).
      if (motionAllowed() && el) exitGhost(el, narrow ? { y: 32, opacity: 0 } : { x: (dock === 'right' ? 1 : -1) * 40, opacity: 0 }, { spring: 'snappy' });
    };
  });

  // The panel belongs to its pane (SPEC-NAVEGACAO-PROJETOS §3.2): in a split
  // layout it docks inside the pane that owns the view, so the pane beside
  // stays a window of its own (`Ctrl-w l` from the panel reaches it).
  let pane = $state<{ left: number; right: number; width: number } | null>(null);
  $effect(() => {
    void panel.item;
    const leaf = panel.source?.host?.()?.closest<HTMLElement>('[data-leaf]') ?? null;
    if (!leaf || typeof ResizeObserver === 'undefined') return void (pane = null);
    const measure = () => {
      const r = leaf.getBoundingClientRect();
      // One pane across the window: the window's edges, as before.
      pane = r.width > 0 && r.width < window.innerWidth - 48 ? { left: r.left, right: window.innerWidth - r.right, width: r.width } : null;
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(leaf);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  });
  const frame = $derived.by((): string | undefined => {
    if (narrow) return undefined;
    const parts: string[] = [];
    // Full screen covers the window: there is no window beside it (`Ctrl-w h/l` refuse).
    if (pane && !panel.zoomed) {
      parts.push(panel.dock === 'left' ? `left: ${pane.left + 12}px` : `right: ${pane.right + 12}px`);
      parts.push(`max-width: ${Math.max(0, pane.width - 24)}px`);
    }
    if (panel.width && !panel.zoomed) parts.push(`width: ${panel.width}px`);
    return parts.length ? parts.join('; ') : undefined;
  });

  // Resize by dragging the inner edge; remembered per device.
  function drag(e: PointerEvent): void {
    if (narrow) return;
    e.preventDefault();
    const move = (m: PointerEvent) => panel.setWidth(panel.dock === 'right' ? window.innerWidth - (pane?.right ?? 0) - m.clientX - 12 : m.clientX - (pane?.left ?? 0) - 12);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  function flipSide(): void {
    panel.setDock(panel.dock === 'right' ? 'left' : 'right');
  }
</script>

{#snippet ctl()}
  {#if !narrow}
    <button type="button" class="ui-btn ghost sm icon" onclick={zoom} aria-label={panel.zoomed ? tq.panel.unzoom : tq.panel.zoom} title={panel.zoomed ? tq.panel.unzoom : tq.panel.zoom} aria-pressed={panel.zoomed} data-testid="panel-zoom">
      {#if panel.zoomed}<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M13.5 2.5 9.5 6.5M9.5 3v3.5H13M2.5 13.5l4-4M6.5 13V9.5H3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      {:else}<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5 7 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>{/if}
    </button>
  {/if}
  {#if props}<button type="button" class="ui-btn ghost sm icon" onclick={fullscreen} aria-label={tn.panel.openFull} title={tn.panel.openFull} data-testid="panel-full">
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M7 3H3.5a1 1 0 0 0-1 1v8.5a1 1 0 0 0 1 1H12a1 1 0 0 0 1-1V9M9.5 2.5h4v4M13.5 2.5 8 8" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </button>{/if}
  {#if !narrow}
    <button type="button" class="ui-btn ghost sm icon" onclick={flipSide} aria-label={tn.panel.flip} title={tn.panel.flip} data-testid="panel-flip">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 5.5h10M10.5 3 13 5.5 10.5 8M13 10.5H3M5.5 8 3 10.5 5.5 13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
  {/if}
  <button type="button" class="ui-btn ghost sm icon" onclick={() => panel.close()} aria-label={tn.panel.close} title={tn.panel.close} data-testid="panel-close">
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
  </button>
{/snippet}

{#if props || cardProps}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <aside
    bind:this={el}
    class="side-panel"
    class:left={panel.dock === 'left'}
    class:sheet={narrow}
    class:focused={panel.focused}
    class:zoomed={panel.zoomed && !narrow}
    style={frame}
    data-testid="side-panel"
    data-hint-layer
    aria-label={tn.panel.label}
    onkeydown={onkey}
    onkeydowncapture={onCardKey}
    onfocusin={() => (panel.focused = true)}
  >
    {#if !narrow && !panel.zoomed}<div class="grip" role="separator" aria-orientation="vertical" onpointerdown={drag}></div>{/if}
    <div class="pb">
      {#if props}
        {#key props.noteID}
          <IssuePaneView2 {...props} />
        {/key}
      {:else if cardProps && CardDetail}
        <CardDetail {...cardProps} />
      {/if}
    </div>
  </aside>
{/if}

<style>
  .side-panel {
    position: fixed;
    z-index: 260;
    top: calc(var(--topbar-h, 38px) + 8px);
    bottom: calc(var(--bar-h, 28px) + 8px);
    right: 12px;
    width: clamp(360px, 38vw, 560px);
    display: flex;
    flex-direction: column;
    border: 1px solid var(--hairline);
    border-radius: 12px;
    background: var(--surface-1, var(--surface-0));
    box-shadow: 0 18px 48px -16px rgb(var(--shadow-rgb) / 0.45), 0 2px 8px rgb(var(--shadow-rgb) / 0.18);
    overflow: hidden;
  }
  .side-panel.left { right: auto; left: 12px; }
  /* Full screen (§11): the frame grows from its docked edge to the window's
     content area on the glide spring; the board does not reflow under it. */
  .side-panel { transition: width var(--spring-glide-ms, 240ms) var(--spring-glide, ease); }
  .side-panel.zoomed { width: calc(100vw - 24px); }
  .side-panel.zoomed.left { left: 12px; }
  :global([data-motion='reduce']) .side-panel { transition: none; }
  @media (prefers-reduced-motion: reduce) { .side-panel { transition: none; } }
  .side-panel.focused { border-color: color-mix(in oklch, var(--accent) 55%, var(--hairline)); }
  .side-panel.sheet {
    top: auto;
    left: 0;
    right: 0;
    bottom: 0;
    width: auto;
    height: 60vh;
    border-radius: 14px 14px 0 0;
  }
  .grip { position: absolute; top: 0; bottom: 0; left: -3px; width: 7px; cursor: col-resize; z-index: 2; }
  .side-panel.left .grip { left: auto; right: -3px; }
  .pb { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
  .pb > :global(*) { flex: 1; min-height: 0; }
  .pb :global(.ip) { height: auto; }
</style>
