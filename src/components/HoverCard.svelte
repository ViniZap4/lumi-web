<script lang="ts">
  // Hover link preview card (SPEC-PARTE2 §4; batch-1202 DESIGN "Link
  // hover card"). Note links show the note rendered through the shared
  // sanitizer (marked + DOMPurify, lib/markdown.ts) in compact prose:
  // the first ~40 lines, or, for a heading / block link, the note up to
  // ~400 lines scrolled to that fragment with a soft flash (the bare
  // fragment beyond that). External links show a URL card, never fetched.
  //
  // Interactive: it scrolls, links inside follow through the workspace
  // router (⌘/Ctrl-click: split), header actions "abrir" / "abrir ao
  // lado". `K` focuses it: j/k scroll, d/u half a page, Enter opens,
  // Ctrl-w f (or v) vertical split, Ctrl-w F (or s) horizontal, Esc/q close.
  import { onDestroy, tick, untrack } from 'svelte';
  import { notes } from '../lib/notes.svelte.ts';
  import { taskStatuses } from '../lib/task-statuses.svelte.ts';
  import { setTranscludeHost } from '../lib/transclusion/host.svelte.ts';
  import { crossBookTranscludeHost } from '../lib/transclusion/cross-book-host.ts';
  import { loadNote, peekNote } from '../lib/note-content.ts';
  import { previewExcerpt, stripFrontmatter, type HoverTarget } from '../lib/hover-preview.ts';
  import { fragment } from '../lib/transclusion/fragment.ts';
  import { findTarget } from '../lib/transclusion/reveal.ts';
  import { renderBlocks } from '../lib/markdown.ts';
  import { urlCard, type OpenWhere } from '../lib/link-open.ts';
  import { PaneKeys } from '../lib/pane-nav.ts';
  import { editorSettings } from '../lib/editor-settings.svelte.ts';
  import { motionAllowed } from '../lib/motion.ts';
  import { keyLabel } from '../lib/platform.ts';
  import { fmt, plural } from '../lib/i18n/core.svelte.ts';
  import t from '../lib/i18n/catalog/notes.ts';
  import MarkdownView from './MarkdownView.svelte';
  import CanvasMini from './CanvasMini.svelte';
  import KanbanMini from './KanbanMini.svelte';
  import NoteIcon from './NoteIcon.svelte';
  import { kinds } from '../lib/kind-index.svelte.ts';
  import { previewKindFor } from '../lib/preview/structured-preview.ts';
  import type { NoteContent } from '../lib/types.ts';

  interface Props {
    target: HoverTarget;
    vaultID: string;
    anchor: { left: number; top: number; bottom: number; right?: number };
    /** Opened from the keyboard (`K`): focus the card. */
    keyboard?: boolean;
    onopen: (where: OpenWhere) => void;
    onclose: () => void;
    /** A link inside the card was clicked. */
    onlink?: (href: string, e: MouseEvent) => void;
    /** Pointer over the card (keeps it open) / left it. */
    onhold?: () => void;
    onleave?: (e: PointerEvent) => void;
    /** The card's element (safe-zone hit tests). */
    element?: HTMLElement | null;
    /** Convert the hovered wikilink into a markdown link (links contract §3). */
    onconvert?: () => void;
    /** Ambiguous wikilink: make it an explicit link to one candidate. */
    onpick?: (path: string) => void;
  }
  let { target, vaultID, anchor, keyboard = false, onopen, onclose, onlink, onhold, onleave, element = $bindable(null), onconvert, onpick }: Props = $props();

  // A link inside a cross-book pane (SPEC-PARTE2 §3.1): the card shows a
  // note of that book — its transclusions, task statuses and files
  // resolve there. The shell keys the card by book, so this is fixed.
  const crossBook = untrack(() => !!vaultID && notes.vaultID !== null && vaultID !== notes.vaultID);
  if (crossBook) {
    const vid = untrack(() => vaultID);
    void taskStatuses.load(vid);
    const host = crossBookTranscludeHost(vid);
    setTranscludeHost(host);
    onDestroy(() => host.dispose());
  }

  const W = 420;
  const H = 360;
  /** Lines rendered around a heading / block target before falling back to the bare fragment. */
  const ANCHOR_LINES = 400;
  let scroller = $state<HTMLElement | null>(null);
  let body = $state<string | null>(null);
  /** Full content (canvas / board previews draw it, not the excerpt). */
  let content = $state<NoteContent | null>(null);
  let truncated = $state(false);
  let error = $state<string | null>(null);
  /** The fragment to scroll to once rendered (whole-note view). */
  let revealSub = $state<string | null>(null);
  const keys = new PaneKeys();

  const note = $derived(target.kind === 'note' ? target.note : null);
  const ext = $derived(target.kind === 'external' ? urlCard(target.url) : null);
  const kind = $derived(note ? previewKindFor(note, content) : 'markdown');
  const blocks = $derived(body != null && kind === 'markdown' ? renderBlocks(body, crossBook ? { taskStatuses: taskStatuses.forRender(vaultID) } : {}) : []);
  /** Path breadcrumb: folders of the note, then the fragment. */
  const crumbs = $derived.by(() => {
    if (!note) return [] as string[];
    const parts = (note.path || '').split('/').filter(Boolean);
    parts.pop();
    return parts;
  });
  const sub = $derived(target.kind === 'note' ? (target.anchor ?? '') : '');
  const title = $derived(note ? (note.title?.trim() || (note.path.split('/').pop() ?? '').replace(/\.(md|canvas)$/i, '')) : '');

  // Position: below the link when it fits, else above; clamped.
  const pos = $derived.by(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const w = Math.min(W, vw - 24);
    const left = Math.max(12, Math.min(anchor.left - 16, vw - w - 12));
    const below = vh - anchor.bottom;
    const h = target.kind === 'note' ? Math.min(H, Math.max(160, Math.max(below, anchor.top) - 20)) : 120;
    const top = below >= h + 12 || below >= anchor.top ? anchor.bottom + 6 : Math.max(12, anchor.top - h - 6);
    // Scale out of the link's x (origin is truth, DESIGN-LANGUAGE §5).
    const ox = Math.max(8, Math.min(w - 8, anchor.left - left + 12));
    return { left, top, w, h, above: top < anchor.top, ox };
  });

  $effect(() => {
    const n = note;
    if (!n) return;
    const hit = peekNote(vaultID, n.id);
    if (hit) setBody(hit.content);
    let live = true;
    loadNote(vaultID, n.id).then(
      (r) => { if (live) setBody(r.content); },
      (e) => { if (live && body == null) error = (e as Error).message; },
    );
    return () => { live = false; };
  });

  function setBody(c: NoteContent): void {
    content = c;
    const anchorSub = target.kind === 'note' ? target.anchor : undefined;
    const text = stripFrontmatter(c.body ?? '');
    if (anchorSub) {
      // Heading / block link (SPEC-PARTE2 §14): the note, scrolled to the
      // fragment; a fragment past ANCHOR_LINES shows on its own.
      const frag = fragment(text, anchorSub);
      const ex = previewExcerpt(text, ANCHOR_LINES);
      if (frag != null && ex.text.includes(frag.trim().split('\n')[0])) {
        body = ex.text;
        truncated = ex.truncated;
        revealSub = anchorSub;
        return;
      }
      const fx = previewExcerpt(frag ?? text);
      body = fx.text;
      truncated = fx.truncated;
      revealSub = null;
      return;
    }
    const ex = previewExcerpt(text);
    body = ex.text;
    truncated = ex.truncated;
    revealSub = null;
  }

  /** After render: bring the fragment to the top of the card and flash it once. */
  function revealFragment(): void {
    const subpath = revealSub;
    const sc = scroller;
    if (!subpath || !sc) return;
    const el = findTarget(sc, subpath);
    if (!el) return;
    revealSub = null;
    sc.scrollTop = Math.max(0, el.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop - 8);
    if (!motionAllowed()) return;
    el.classList.remove('md-target-flash');
    void el.offsetWidth;
    el.classList.add('md-target-flash');
    setTimeout(() => el.classList.remove('md-target-flash'), 1400);
  }

  // Opened by `K`, or `K` over a pointer-opened card: focus it.
  $effect(() => {
    if (keyboard) void tick().then(() => element?.focus({ preventScroll: true }));
  });

  function onKey(e: KeyboardEvent): void {
    const pk = keys.feed(e, { ctrlHjkl: false });
    if (pk) {
      e.preventDefault();
      e.stopPropagation();
      if (pk.kind === 'win') {
        if (pk.cmd === 'linkV' || pk.cmd === 'vsplit') onopen('vsplit');
        else if (pk.cmd === 'linkH' || pk.cmd === 'split') onopen('hsplit');
        else if (pk.cmd === 'close') onclose();
      }
      return;
    }
    const sc = scroller;
    const half = (sc?.clientHeight ?? 300) / 2;
    let handled = true;
    switch (e.key) {
      case 'j': case 'ArrowDown': if (sc) sc.scrollTop += 48; break;
      case 'k': case 'ArrowUp': if (sc) sc.scrollTop -= 48; break;
      case 'd': case 'PageDown': case ' ': if (sc) sc.scrollTop += half; break;
      case 'u': case 'PageUp': if (sc) sc.scrollTop -= half; break;
      case 'g': if (sc) sc.scrollTop = 0; break;
      case 'G': if (sc) sc.scrollTop = sc.scrollHeight; break;
      case 'Enter': case 'o': onopen('current'); break;
      case 'v': onopen('vsplit'); break;
      case 's': onopen('hsplit'); break;
      case 'Escape': case 'q': case 'K': onclose(); break;
      case 'Tab': handled = false; break;
      default: handled = e.key.length === 1;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }
  // The header's kind icon and tone (SPEC-CORES-TIPOS §6).
  const headKind = $derived(kinds.noteStyle(vaultID || notes.vaultID, note, content?.frontmatter));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="hover-card"
  class:above={pos.above}
  class:ext={target.kind !== 'note'}
  role="dialog"
  aria-label={note ? fmt(t.hover.previewOf, { title }) : t.hover.link}
  tabindex="-1"
  style="left: {pos.left}px; top: {pos.top}px; width: {pos.w}px; --ox: {pos.ox}px; {target.kind === 'note' ? `max-height: ${pos.h}px` : ''}"
  data-vt-target="hover-card"
  bind:this={element}
  onkeydown={onKey}
  onpointerenter={onhold}
  onpointerleave={onleave}
  data-testid="hover-card"
>
  {#if note}
    <header class="hc-head">
      <div class="hc-id">
        <div class="hc-title-row">
          <span class="hc-icon"><NoteIcon kind={headKind.icon} tone={headKind.tone} dash={!!headKind.unregistered} size={12} /></span>
          <span class="hc-title">{title}</span>
        </div>
        {#if crumbs.length || sub}
          <nav class="hc-crumbs" aria-label={t.hover.path}>
            {#each crumbs as c, i (i)}<span class="hc-crumb">{c}</span><span class="hc-sep" aria-hidden="true">›</span>{/each}
            <span class="hc-crumb cur">{title}</span>
            {#if sub}<span class="hc-sep" aria-hidden="true">#</span><span class="hc-crumb frag">{sub}</span>{/if}
          </nav>
        {/if}
      </div>
      <div class="hc-actions">
        <button class="hc-act" type="button" onclick={() => onopen('current')} title={t.hover.openTitle}>{t.hover.open}</button>
        <button class="hc-act" type="button" onclick={() => onopen('vsplit')} title={fmt(t.hover.openBesideTitle, { key: keyLabel('⌘') })}>{t.hover.openBeside}</button>
      </div>
    </header>
    {#if target.kind === 'note' && target.ambiguous && target.ambiguous.length > 1}
      <div class="hc-ambig" data-testid="hover-ambiguous" role="note">
        <div class="hc-ambig-text"><span class="hc-ambig-icon" aria-hidden="true">≈</span> {plural(t.hover.ambiguous, target.ambiguous.length)} <span class="mono">{note.path}</span>.</div>
        {#if onpick && target.convertible}
          <div class="hc-ambig-picks">
            <span class="hc-ambig-lead">{t.hover.convertTo}</span>
            {#each target.ambiguous as p (p)}<button class="hc-pick" type="button" onclick={() => onpick?.(p)} data-testid="hover-pick">{p}</button>{/each}
          </div>
        {/if}
      </div>
    {:else if onconvert && target.kind === 'note' && target.convertible}
      <div class="hc-ambig quiet"><span class="hc-ambig-text">Wikilink</span><button class="hc-act" type="button" onclick={onconvert} data-testid="hover-convert">{t.hover.convertMarkdown}</button></div>
    {/if}
    <div class="hc-scroll" bind:this={scroller}>
      {#if kind === 'canvas' && content}
        <CanvasMini text={content.body ?? ''} onopen={() => onopen('current')} />
      {:else if kind === 'kanban' && content}
        <KanbanMini text={content.body ?? ''} onopen={() => onopen('current')} statuses={crossBook ? taskStatuses.forRender(vaultID) : undefined} />
      {:else if body != null}
        <div class="lumi-prose compact hc-prose" data-prose={editorSettings.value.proseFont} data-note-path={note.path} data-lumi-vault={crossBook ? vaultID : undefined}>
          <MarkdownView {blocks} rise={false} self={note} {onlink} onrendered={revealFragment} />
        </div>
        {#if truncated}<div class="hc-more" aria-hidden="true">…</div>{/if}
      {:else if error}
        <div class="hc-state err">{error}</div>
      {:else}
        <div class="hc-state"><span class="hc-skel skeleton"></span><span class="hc-skel skeleton short"></span><span class="hc-skel skeleton"></span></div>
      {/if}
    </div>
  {:else if target.kind === 'missing'}
    <div class="hc-url">
      <span class="hc-url-host">{t.hover.missing}</span>
      <span class="hc-url-path mono">{target.path}</span>
    </div>
  {:else}
    <div class="hc-url">
      <span class="hc-url-host">
        {#if ext?.secure}<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5.5 7V5.25a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>{/if}
        {ext ? ext.host : t.hover.link}
      </span>
      {#if ext?.path}<span class="hc-url-path mono">{ext.path}</span>{/if}
      <span class="hc-url-note">{t.hover.external}</span>
    </div>
  {/if}
</div>

<style>
  /* Solid surface-1 + --elev-2 (DESIGN-LANGUAGE §3: the hover card is not
     glass on the web), hairline, radius 10. Not a tooltip bubble. */
  .hover-card {
    position: fixed;
    z-index: 260;
    display: flex;
    flex-direction: column;
    max-width: 420px;
    background: var(--surface-1);
    border: 1px solid var(--hairline);
    border-radius: 10px;
    box-shadow: var(--elev-2);
    overflow: hidden;
    outline: none;
    transform-origin: var(--ox, 0) top;
    animation: hc-in var(--spring-bouncy-ms, 220ms) var(--spring-bouncy, var(--ease)) both;
  }
  .hover-card.above { transform-origin: var(--ox, 0) bottom; }
  .hover-card:focus-visible { outline: 2px solid var(--ring); outline-offset: -1px; }
  /* Fade + scale out of the link's x on the bouncy (popover) spring;
     Reduce Motion drops it (app.css). */
  @keyframes hc-in { from { opacity: 0; transform: translateY(var(--hc-dy, -4px)) scale(0.94); } 40% { opacity: 1; } }
  .hover-card.above { --hc-dy: 4px; }
  .hc-head {
    flex: none;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 9px 10px 8px 14px;
    border-bottom: 1px solid var(--hairline-soft, var(--hairline));
  }
  .hc-id { flex: 1; min-width: 0; }
  .hc-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .hc-icon { flex: none; color: var(--ink-3); display: inline-flex; }
  .hc-title { font-weight: 600; font-size: var(--text-sm); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; letter-spacing: -0.005em; }
  .hc-crumbs { display: flex; align-items: baseline; gap: 4px; margin-top: 2px; min-width: 0; overflow: hidden; white-space: nowrap; font-size: var(--text-2xs); color: var(--ink-3); }
  .hc-crumb { overflow: hidden; text-overflow: ellipsis; flex: 0 1 auto; min-width: 0; }
  .hc-crumb.cur { color: var(--ink-2, var(--ink-3)); }
  .hc-crumb.frag { color: var(--md-link, var(--color-primary)); }
  .hc-sep { flex: none; opacity: 0.6; }
  .hc-actions { flex: none; display: flex; gap: 2px; margin-top: -1px; }
  .hc-act {
    font: inherit;
    font-size: var(--text-2xs);
    color: var(--ink-3);
    background: none;
    border: 0;
    border-radius: 6px;
    padding: 3px 7px;
    cursor: pointer;
    transition: color var(--dur-tap, 90ms) linear, background-color var(--dur-tap, 90ms) linear;
  }
  .hc-act:hover, .hc-act:focus-visible { color: var(--color-text); background: color-mix(in srgb, var(--color-text) 7%, transparent); outline: none; }
  .hc-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 14px 6px; overscroll-behavior: contain; }
  .hc-prose { --prose-size: 13.5px; }
  .hc-more { color: var(--ink-3); text-align: center; padding-bottom: 6px; letter-spacing: 0.2em; }
  .hc-ambig { display: flex; flex-direction: column; align-items: stretch; gap: 8px; margin: 0 0 8px; padding: 6px 8px; border-radius: 6px; background: color-mix(in srgb, var(--color-warning, #d9a400) 10%, transparent); color: var(--ink-2, var(--color-text)); font-size: var(--text-2xs); line-height: 1.4; }
  .hc-ambig.quiet { flex-direction: row; align-items: center; background: none; padding: 0 0 6px; color: var(--ink-3); justify-content: space-between; }
  .hc-ambig-picks { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
  .hc-ambig-lead { color: var(--ink-3); margin-right: 2px; }
  .hc-pick { font: inherit; font-family: var(--font-mono); font-size: var(--text-2xs); padding: 2px 7px; border-radius: 5px; border: 1px solid var(--color-border); background: var(--surface-1, transparent); color: var(--color-text); cursor: pointer; }
  .hc-pick:hover, .hc-pick:focus-visible { border-color: var(--color-primary); color: var(--color-primary); outline: none; }
  .hc-ambig-icon { color: var(--color-warning, #d9a400); font-weight: 600; }
  .hc-ambig-text { flex: 1; min-width: 0; }
  .hc-ambig .mono { font-family: var(--font-mono); }
  .hc-state { display: flex; flex-direction: column; gap: 8px; padding: 4px 0 10px; color: var(--ink-3); font-size: var(--text-sm); }
  .hc-state.err { color: var(--color-error); }
  .hc-skel { height: 10px; border-radius: 5px; }
  .hc-skel.short { width: 60%; }
  .hc-url { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; min-width: 0; }
  .hc-url-host { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: var(--text-sm); }
  .hc-url-path { font-size: var(--text-xs); color: var(--ink-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hc-url-note { font-size: var(--text-2xs); color: var(--ink-3); margin-top: 3px; }
  .mono { font-family: var(--font-mono); }
</style>
