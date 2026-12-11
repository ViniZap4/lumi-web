// Hover link preview (SPEC-PARTE2 §4, lifecycle §4.1 / LUMI-179).
//
// `HoverIntent` is the one card's lifecycle, pure and on injectable
// timers: idle → pending(link) → shown(link) → closing(grace) → idle.
// A link hovered for HOVER_DELAY_MS shows its card; the card stays
// while the pointer is over the link OR the card; leaving both starts
// the HOVER_HIDE_MS grace, which `extend()` restarts while the pointer
// travels through the safe zone (`inSafeZone`). A new card always
// REPLACES the old one (there is one `shownKey`), a card shown less
// than HOVER_HANDOFF_MS after the last one closed skips the delay, and
// a keyboard card (`K`, `gh`) ignores pointer intent and the grace.
// The close-at-once events (§4.1: activation, navigation, scroll,
// keys, Esc, pointer down outside, blur, detach, another layer) are
// methods here; the shell's HoverController maps DOM events to them.
// Vectors: spec/vectors/hover/lifecycle.cases.json.
//
// `previewExcerpt` cuts the note to its first ~40 lines without
// leaving a code fence open; the card renders the excerpt through the
// shared renderer (lib/markdown.ts: marked + DOMPurify), never raw.

import type { NoteSummary } from './types.ts';
import { relTime } from './reltime.ts';

export type HoverTarget =
  /** `anchor`: a heading path / `^id` — the card shows that fragment. */
  | {
      kind: 'note';
      note: NoteSummary;
      anchor?: string;
      /** Paths of every candidate when the wikilink is ambiguous (links
       *  contract §1): the card says which one it picked. */
      ambiguous?: string[];
      /** A single wikilink the card can convert (Live / reader source). */
      convertible?: boolean;
    }
  | { kind: 'missing'; path: string }
  | { kind: 'external'; url: string };

export const HOVER_DELAY_MS = 350;
export const HOVER_HIDE_MS = 300;
/** A card closed less than this ago: the next one shows at once. */
export const HOVER_HANDOFF_MS = 150;
/** The anchor moved more than this (scroll): the card closes. */
export const HOVER_SCROLL_PX = 4;
export const EXCERPT_LINES = 40;

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(h: unknown): void;
  now?(): number;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export type HoverPhase = 'idle' | 'pending' | 'shown' | 'closing';

/** What a key does while a card is shown (SPEC-PARTE2 §4.1 rule 4).
 *  `consume`: the key is the card's and stops there; `act`: what the
 *  shell runs (scroll the card, open its target). */
export interface HoverKeyResult {
  consume: boolean;
  act?: 'down' | 'up' | 'open' | 'vsplit' | 'hsplit';
}

const MODIFIERS = new Set(['<Shift>', '<Ctrl>', '<Alt>', '<Meta>', '<CapsLock>']);

export class HoverIntent<T> {
  private showTimer: unknown = null;
  private hideTimer: unknown = null;
  private pend: { key: string; target: T } | null = null;
  /** Key of the target whose card is showing (the one card). */
  shownKey: string | null = null;
  /** The shown card came from the keyboard (`K`, `gh`). */
  keyboard = false;
  private overLink = false;
  private overCard = false;
  private closedAt = -Infinity;
  /** `Ctrl-w` was typed with the card shown (`Ctrl-w f` / `F`). */
  private ctrlW = false;

  constructor(
    private onShow: (target: T, keyboard: boolean) => void,
    private onHide: () => void,
    private timers: Timers = realTimers,
    private delay = HOVER_DELAY_MS,
    private grace = HOVER_HIDE_MS,
    private handoff = HOVER_HANDOFF_MS,
  ) {}

  private now(): number {
    return this.timers.now ? this.timers.now() : Date.now();
  }

  get phase(): HoverPhase {
    if (this.shownKey != null) return this.hideTimer != null ? 'closing' : 'shown';
    return this.pend ? 'pending' : 'idle';
  }

  /** A hide is pending (the pointer left both link and card). */
  get hiding(): boolean {
    return this.hideTimer != null;
  }

  /** Pointer entered a link. No pointer intent while a keyboard card
   *  is shown; the old card keeps its own grace while the new one waits. */
  enter(target: T, key: string): void {
    if (this.shownKey != null && this.keyboard) return;
    if (key === this.shownKey) {
      this.overLink = true;
      this.clearPending();
      this.clearHide();
      return;
    }
    if (this.pend?.key === key) return;
    this.clearPending();
    if (this.shownKey == null && this.now() - this.closedAt < this.handoff) {
      this.show(target, key, false);
      return;
    }
    this.pend = { key, target };
    this.showTimer = this.timers.set(() => {
      this.showTimer = null;
      const p = this.pend;
      this.pend = null;
      if (p) this.show(p.target, p.key, false);
    }, this.delay);
  }

  /** Pointer left a link (`key`; none = whichever it was on). */
  leave(key?: string): void {
    if (key == null || this.pend?.key === key) this.clearPending();
    if (key == null || key === this.shownKey) this.overLink = false;
    this.maybeGrace();
  }

  /** Pointer is over the card: keep it. */
  enterCard(): void {
    this.overCard = true;
    this.clearHide();
  }

  /** Pointer left the card. */
  leaveCard(): void {
    this.overCard = false;
    this.maybeGrace();
  }

  /** Alias of enterCard (older callers). */
  hold(): void {
    this.enterCard();
  }

  /** The pointer is still heading for the card: restart the grace. */
  extend(): void {
    if (this.hideTimer == null || this.shownKey == null) return;
    this.clearHide();
    this.startGrace();
  }

  /** `K` / `gh`: the card at once, as a keyboard card. The same link
   *  again toggles it off; another link replaces it. */
  showNow(target: T, key: string): void {
    if (this.shownKey === key && this.keyboard) return this.close();
    this.clearPending();
    this.show(target, key, true);
  }

  /** Close at once (§4.1): the card and any pending one. */
  close(): void {
    this.closeNow(false);
  }

  /** Alias of close (older callers). */
  hide(): void {
    this.close();
  }

  /** Drop pending timers (unmount); the card state is unchanged. */
  cancel(): void {
    this.clearPending();
    this.clearHide();
  }

  // ---- close-at-once events (§4.1) ---------------------------------------------

  /** A keydown, in vector notation (`j`, `<Esc>`, `<CR>`, `<C-w>`,
   *  `<Shift>`…). `typing`: it goes to text input (always closes). */
  key(k: string, typing = false): HoverKeyResult {
    if (this.shownKey == null) {
      if (this.pend && !MODIFIERS.has(k)) this.clearPending();
      return { consume: false };
    }
    if (MODIFIERS.has(k)) return { consume: false };
    if (k === '<Esc>') {
      this.close();
      return { consume: true };
    }
    if (!typing) {
      if (this.ctrlW) {
        this.ctrlW = false;
        if (k === 'f') return { consume: true, act: 'vsplit' };
        if (k === 'F') return { consume: true, act: 'hsplit' };
      } else if (k === '<C-w>') {
        this.ctrlW = true;
        return { consume: true };
      }
      if (k === 'j') return { consume: true, act: 'down' };
      if (k === 'k') return { consume: true, act: 'up' };
      if (k === '<CR>') return { consume: true, act: 'open' };
    }
    this.close();
    return { consume: false };
  }

  /** A pointer down: on the card it is the card's; anywhere else (the
   *  link included) the card closes and the click does what it would. */
  pointerDown(onCard: boolean): void {
    if (!onCard) this.close();
  }

  /** The anchor moved `dy` px (a scroll of it or an ancestor); a scroll
   *  inside the card is the card's own. */
  scrolled(dy: number, inCard = false): void {
    if (inCard) return;
    if (Math.abs(dy) > HOVER_SCROLL_PX) this.close();
  }

  private show(target: T, key: string, keyboard: boolean): void {
    this.clearHide();
    this.shownKey = key;
    this.keyboard = keyboard;
    this.overLink = !keyboard;
    this.overCard = false;
    this.ctrlW = false;
    this.onShow(target, keyboard);
  }

  private closeNow(viaGrace: boolean): void {
    // The grace ending leaves another link's pending card alone (the
    // pointer moved on to it); a close-at-once drops it too.
    if (!viaGrace) this.clearPending();
    this.clearHide();
    this.ctrlW = false;
    if (this.shownKey == null) return;
    this.shownKey = null;
    this.keyboard = false;
    this.overLink = false;
    this.overCard = false;
    if (viaGrace) this.closedAt = this.now();
    this.onHide();
  }

  private maybeGrace(): void {
    if (this.shownKey == null || this.keyboard || this.overLink || this.overCard || this.hideTimer != null) return;
    this.startGrace();
  }

  private startGrace(): void {
    this.hideTimer = this.timers.set(() => {
      this.hideTimer = null;
      this.closeNow(true);
    }, this.grace);
  }

  private clearPending(): void {
    if (this.showTimer != null) this.timers.clear(this.showTimer);
    this.showTimer = null;
    this.pend = null;
  }

  private clearHide(): void {
    if (this.hideTimer != null) this.timers.clear(this.hideTimer);
    this.hideTimer = null;
  }
}

// ---- safe zone (pointer travelling from the link to the card) -----------------

export interface Pt {
  x: number;
  y: number;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function cross(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** `p` inside (or on) the triangle a-b-c. */
export function inTriangle(p: Pt, a: Pt, b: Pt, c: Pt): boolean {
  const d1 = cross(a, b, p);
  const d2 = cross(b, c, p);
  const d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** The band between the link and the card (the vertical gap, spanning
 *  both boxes horizontally), `pad` px of slack all round. */
export function inGap(p: Pt, link: Box, card: Box, pad = 6): boolean {
  const above = card.bottom <= link.top;
  const top = above ? card.bottom : link.bottom;
  const bottom = above ? link.top : card.top;
  if (bottom < top) return false;
  const left = Math.min(link.left, card.left) - pad;
  const right = Math.max(link.right, card.right) + pad;
  return p.x >= left && p.x <= right && p.y >= top - pad && p.y <= bottom + pad;
}

/**
 * The pointer at `p` is on its way from `origin` (where it left the
 * link) to the card: inside the gap band, or inside the triangle from
 * the origin to the card's near edge (widened by `pad`).
 */
export function inSafeZone(p: Pt, origin: Pt, link: Box, card: Box, pad = 8): boolean {
  if (inGap(p, link, card)) return true;
  const below = card.top >= origin.y;
  const y = below ? card.top : card.bottom;
  return inTriangle(p, origin, { x: card.left - pad, y }, { x: card.right + pad, y });
}

/** Strip a leading YAML frontmatter block. */
export function stripFrontmatter(src: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/.exec(src);
  return m ? src.slice(m[0].length) : src;
}

/**
 * The first `lines` lines of a note body (frontmatter dropped, leading
 * blank lines skipped). A fence left open at the cut is closed so the
 * rest of the card does not turn into code.
 */
export function previewExcerpt(body: string, lines = EXCERPT_LINES): { text: string; truncated: boolean } {
  const all = stripFrontmatter(body ?? '').replace(/^\s*\n/, '').split('\n');
  const truncated = all.length > lines;
  const cut = all.slice(0, lines);
  let fence: string | null = null;
  for (const l of cut) {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (!m) continue;
    if (fence == null) fence = m[1];
    else if (m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
  }
  if (fence) cut.push(fence);
  return { text: cut.join('\n').trimEnd(), truncated };
}

/** Relative "updated" label in pt-BR (`agora`, `há 5 min`, `há 3 dias`, `1 jan`). */
export function updatedLabel(iso: string | null | undefined, now: number = Date.now()): string {
  return relTime(iso, now);
}
