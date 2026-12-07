<script lang="ts">
  // The floating side panel (SPEC-NAVEGACAO §4): the issue under the
  // board's cursor, beside the board, without leaving it. A rounded card
  // that floats over the layout (it never reflows it), docked right or
  // left, a bottom sheet on narrow screens. Lazy chunk. Esc / q close,
  // Tab moves focus back to the board, Enter opens the issue fullscreen
  // (a navigation: back returns to the board), j / k / e work on its
  // fields (the issue view's own hands).
  import { onMount, tick, type Component } from 'svelte';
  import { panel } from '../lib/panel.svelte.ts';
  import { animate, SPRING, motionAllowed } from '../lib/motion.ts';
  import { maybeWorkspace } from '../views/vault/context.ts';
  import IssuePaneView2 from './projects2/IssuePaneView2.svelte';
  import PanelBodyEditor from './PanelBodyEditor.svelte';
  import tn from '../lib/i18n/catalog/nav.ts';
  import type { NoteViewProps } from '../lib/note-views.ts';

  const ws = maybeWorkspace();
  const item = $derived(panel.item);
  let el = $state<HTMLElement | null>(null);
  let narrow = $state(false);

  // A Kanban card: the board's own card detail, embedded (lazy chunk).
  let CardDetail = $state<Component<any> | null>(null);
  const cardProps = $derived(item?.card ? item.card.props() : null);
  $effect(() => {
    if (item?.card && !CardDetail) void import('./kanban/KanbanCardDetail.svelte').then((m) => (CardDetail = m.default as Component<any>));
  });

  const props = $derived.by((): NoteViewProps | null => {
    const it = item;
    if (!it || it.card) return null;
    return {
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
    };
  });

  /** Enter / o: the issue in the pane, fullscreen. */
  function fullscreen(): void {
    const it = panel.item;
    if (!it || it.card) return;
    panel.close();
    ws?.openIn(it.noteID, 'current');
  }

  $effect(() => {
    if (panel.focused && el) void tick().then(() => el?.querySelector<HTMLElement>('[data-testid="issue2-view"], [data-testid="kanban-card-detail"]')?.focus({ preventScroll: true }));
  });

  /** A card's detail keeps its own keys (it stops them); only its root (no field) answers the panel's. */
  function onCardKey(e: KeyboardEvent): void {
    if (!panel.item?.card || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(e.target as HTMLElement).matches('[data-testid="kanban-card-detail"]')) return;
    if (e.key === 'Tab' && !e.shiftKey) panel.swapFocus();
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
    const upd = () => (narrow = !!mq?.matches);
    upd();
    mq?.addEventListener?.('change', upd);
    // Slides in from its docked edge with a little overshoot (≤ 220 ms).
    if (motionAllowed() && el) {
      const x = panel.dock === 'right' ? 28 : -28;
      animate(el, narrow ? [{ transform: 'translateY(32px)', opacity: 0 }, { transform: 'none', opacity: 1 }] : [{ transform: `translateX(${x}px) scale(0.96)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 220, SPRING.bouncy.easing);
    }
    return () => mq?.removeEventListener?.('change', upd);
  });

  // Resize by dragging the inner edge; remembered per device.
  function drag(e: PointerEvent): void {
    if (narrow) return;
    e.preventDefault();
    const move = (m: PointerEvent) => panel.setWidth(panel.dock === 'right' ? window.innerWidth - m.clientX - 12 : m.clientX - 12);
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

{#if props || cardProps}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <aside
    bind:this={el}
    class="side-panel"
    class:left={panel.dock === 'left'}
    class:sheet={narrow}
    class:focused={panel.focused}
    style={!narrow && panel.width ? `width: ${panel.width}px` : undefined}
    data-testid="side-panel"
    data-hint-layer
    aria-label={tn.panel.label}
    onkeydown={onkey}
    onkeydowncapture={onCardKey}
    onfocusin={() => (panel.focused = true)}
  >
    {#if !narrow}<div class="grip" role="separator" aria-orientation="vertical" onpointerdown={drag}></div>{/if}
    <header class="ph">
      <span class="ph-t">{tn.panel.label}</span>
      <span class="ph-sp"></span>
      {#if !narrow}
        <button type="button" class="ui-btn ghost sm icon" onclick={flipSide} aria-label={tn.panel.flip} title={tn.panel.flip} data-testid="panel-flip">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 5.5h10M10.5 3 13 5.5 10.5 8M13 10.5H3M5.5 8 3 10.5 5.5 13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      {/if}
      {#if props}<button type="button" class="ui-btn ghost sm icon" onclick={fullscreen} aria-label={tn.panel.openFull} title={tn.panel.openFull} data-testid="panel-full">
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5 7 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>{/if}
      <button type="button" class="ui-btn ghost sm icon" onclick={() => panel.close()} aria-label={tn.panel.close} title={tn.panel.close} data-testid="panel-close">
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      </button>
    </header>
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
  .ph { flex: none; display: flex; align-items: center; gap: 2px; padding: 4px 6px 4px 12px; border-bottom: 1px solid var(--hairline-soft); }
  .ph-t { font-size: var(--text-xs); text-transform: uppercase; letter-spacing: var(--tracking-caps); color: var(--ink-3); }
  .ph-sp { flex: 1; }
  .pb { flex: 1; min-height: 0; overflow: auto; }
  .pb :global(.ip) { height: auto; }
</style>
