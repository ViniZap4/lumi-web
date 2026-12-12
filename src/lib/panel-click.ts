// The DOM half of a double click in the panel's rendered body
// (SPEC-QUADRO-VIVO §11 "Reading first"): the clicked block (`data-line`,
// lib/markdown.ts) and the text around the click; panel-body.ts
// `spotOffset` finds it in the source.

import type { ClickSpot } from './panel-body.ts';

/** `root` is the rendered body: the block is its outermost `[data-line]`
 *  ancestor of the click, never a transcluded note's inner block (whose
 *  lines are another note's). */
export function clickSpot(e: MouseEvent, source: string, root: HTMLElement): ClickSpot | null {
  let block: HTMLElement | null = null;
  for (let el = e.target as HTMLElement | null; el && el !== root; el = el.parentElement) if (el.dataset?.line != null) block = el;
  if (!block) return null;
  const line = Number(block.dataset.line);
  if (!Number.isFinite(line)) return null;
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null };
  const cp = doc.caretPositionFromPoint?.(e.clientX, e.clientY) ?? null;
  const cr = cp ? null : (document.caretRangeFromPoint?.(e.clientX, e.clientY) ?? null);
  const node = cp?.offsetNode ?? cr?.startContainer ?? null;
  const off = cp?.offset ?? cr?.startOffset ?? 0;
  const data = node && node.nodeType === Node.TEXT_NODE ? (node as Text).data : '';
  return { line, lineText: source.split('\n')[line] ?? '', after: data.slice(off, off + 16), before: data.slice(Math.max(0, off - 16), off) };
}
