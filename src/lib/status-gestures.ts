// Marker gestures shared by every surface that draws task statuses
// (SPEC-PROJECTS §2.3): a click advances the status, a right-click or a
// long-press (500 ms, touch/pen) opens the status picker.

export const LONG_PRESS_MS = 500;

/**
 * Delegated long-press on `root` for elements matching `selector`.
 * Calls `onpress(el, x, y)`; the click that follows the press is
 * swallowed so it does not also advance the status. Returns a cleanup.
 */
export function delegateLongPress(root: HTMLElement, selector: string, onpress: (el: HTMLElement, x: number, y: number) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let start: { x: number; y: number } | null = null;
  let fired = false;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    start = null;
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(selector);
    if (!el || !root.contains(el)) return;
    fired = false;
    start = { x: e.clientX, y: e.clientY };
    timer = setTimeout(() => {
      timer = null;
      fired = true;
      onpress(el, start?.x ?? e.clientX, start?.y ?? e.clientY);
    }, LONG_PRESS_MS);
  };
  const move = (e: PointerEvent) => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) cancel();
  };
  const click = (e: MouseEvent) => {
    if (!fired) return;
    fired = false;
    e.preventDefault();
    e.stopPropagation();
  };
  root.addEventListener('pointerdown', down);
  root.addEventListener('pointermove', move);
  root.addEventListener('pointerup', cancel);
  root.addEventListener('pointercancel', cancel);
  root.addEventListener('click', click, true);
  return () => {
    cancel();
    root.removeEventListener('pointerdown', down);
    root.removeEventListener('pointermove', move);
    root.removeEventListener('pointerup', cancel);
    root.removeEventListener('pointercancel', cancel);
    root.removeEventListener('click', click, true);
  };
}

/** The status a rendered marker shows (reader HTML): its li's
 *  `data-st-cp` / `data-mod`, else the GFM box state. */
export function renderedMarkerState(box: HTMLElement): { symbol: string; modifier: string } {
  const li = box.closest('li');
  const cp = li?.getAttribute('data-st-cp');
  const symbol = cp ? String.fromCharCode(Number(cp)) : (box as HTMLInputElement).checked ? 'x' : ' ';
  return { symbol, modifier: li?.getAttribute('data-mod') ?? '' };
}
