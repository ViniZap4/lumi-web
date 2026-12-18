// Heading / block link targets (SPEC-PARTE2 §14): find the heading or
// block a subpath names, in rendered markdown or in the source text,
// and bring it into view with a brief highlight.

import { findHeadingPath, locate, parseSubpath } from '@lumi/lfm/fragment';
import { motionAllowed } from '../motion.ts';

/** Headings of the note itself (not of transcluded fragments). */
function ownHeadings(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('.md-h')).filter((h) => !h.closest('.md-tx-body'));
}

export function headingText(h: Element): string {
  const copy = h.cloneNode(true) as Element;
  copy.querySelectorAll('.md-anchor, .md-h-link').forEach((a) => a.remove());
  return (copy.textContent ?? '').trim();
}

/** The element a subpath (`Título`, `A#B`, `^id`, or a slug) names in `root`. */
export function findTarget(root: HTMLElement, subpath: string): HTMLElement | null {
  const ref = parseSubpath(subpath);
  if (!ref) return null;
  if (ref.kind === 'block') {
    const el = Array.from(root.querySelectorAll<HTMLElement>('[data-block]')).find(
      (e) => e.dataset.block === ref.id && !e.closest('.md-tx-body'),
    );
    return el ?? null;
  }
  const hs = ownHeadings(root);
  const i = findHeadingPath(hs.map((h) => ({ level: Number(h.tagName[1]) || 1, text: headingText(h) })), ref.path);
  if (i >= 0) return hs[i];
  // Legacy in-note anchors (`#h-…` ids).
  return Array.from(root.querySelectorAll<HTMLElement>('[id]')).find((e) => e.id === subpath) ?? null;
}

const FLASH_MS = 1400;

/** Scroll `el` to the top of its scroller and flash it once. */
export function revealElement(el: HTMLElement): void {
  el.scrollIntoView?.({ block: 'start', behavior: motionAllowed() ? 'smooth' : 'auto' });
  if (!motionAllowed()) return;
  el.classList.remove('md-target-flash');
  void el.offsetWidth;
  el.classList.add('md-target-flash');
  setTimeout(() => el.classList.remove('md-target-flash'), FLASH_MS);
}

/** Reveal a subpath in rendered markdown; false when it is not there. */
export function revealInRendered(root: HTMLElement | null, subpath: string): boolean {
  if (!root) return false;
  const el = findTarget(root, subpath);
  if (!el) return false;
  revealElement(el);
  return true;
}

/** 0-based source line a subpath names in `text` (null when absent). */
export function subpathLine(text: string, subpath: string): number | null {
  const ref = parseSubpath(subpath);
  if (!ref) return null;
  const r = locate(text, ref);
  return r ? r.start : null;
}
