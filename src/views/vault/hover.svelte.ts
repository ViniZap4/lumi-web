// Hover link preview (SPEC-PARTE2 §4, batch-1202 DESIGN "Link hover
// card"): a card after 350 ms over a link in any rendered note or Live
// Preview (delegated from the shell's root), or at once with `K`. It
// stays while the pointer is over the link or the card; leaving both
// starts a 300 ms grace that the safe zone (gap + triangle toward the
// card) keeps restarting, so travelling to the card never closes it.
// The card is interactive: links inside route through the workspace.

import type { NoteSummary } from '../../lib/types.ts';
import { editorSettings } from '../../lib/editor-settings.svelte.ts';
import { classifyLink, type OpenWhere, type LinkAt } from '../../lib/link-open.ts';
import { HoverIntent, inSafeZone, type Box, type HoverTarget, type Pt } from '../../lib/hover-preview.ts';
import type { Workspace } from './workspace.svelte.ts';
import tn from '../../lib/i18n/catalog/notes.ts';

export type HoverState = {
  target: HoverTarget;
  anchor: { left: number; top: number; bottom: number; right?: number };
  keyboard: boolean;
  leaf: string;
  /** The book the link resolved in (a cross-book pane's, §3.1). */
  vault: string | null;
  returnTo: HTMLElement | null;
  /** A hovered wikilink: its routed text and the note it is written in
   *  (the card's "Converter em link markdown"). */
  src?: { raw: string; fromPath: string };
};

type HoverReq = { href: string; fromPath: string; leaf: string; el: HTMLElement; wiki: boolean };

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
  if (!el || !el.closest('.md-body, .cm-editor') || el.closest('.hover-card, .fx')) return null;
  return el;
}

export class HoverController {
  current = $state<HoverState | null>(null);
  /** The link the pointer is over (gf / K fall back to it). */
  lastEl: Element | null = null;
  private quietUntil = 0;
  /** The card's element (set by HoverCard) and the link's box. */
  cardEl: HTMLElement | null = null;
  private linkBox: Box | null = null;
  /** Where the pointer left the link / card (the safe triangle's apex). */
  private exit: Pt | null = null;
  readonly intent = new HoverIntent<HoverReq>((r) => this.show(r, false), () => (this.current = null));

  constructor(private readonly ws: Workspace) {}

  /** No card for `ms` (the layout moves under a still pointer). */
  quiet(ms: number): void {
    this.quietUntil = Date.now() + ms;
  }

  private show(r: HoverReq, keyboard: boolean): void {
    const vault = this.ws.panes.leafVault(r.leaf);
    const target = hoverTargetFor(this.ws.notesFor(vault), r.href, r.fromPath, r.wiki);
    if (!target || !r.el.isConnected) {
      this.intent.hide();
      return;
    }
    const b = r.el.getBoundingClientRect();
    this.linkBox = { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    this.current = { target, anchor: { left: b.left, top: b.top, bottom: b.bottom, right: b.right }, keyboard, leaf: r.leaf, vault, returnTo: keyboard ? (document.activeElement as HTMLElement | null) : null, ...(r.wiki && !this.ws.panes.isForeignVault(vault) ? { src: { raw: r.href, fromPath: r.fromPath } } : {}) };
  }

  /** `K`: the card for a link, without the hover delay. */
  key = (l: LinkAt | null, rect: { left: number; top: number; bottom: number } | null, fromPath: string, leaf = this.ws.panes.activeLeafId): void => {
    // `K` over a card the pointer opened: focus it (j/k scroll).
    const cur = this.current;
    if (cur && !cur.keyboard) {
      this.intent.cancel();
      this.current = { ...cur, keyboard: true, returnTo: document.activeElement as HTMLElement | null };
      return;
    }
    if (!l) return this.ws.flash(tn.hover.noLink, 'warn');
    const vault = this.ws.panes.leafVault(leaf);
    const target = hoverTargetFor(this.ws.notesFor(vault), l.href, fromPath, l.wiki);
    if (!target) return;
    const el = rect ? null : linkElFor(this.ws.activeReaderRoot(), l.href);
    const b = rect ?? el?.getBoundingClientRect() ?? { left: 80, top: 80, bottom: 96 };
    this.intent.showNow({ href: l.href, fromPath, leaf, el: el ?? this.ws.rootEl!, wiki: l.wiki }, 'k:' + l.href);
    this.linkBox = { left: b.left, top: b.top, right: b.left + 1, bottom: b.bottom };
    this.current = { target, anchor: { left: b.left, top: b.top, bottom: b.bottom }, keyboard: true, leaf, vault, returnTo: document.activeElement as HTMLElement | null, ...(l.wiki && !this.ws.panes.isForeignVault(vault) ? { src: { raw: l.href, fromPath } } : {}) };
  };

  close = (): void => {
    const ret = this.current?.returnTo;
    this.intent.hide();
    this.current = null;
    ret?.focus?.({ preventScroll: true });
  };

  openFrom = (where: OpenWhere): void => {
    const h = this.current;
    if (!h) return;
    this.close();
    if (h.target.kind === 'note') {
      this.ws.openIn(h.target.note.id, where, h.leaf, { vault: h.vault });
      if (h.target.anchor) this.ws.revealAnchor(h.target.note.id, h.target.anchor, where === 'current' ? h.leaf : null);
    }
    else if (h.target.kind === 'external') window.open(h.target.url, '_blank', 'noopener,noreferrer');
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

  /** The card was left by the pointer (a keyboard card stays). */
  leave = (e?: PointerEvent): void => {
    if (e) this.exit = { x: e.clientX, y: e.clientY };
    if (!this.current?.keyboard) this.intent.leave();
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
    // Onto the card itself: the card's pointerenter holds it.
    if (e.relatedTarget instanceof Node && this.cardEl?.contains(e.relatedTarget)) return;
    this.leave(e);
  };
}

function linkElFor(root: HTMLElement | null, href: string): HTMLElement | null {
  if (!root) return null;
  return Array.from(root.querySelectorAll<HTMLElement>('a[href]')).find((x) => (x.getAttribute('data-wiki-link') ?? x.getAttribute('href')) === href) ?? null;
}
