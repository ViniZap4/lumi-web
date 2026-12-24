<script lang="ts">
  // Rendered markdown (reader, split preview, read-only previews).
  // Blocks are keyed by their source, so an edit re-renders only the
  // blocks that changed; changed blocks fade in (GPU: opacity only).
  // Every block carries `data-line` for the split preview's scroll
  // sync. All HTML here is DOMPurify output (lib/markdown.ts); the
  // interactive bits (copy, task toggles, zoom) are added by
  // lib/rendered-enhance.ts, never by note content.
  import { tick, untrack } from 'svelte';
  import type { MdBlock, TaskPlace } from '../lib/markdown.ts';
  import { enhanceRendered, codeTextFor, taskPlaceOf } from '../lib/rendered-enhance.ts';
  import { enhanceEmbeds } from '../lib/embed-tools.ts';
  import type { ParamPatch } from '../lib/embed-edit.ts';
  import { loadRemoteImage } from '../lib/remote-images.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { riseBlocks } from '../lib/motion-actions.ts';
  import type { TableEditRequest } from '../lib/table-reader.ts';
  import { getTranscludeHost } from '../lib/transclusion/host.svelte.ts';
  import type { TNote } from '../lib/transclusion/transclude.ts';
  import { toasts } from '../lib/toasts.svelte.ts';
  import tl from '../lib/i18n/catalog/links.ts';
  import te from '../lib/i18n/catalog/editor.ts';
  import tn from '../lib/i18n/catalog/notes.ts';
  import tc from '../lib/i18n/catalog/common.ts';
  import { ambiguousTitle } from '../lib/link-ambiguous.ts';
  import { refreshDateChips, watchDocumentChips } from '../lib/date-chips.ts';
  import { noteMarkerFocus } from '../lib/focused-marker.ts';
  import { delegateLongPress, renderedMarkerState } from '../lib/status-gestures.ts';
  import type { StatusChange } from '../lib/task-status-edit.ts';
  import type { StatusSet } from '@lumi/lfm/status';

  interface Props {
    blocks: readonly MdBlock[];
    /** Change the task drawn at `at`: a click advances its status
     *  (no `change`), the status picker passes a status / modifier
     *  (SPEC-PROJECTS §2.3). Absent → read-only. */
    ontoggletask?: (at: TaskPlace, change?: StatusChange) => void;
    /** `Space t r` on a focused marker (SPEC-QUADRO-VIVO §9.3): the
     *  recurrence editor for the task drawn at `at`. Absent → read-only. */
    ontaskrecurrence?: (at: TaskPlace, box: HTMLElement) => void;
    /** Resize / align the `occurrence`-th embed whose source is `raw`
     *  (LFM 1.1 §3.14). Absent → no embed toolbar (read-only). */
    onembededit?: (raw: string, occurrence: number, patch: ParamPatch) => void;
    /** Open an in-app note link / external link (reader routing). */
    onlink?: (href: string, e: MouseEvent) => void;
    /** Fade blocks that changed since the last render. */
    animateUpdates?: boolean;
    element?: HTMLElement | null;
    /** Called after the DOM reflects new blocks (scroll sync remeasure). */
    onrendered?: () => void;
    /** Motion v2: when a different note arrives, its blocks rise in
     *  (staggered 26 ms, ≤ 240 ms in total). Edits never trigger it. */
    rise?: boolean;
    /** Edit tables on the grid (absent → read-only). `source` is the
     *  markdown the blocks were rendered from. */
    ontableedit?: (req: TableEditRequest) => void;
    source?: string;
    /** The note rendered here (same-note `![[#h]]`, copy-link). Absent:
     *  the nearest `[data-note-path]` ancestor names it. */
    self?: TNote | null;
    /** The status registry the blocks were rendered with (a cross-book
     *  pane's book, SPEC-PARTE2 §3.1). Absent: the open book's. */
    statusSet?: StatusSet | null;
    /** The floating panel: note embeds are compact (one linked line and a
     *  two-line excerpt, expandable; SPEC-QUADRO-VIVO §11). */
    compactEmbeds?: boolean;
  }
  let { blocks, ontoggletask, ontaskrecurrence, onembededit, onlink, animateUpdates = false, element = $bindable(null), onrendered, rise = true, ontableedit, source = '', self = null, statusSet = null, compactEmbeds = false }: Props = $props();

  // ---- transclusion (SPEC-LFM 1.2 §3.16; lazy chunk) ----------------------
  const tx = getTranscludeHost();
  let txMod: Promise<typeof import('../lib/transclusion/transclude.ts')> | null = null;

  function selfNote(): TNote | null {
    if (self) return self;
    const path = element?.closest<HTMLElement>('[data-note-path]')?.dataset.notePath;
    return path && tx ? tx.resolve(path, null) : null;
  }

  /** Ambiguous wikilinks (links contract §1): a quiet dotted underline
   *  and a tooltip; the hover card says which note was picked. */
  function markAmbiguous(root: HTMLElement): void {
    if (!tx?.candidates) return;
    const links = root.querySelectorAll<HTMLElement>('a.md-wikilink[data-wiki]');
    if (!links.length) return;
    const from = selfNote();
    for (const a of links) {
      const n = tx.candidates(a.dataset.wiki ?? '', from);
      if (n > 1) {
        a.classList.add('md-link-ambiguous');
        a.title = ambiguousTitle(n);
      } else if (a.classList.contains('md-link-ambiguous')) {
        a.classList.remove('md-link-ambiguous');
        a.removeAttribute('title');
      }
    }
  }

  function runTransclusion(): void {
    if (!tx || !element || !element.querySelector('.md-embed-note[data-wiki]')) return;
    const root = element;
    txMod ??= import('../lib/transclusion/transclude.ts');
    void txMod.then((m) => m.transclude(root, tx, selfNote(), { compact: compactEmbeds, enhance: (el) => enhanceRendered(el, { canToggle: false }) }))
      .then(() => {
        linkKind?.decorateHostLinks(root, tx, selfNote());
        untrack(() => onrendered?.());
      });
  }

  /** `#` beside a heading: copy its link in the "Formato dos links"
   *  (Alt: the full-path `![[…]]`). */
  function copyHeadingLink(h: HTMLElement, embed: boolean): boolean {
    const note = selfNote();
    if (!note?.path || !tx?.copyLink) return false;
    void Promise.resolve(tx.copyLink(note, headingTitle(h), embed)).then((link) => {
      if (!link) return;
      void navigator.clipboard?.writeText(link).then(
        () => toasts.push(tl.copied, 'info'),
        () => toasts.push(tl.clipboardUnavailable, 'warn'),
      );
    });
    return true;
  }

  function headingTitle(h: HTMLElement): string {
    const copy = h.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.md-anchor').forEach((a) => a.remove());
    return (copy.textContent ?? '').trim().replace(/[[\]|#^]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // ---- table grid (lazy: lib/table-grid.ts + the planner) ----------------
  type GridMod = typeof import('../lib/table-grid.ts');
  type ReaderMod = typeof import('../lib/table-reader.ts');
  let gridMods: Promise<[GridMod, ReaderMod]> | null = null;
  let gridBlockLine: number | null = null;
  const loadGrid = () => (gridMods ??= Promise.all([import('../lib/table-grid.ts'), import('../lib/table-reader.ts')]));

  /** The grid over the table block at `line` (null: not a top-level
   *  table, or the rendered shape differs from the source). */
  function attachGrid(m: [GridMod, ReaderMod], block: HTMLElement): InstanceType<GridMod['TableGrid']> | null {
    const [g, r] = m;
    const existing = g.gridOf(block);
    if (existing) return existing;
    const line = Number(block.dataset.line);
    const table = block.querySelector<HTMLTableElement>(':scope > .md-table > table');
    if (!table || !Number.isFinite(line)) return null;
    const host = {
      live: false,
      current: () => {
        const t = r.locateTable(source, line);
        return t ? { text: source, table: t } : null;
      },
      run: (plan: (text: string, t: import('../lib/table-ops.ts').TableModel) => import('../lib/table-ops.ts').TablePlan | null) => {
        const t = r.locateTable(source, line);
        if (!t || !ontableedit) return false;
        const p = plan(source, t);
        if (!p || !p.edits.length) return false;
        gridBlockLine = line;
        ontableedit({ line, hint: source.slice(t.from, t.to), plan, edits: p.edits });
        return true;
      },
      leave: () => {
        (block.closest('[tabindex]') as HTMLElement | null)?.focus({ preventScroll: true });
      },
    };
    const cur = host.current();
    if (!cur || !g.gridMatches(table, cur.table)) return null;
    return new g.TableGrid(block, host);
  }

  async function editCell(cell: HTMLTableCellElement): Promise<void> {
    const block = cell.closest<HTMLElement>('.md-b');
    if (!block || !ontableedit) return;
    const m = await loadGrid();
    const grid = attachGrid(m, block);
    const tr = cell.parentElement as HTMLTableRowElement;
    grid?.activate(tr.rowIndex, cell.cellIndex);
  }

  /** After a render: re-open the cell a Tab / Enter moved to. */
  async function reattachGrid(): Promise<void> {
    if (gridBlockLine === null || !gridMods || !element) return;
    const m = await gridMods;
    const pending = m[0].takePendingActivation();
    const line = gridBlockLine;
    gridBlockLine = null;
    if (!pending) return;
    const block = element.querySelector<HTMLElement>(`:scope > .md-b[data-line="${line}"]`);
    if (!block) return;
    attachGrid(m, block)?.activate(pending.row, pending.col, pending.caret);
  }

  // Internal link kind icons (SPEC-CORES-TIPOS §8): after each render,
  // when the kind index learns a kind, or when the settings change. The
  // decorator is a lazy chunk (kind rules stay off the startup path);
  // icons appear once it lands.
  let linkKind = $state.raw<typeof import('../lib/link-kind.ts') | null>(null);
  $effect(() => {
    if (!linkKind && tx) void import('../lib/link-kind.ts').then((m) => (linkKind = m));
  });
  $effect(() => {
    void blocks;
    void tx?.version;
    const lk = linkKind;
    if (!lk) return;
    lk.trackLinkKinds();
    void tick().then(() => {
      if (element && tx) lk.decorateHostLinks(element, tx, selfNote());
    });
  });

  let zoom = $state<{ src: string; alt: string } | null>(null);
  let zoomReturn: HTMLElement | null = null;
  let zoomClose = $state<HTMLButtonElement | null>(null);
  let prevKeys = new Set<string>();

  $effect(() => {
    const bs = blocks;
    const canToggle = !!ontoggletask;
    void tx?.version;
    void tick().then(() => {
      if (!element) return;
      enhanceRendered(element, { canToggle, blocks: bs });
      markAmbiguous(element);
      // Overdue chips: re-marked here (a cached render from yesterday) and
      // at the next midnight for the whole document (one timer).
      if (element.querySelector('.md-date')) {
        refreshDateChips(element);
        watchDocumentChips();
      }
      runTransclusion();
      const edit = untrack(() => onembededit);
      if (edit) enhanceEmbeds(element, (raw, occ, patch) => edit(raw, occ, patch));
      if (animateUpdates && prevKeys.size && motionAllowed()) {
        const els = element.querySelectorAll<HTMLElement>(':scope > .md-b');
        bs.forEach((b, i) => {
          if (!prevKeys.has(b.key)) els[i]?.animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
        });
      }
      if (rise && bs.length) {
        const shared = bs.reduce((n, b) => n + (prevKeys.has(b.key) ? 1 : 0), 0);
        if (shared / bs.length < 0.3) riseBlocks(element);
      }
      prevKeys = new Set(bs.map((b) => b.key));
      untrack(() => onrendered?.());
      void untrack(() => reattachGrid());
    });
  });

  function onclick(e: MouseEvent): void {
    const t = e.target as HTMLElement | null;
    if (!t) return;
    const copy = t.closest<HTMLButtonElement>('button[data-action="copy-code"]');
    if (copy) {
      e.preventDefault();
      void navigator.clipboard?.writeText(codeTextFor(copy)).then(
        () => flashButton(copy, te.mermaid.copied),
        () => flashButton(copy, te.mermaid.failed),
      );
      return;
    }
    const wrap = t.closest<HTMLButtonElement>('button[data-action="wrap-code"]');
    if (wrap) {
      e.preventDefault();
      const block = wrap.closest('.md-code');
      const on = !block?.classList.contains('wrap');
      block?.classList.toggle('wrap', on);
      wrap.setAttribute('aria-pressed', String(on));
      return;
    }
    const remote = t.closest<HTMLElement>('.md-remote-img[data-remote-src]');
    if (remote) {
      // Click-to-load remote image (lib/remote-images.ts, WP0.6).
      e.preventDefault();
      void loadRemoteImage(remote);
      return;
    }
    const box = t.closest<HTMLInputElement>('input[data-task], span.md-task[data-task]');
    if (box) {
      // The box shows what the source says: a change draws it again, and
      // one that was refused leaves it as it is.
      e.preventDefault();
      const at = taskPlaceOf(box);
      if (!ontoggletask || !at) return;
      if (box.tagName === 'SPAN') {
        // A NON_TASK bullet: a click opens the picker (it has no cycle).
        void pickStatus(box, e.clientX, e.clientY);
        return;
      }
      ontoggletask(at);
      return;
    }
    const cell = ontableedit ? t.closest<HTMLTableCellElement>('.md-b > .md-table > table th, .md-b > .md-table > table td') : null;
    if (cell && !t.closest('a[href], input, button, .md-grid-menu')) {
      // A drag selected text of the cell: to copy, not to edit.
      if (window.getSelection()?.isCollapsed === false) return;
      e.preventDefault();
      void editCell(cell);
      return;
    }
    const img = t.closest<HTMLImageElement>('img[data-zoom]');
    if (img) {
      e.preventDefault();
      openZoom(img);
      return;
    }
    const wl = t.closest<HTMLElement>('[data-wiki-link]');
    if (wl) {
      // Wikilinks and transclusion headers / chips route as `[[…]]`.
      e.preventDefault();
      onlink?.(`[[${wl.dataset.wikiLink ?? ''}]]`, e);
      return;
    }
    const anchor = t.closest<HTMLElement>('.md-h > a.md-anchor');
    if (anchor && copyHeadingLink(anchor.parentElement as HTMLElement, e.altKey)) {
      e.preventDefault();
      return;
    }
    const a = t.closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      // In-note anchors (headings, footnotes): scroll inside the pane,
      // never touch the app URL.
      e.preventDefault();
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // keep as written
      }
      const target = element?.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
      if (target) target.scrollIntoView({ block: 'start', behavior: motionAllowed() ? 'smooth' : 'auto' });
      else if (element && id) void import('../lib/transclusion/reveal.ts').then((m) => m.revealInRendered(element, id));
      return;
    }
    onlink?.(href, e);
  }

  /** The status picker for the marker `box` (right-click, long-press,
   *  a bullet's click, `s` on a focused marker). */
  async function pickStatus(box: HTMLElement, x: number, y: number): Promise<void> {
    const fn = ontoggletask;
    const at = taskPlaceOf(box); // now: it is the task the picker was opened on
    if (!fn || !at) return;
    const [{ openStatusPicker }, { renderTaskStatuses }] = await Promise.all([import('../lib/status-picker.ts'), import('../lib/markdown.ts')]);
    const change = await openStatusPicker({ x, y, set: statusSet ?? renderTaskStatuses(), current: renderedMarkerState(box), returnFocus: box });
    if (change) fn(at, change);
  }

  function oncontextmenu(e: MouseEvent): void {
    const box = (e.target as HTMLElement | null)?.closest<HTMLElement>('input[data-task], span.md-task[data-task]');
    if (!box || !ontoggletask) return;
    e.preventDefault();
    e.stopPropagation();
    void pickStatus(box, e.clientX, e.clientY);
  }

  $effect(() => {
    const el = element;
    if (!el) return;
    return delegateLongPress(el, 'input[data-task], span.md-task[data-task]', (box, x, y) => void pickStatus(box, x, y));
  });

  /** `X` on a focused marker: cancel it, or reopen a cancelled one (§9.2). */
  async function cancelMarker(box: HTMLElement): Promise<void> {
    const fn = ontoggletask;
    const at = taskPlaceOf(box);
    if (!fn || !at) return;
    const { renderTaskStatuses } = await import('../lib/markdown.ts');
    const set = statusSet ?? renderTaskStatuses();
    const cur = renderedMarkerState(box).symbol;
    const symbol = set.of(cur).type === 'CANCELLED' ? (set.list.find((x) => x.type === 'TODO')?.symbol ?? ' ') : (set.list.find((x) => x.type === 'CANCELLED')?.symbol ?? '-');
    fn(at, { symbol });
  }

  // `Space t r` from the shell's leader reaches the focused (or last
  // focused) marker as a DOM event (views/vault/templates-actions.ts).
  $effect(() => {
    const el = element;
    if (!el) return;
    const on = (e: Event) => {
      const box = (e.target as HTMLElement | null)?.closest<HTMLElement>('input[data-task], span.md-task[data-task]');
      const at = box && taskPlaceOf(box);
      if (!at || !ontaskrecurrence) return;
      e.stopPropagation();
      ontaskrecurrence(at, box);
    };
    const fin = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.matches?.('input[data-task], span.md-task[data-task]')) noteMarkerFocus(t);
    };
    el.addEventListener('lumi:task-recurrence', on);
    el.addEventListener('focusin', fin);
    return () => {
      el.removeEventListener('lumi:task-recurrence', on);
      el.removeEventListener('focusin', fin);
    };
  });

  let gAt = -Infinity;
  function onkeydown(e: KeyboardEvent): void {
    const t = e.target as HTMLElement | null;
    // A task's keys count once; the reader's go on around it.
    if (e.repeat && ['Enter', ' ', 'X', 'S'].includes(e.key) && t?.matches?.('[data-task], .md-remote-img')) return void (e.key === ' ' && t.matches('input') || e.preventDefault());
    if ((e.key === 'Enter' && t?.matches?.('input[data-task]')) || ((e.key === 'Enter' || e.key === ' ') && t?.matches?.('span.md-task[data-task]'))) {
      e.preventDefault();
      t!.click();
    }
    // gS on a focused marker opens the status picker (SPEC-KEYMAP §4.3;
    // `g s` stays sync.details).
    const onMarker = !!t?.matches?.('input[data-task], span.md-task[data-task]');
    if (t && e.key === 'X' && onMarker && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      void cancelMarker(t);
      return;
    }
    if (e.key === 'g' && onMarker && !e.metaKey && !e.ctrlKey) gAt = e.timeStamp;
    else if (t && e.key === 'S' && onMarker && !e.metaKey && !e.ctrlKey && e.timeStamp - gAt < 800) {
      gAt = -Infinity;
      e.preventDefault();
      e.stopPropagation();
      const r = t.getBoundingClientRect();
      void pickStatus(t, r.left, r.bottom + 4);
    }
    if ((e.key === 'Enter' || e.key === ' ') && t?.matches?.('.md-remote-img[data-remote-src]')) {
      e.preventDefault();
      void loadRemoteImage(t);
    }
  }

  function flashButton(b: HTMLButtonElement, text: string): void {
    b.textContent = text;
    b.classList.add('done');
    setTimeout(() => {
      b.textContent = te.md.copy;
      b.classList.remove('done');
    }, 1200);
  }

  async function openZoom(img: HTMLImageElement): Promise<void> {
    zoomReturn = (document.activeElement as HTMLElement | null) ?? null;
    zoom = { src: img.currentSrc || img.src, alt: img.alt };
    await tick();
    zoomClose?.focus();
  }
  function closeZoom(): void {
    zoom = null;
    zoomReturn?.focus?.({ preventScroll: true });
    zoomReturn = null;
  }
  function onZoomKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' || e.key === 'q') {
      e.preventDefault();
      e.stopPropagation();
      closeZoom();
    }
  }
</script>

<!-- Clicks route links/tasks/copy; keyboard reaches the same targets
     as real links, checkboxes and buttons. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="md-body" bind:this={element} {onclick} {onkeydown} {oncontextmenu} data-testid="md-body">
  {#each blocks as b (b.key)}
    <div class="md-b" data-line={b.line}>{@html b.html}</div>
  {/each}
</div>

{#if zoom}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="ui-scrim md-zoom" onclick={closeZoom} onkeydown={onZoomKey} role="dialog" aria-modal="true" aria-label={tn.image} tabindex="-1">
    <img src={zoom.src} alt={zoom.alt} />
    <button class="ui-btn sm md-zoom-close" type="button" bind:this={zoomClose} onclick={closeZoom}>{tc.action.close} <kbd>Esc</kbd></button>
  </div>
{/if}

<style>
  .md-zoom { align-items: center; padding: var(--sp-6); cursor: zoom-out; }
  .md-zoom img {
    max-width: min(96vw, 1600px);
    max-height: 86vh;
    border-radius: var(--radius);
    box-shadow: var(--shadow-pop);
    animation: ui-rise 160ms var(--ease);
  }
  .md-zoom-close { position: fixed; top: var(--sp-4); right: var(--sp-4); background: var(--color-background); }
</style>
