// Hover link preview (SPEC-PARTE2 §4, lifecycle §4.1 / LUMI-179): a
// card after 350 ms over a link in any rendered note or Live Preview
// (delegated from the shell's root), or at once with `K`. One
// controller per window holds at most ONE card: `current` is set only
// by the lifecycle's show/hide callbacks (lib/hover-preview HoverIntent),
// so a new card replaces the old one in the same frame. It stays while
// the pointer is over the link or the card; leaving both starts a
// 300 ms grace that the safe zone (gap + triangle toward the card)
// keeps restarting. It closes at once on activation, navigation, a
// scroll that moves its anchor, a key that is not the card's, Esc, a
// pointer down outside it, window blur / hidden, the anchor leaving the
// DOM and another layer opening. The card never takes focus: its keys
// (j, k, Enter, Ctrl-w f/F, Esc) are routed to it from a capture
// listener. Links inside it route through the workspace.

import type { NoteSummary } from '../../lib/types.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { linkFollowed } from '../../lib/favicons.ts';
import { classifyLink, type OpenWhere, type LinkAt } from '../../lib/link-open.ts';
import { HoverIntent, inSafeZone, type Box, type HoverTarget, type Pt } from '../../lib/hover-preview.ts';
import { isEditableTarget } from '../../lib/shortcuts.ts';
import { uiState } from '../../lib/uistate.svelte.ts';
import { vaults } from '../../lib/vaults.svelte.ts';
import { books } from '../../lib/books.svelte.ts';
import { untrack } from 'svelte';
import type { Workspace } from './workspace.svelte.ts';
import tn from '../../lib/i18n/catalog/notes.ts';

export type HoverState = {
  target: HoverTarget;
  anchor: { left: number; top: number; bottom: number; right?: number };
  keyboard: boolean;
  leaf: string;
  /** The book the link resolved in (a cross-book pane's, §3.1). */
  vault: string | null;
  /** A hovered wikilink: its routed text and the note it is written in
   *  (the card's "Converter em link markdown"). */
  src?: { raw: string; fromPath: string };
};

type HoverReq = { href: string; fromPath: string; leaf: string; el: HTMLElement | null; wiki: boolean; rect?: { left: number; top: number; bottom: number } | null };

/** The hover card's target for a link, or null for anchors / unsafe. */
export function hoverTargetFor(list: readonly NoteSummary[], href: string, fromPath: string, wiki: boolean): HoverTarget | null {
  const t = classifyLink(list, fromPath, href, wiki);
  if (t.kind === 'note') {
    return {
      kind: 'note',
      note: t.note,
      ...(t.anchor ? { anchor: t.anchor } : {}),
      ...(t.ambiguous ? { ambiguous: t.ambiguous.map((n) => n.path) } : {}),
      ...(wiki ? { convertible: true } : {}),
    };
  }
  if (t.kind === 'external') return { kind: 'external', url: t.url };
  if (t.kind === 'missing') return { kind: 'missing', path: t.path };
  return null;
}

/** The rendered link under a pointer event, if it can preview. */
export function hoverLinkEl(t: EventTarget | null): HTMLElement | null {
  const el = t instanceof Element ? t.closest<HTMLElement>('a[href], [data-wiki-link], [data-lp-note], [data-lp-href]') : null;
  // `.lumi-prose`: rendered markdown outside a note body (the side
  // panel's body and comments) previews too.
  if (!el || !el.closest('.md-body, .lumi-prose, .cm-editor') || el.closest('.hover-card, .fx')) return null;
  return el;
}

/** The card's element id (the link's `aria-describedby`). */
export const HOVER_CARD_ID = 'lumi-hover-card';

/** A keydown in the lifecycle's vector notation (`j`, `<Esc>`, `<C-w>`…). */
export function hoverKeyName(e: KeyboardEvent): string {
  switch (e.key) {
    case 'Shift': return '<Shift>';
    case 'Control': return '<Ctrl>';
    case 'Alt': return '<Alt>';
    case 'Meta': return '<Meta>';
    case 'CapsLock': return '<CapsLock>';
    case 'Escape': return '<Esc>';
    case 'Enter': return e.ctrlKey || e.metaKey || e.altKey ? '<C-CR>' : '<CR>';
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return `<C-${e.key}>`;
  return e.key;
}

export class HoverController {
  current = $state<HoverState | null>(null);
  /** The link the pointer is over (gf / K fall back to it). */
  lastEl: Element | null = null;
  private quietUntil = 0;
  /** The card's element (set by HoverCard) and the link's box. */
  cardEl: HTMLElement | null = null;
  private linkBox: Box | null = null;
  /** The shown card's link element and its top when shown (scroll / detach). */
  private anchorEl: HTMLElement | null = null;
  private anchorTop = 0;
  private observer: MutationObserver | null = null;
  /** Where the pointer left the link / card (the safe triangle's apex). */
  private exit: Pt | null = null;
  readonly intent = new HoverIntent<HoverReq>((r, keyboard) => this.show(r, keyboard), () => this.hidden());

  constructor(private readonly ws: Workspace) {}

  /** No card for `ms` (the layout moves under a still pointer). */
  quiet(ms: number): void {
    this.quietUntil = Date.now() + ms;
  }

  private show(r: HoverReq, keyboard: boolean): void {
    const vault = this.ws.panes.leafVault(r.leaf);
    const target = hoverTargetFor(this.ws.notesFor(vault), r.href, r.fromPath, r.wiki);
    if (!target || (r.el && !r.el.isConnected)) {
      this.intent.close();
      return;
    }
    const b = r.rect ?? r.el?.getBoundingClientRect() ?? { left: 80, top: 80, bottom: 96 };
    const right = 'right' in b && typeof b.right === 'number' ? b.right : b.left + 1;
    this.linkBox = { left: b.left, top: b.top, right, bottom: b.bottom };
    this.anchorEl?.removeAttribute('aria-describedby');
    this.anchorEl = r.el;
    this.anchorTop = b.top;
    r.el?.setAttribute('aria-describedby', HOVER_CARD_ID);
    this.watchAnchor();
    this.current = { target, anchor: { left: b.left, top: b.top, bottom: b.bottom, right }, keyboard, leaf: r.leaf, vault, ...(r.wiki && !this.ws.panes.isForeignVault(vault) ? { src: { raw: r.href, fromPath: r.fromPath } } : {}) };
  }

  private hidden(): void {
    this.current = null;
    this.anchorEl?.removeAttribute('aria-describedby');
    this.anchorEl = null;
    this.observer?.disconnect();
  }

  /** The anchor leaving the DOM (a re-render, a remote edit) closes the card. */
  private watchAnchor(): void {
    this.observer?.disconnect();
    const root = this.ws.rootEl;
    if (!this.anchorEl || !root || typeof MutationObserver === 'undefined') return;
    this.observer ??= new MutationObserver(() => {
      if (this.anchorEl && !this.anchorEl.isConnected) this.intent.close();
    });
    this.observer.observe(root, { childList: true, subtree: true });
  }

  /** `K` / `gh`: the card for a link, without the hover delay; again on
   *  the same link closes it, on another link replaces it. */
  key = (l: LinkAt | null, rect: { left: number; top: number; bottom: number } | null, fromPath: string, leaf = this.ws.panes.activeLeafId): void => {
    if (!l) {
      if (this.current?.keyboard) return this.close();
      return this.ws.flash(tn.hover.noLink, 'warn');
    }
    const vault = this.ws.panes.leafVault(leaf);
    if (!hoverTargetFor(this.ws.notesFor(vault), l.href, fromPath, l.wiki)) return;
    const el = rect ? null : linkElFor(this.ws.activeReaderRoot(), l.href);
    this.intent.showNow({ href: l.href, fromPath, leaf, el, wiki: l.wiki, rect }, `${leaf}|${fromPath}|${l.href}`);
  };

  /** Off the screen now, whatever the timers think. */
  drop(): void {
    this.intent.close();
    if (this.current) this.hidden();
  }

  close = (): void => {
    this.intent.close();
  };

  openFrom = (where: OpenWhere): void => {
    const h = this.current;
    if (!h) return;
    this.close();
    if (h.target.kind === 'note') {
      this.ws.openIn(h.target.note.id, where, h.leaf, { vault: h.vault });
      if (h.target.anchor) this.ws.revealAnchor(h.target.note.id, h.target.anchor, where === 'current' ? h.leaf : null);
    }
    else if (h.target.kind === 'external') {
      linkFollowed(h.target.url, h.vault);
      window.open(h.target.url, '_blank', 'noopener,noreferrer');
    }
  };

  /** "Converter em link markdown" on the hovered wikilink (links contract §3). */
  convertFrom = (): void => {
    const src = this.current?.src;
    if (!src) return;
    this.close();
    void this.ws.links.convertOne(src.raw, src.fromPath);
  };

  /** An ambiguous wikilink: point it explicitly at `path`. */
  pickFrom = (path: string): void => {
    const src = this.current?.src;
    if (!src) return;
    this.close();
    void this.ws.links.pickTarget(src.raw, src.fromPath, path);
  };

  /** A link clicked inside the card: follow it from the previewed note
   *  (plain = this pane, ⌘/Ctrl = split), closing the card. */
  linkFrom = (href: string, e: MouseEvent): void => {
    const h = this.current;
    if (!h || h.target.kind !== 'note' || href.startsWith('#')) return;
    const from = h.target.note.path;
    const leaf = h.leaf;
    this.close();
    this.ws.routeClick(href, e, from, leaf);
  };

  /** The pointer is over the card. */
  enterCard = (): void => {
    this.intent.enterCard();
  };

  /** The card was left by the pointer (a keyboard card stays). */
  leave = (e?: PointerEvent): void => {
    if (e) this.exit = { x: e.clientX, y: e.clientY };
    this.intent.leaveCard();
  };

  /** Pointer moving while a hide is pending: inside the safe zone the
   *  grace restarts (the pointer is crossing to the card). */
  onMove = (e: PointerEvent): void => {
    if (!this.intent.hiding || !this.current || this.current.keyboard) return;
    const card = this.cardEl?.getBoundingClientRect();
    if (!card || !this.linkBox || !this.exit) return;
    if (inSafeZone({ x: e.clientX, y: e.clientY }, this.exit, this.linkBox, card)) this.intent.extend();
  };

  onOver = (e: PointerEvent): void => {
    if (e.pointerType === 'touch' || !editorSettings.value.hoverPreview || Date.now() < this.quietUntil) return;
    const el = hoverLinkEl(e.target);
    if (!el) return;
    const wl = el.getAttribute('data-wiki-link');
    const href = wl ?? el.getAttribute('data-lp-note') ?? el.getAttribute('href') ?? el.getAttribute('data-lp-href') ?? '';
    if (!href || (wl == null && href.startsWith('#'))) return;
    this.lastEl = el;
    const host = el.closest<HTMLElement>('[data-leaf]');
    const leaf = host?.dataset.leaf ?? this.ws.panes.primaryLeaf;
    const fromPath = el.closest<HTMLElement>('[data-note-path]')?.dataset.notePath ?? this.ws.leafPath(leaf);
    this.intent.enter({ href, fromPath, leaf, el, wiki: wl != null }, `${leaf}|${fromPath}|${href}`);
  };

  onOut = (e: PointerEvent): void => {
    const el = hoverLinkEl(e.target);
    if (!el) return;
    if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
    if (this.lastEl === el) this.lastEl = null;
    this.exit = { x: e.clientX, y: e.clientY };
    const key = this.keyOf(el);
    // Onto the card itself: the card's pointerenter holds it.
    if (e.relatedTarget instanceof Node && this.cardEl?.contains(e.relatedTarget)) this.intent.enterCard();
    this.intent.leave(key ?? undefined);
  };

  private keyOf(el: HTMLElement): string | null {
    const wl = el.getAttribute('data-wiki-link');
    const href = wl ?? el.getAttribute('data-lp-note') ?? el.getAttribute('href') ?? el.getAttribute('data-lp-href') ?? '';
    if (!href) return null;
    const leaf = el.closest<HTMLElement>('[data-leaf]')?.dataset.leaf ?? this.ws.panes.primaryLeaf;
    const fromPath = el.closest<HTMLElement>('[data-note-path]')?.dataset.notePath ?? this.ws.leafPath(leaf);
    return `${leaf}|${fromPath}|${href}`;
  }

  /** The key goes to text input: the editor in insert (or modeless), a field. */
  private typing(e: KeyboardEvent): boolean {
    if (!isEditableTarget(e.target)) return false;
    const t = e.target as HTMLElement;
    if (!t.closest?.('.cm-editor')) return true;
    const mode = this.ws.edit.vimState.mode;
    return !(this.ws.cmd.eff.vim && (mode === 'normal' || mode === 'visual'));
  }

  // ---- close-at-once wiring (§4.1) ------------------------------------------------

  /** Every window-level close path; call once during the shell's init. */
  install(): void {
    const onKey = (e: KeyboardEvent): void => {
      if (this.intent.phase === 'idle' || e.isComposing) return;
      const k = hoverKeyName(e);
      const typing = this.typing(e);
      // `K` again toggles / replaces the card (the shell's hover command).
      if (k === 'K' && !typing && this.intent.shownKey != null) return;
      const r = this.intent.key(k, typing);
      if (r.consume) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      if (r.act === 'down' || r.act === 'up') this.cardEl?.querySelector('.hc-scroll')?.scrollBy?.({ top: r.act === 'down' ? 48 : -48 });
      else if (r.act === 'open') this.openFrom('current');
      else if (r.act === 'vsplit' || r.act === 'hsplit') this.openFrom(r.act);
    };
    const onDown = (e: PointerEvent): void => {
      if (this.intent.phase === 'idle') return;
      this.intent.pointerDown(e.target instanceof Node && !!this.cardEl?.contains(e.target));
    };
    const onScroll = (e: Event): void => {
      const phase = this.intent.phase;
      if (phase === 'idle') return;
      if (e.target instanceof Node && this.cardEl?.contains(e.target)) return;
      if (phase === 'pending') return this.intent.close();
      const a = this.anchorEl;
      if (!a || !a.isConnected) return this.intent.close();
      this.intent.scrolled(a.getBoundingClientRect().top - this.anchorTop);
    };
    const onBlur = (): void => this.intent.close();
    const onVis = (): void => {
      if (document.visibilityState === 'hidden') this.intent.close();
    };
    $effect(() => {
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('pointerdown', onDown, true);
      document.addEventListener('scroll', onScroll, { capture: true, passive: true });
      window.addEventListener('blur', onBlur);
      document.addEventListener('visibilitychange', onVis);
      return () => {
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('pointerdown', onDown, true);
        document.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('visibilitychange', onVis);
        this.intent.cancel();
        this.observer?.disconnect();
      };
    });
    // Navigation (note / book / pane / view / Início) and another layer
    // opening close the card (and a pending one).
    $effect(() => {
      const ws = this.ws;
      const pn = ws.panes;
      const leaf = pn.activeLeafId;
      void [vaults.selectedID, books.homeOpen, ws.pane, leaf, ws.leafNoteID(leaf), pn.leafTab(leaf), pn.info[leaf]?.editing, pn.state, pn.zoomed];
      untrack(() => this.intent.close());
    });
    $effect(() => {
      const ws = this.ws;
      const cmd = ws.cmd;
      const layer = !!(
        ws.explorer.fx || cmd.paletteMode || cmd.hintsOpen || cmd.menu || ws.links.dialog || ws.creating || ws.projectPick || ws.templates.dialog ||
        uiState.settings || uiState.helpOpen || uiState.accountModal || uiState.accountSwitcher || uiState.createBookOpen || uiState.themePickerOpen
      );
      if (layer) untrack(() => this.intent.close());
    });
  }
}

function linkElFor(root: HTMLElement | null, href: string): HTMLElement | null {
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>('a[href]')).find((x) => (x.getAttribute('data-wiki-link') ?? x.getAttribute('href')) === href) ?? null;
}
