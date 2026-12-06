// Windowing for the project view's lists (PERF-BUDGETS §3.6: 5 000 issues,
// first paint ≤ 100 ms, 60 fps scroll): fixed row height, only the rows in
// view plus an overscan are in the DOM. Pure.

export interface Window {
  start: number;
  end: number;
}

/** The rows [start, end) to render for a scroll offset. */
export function windowOf(scrollTop: number, viewport: number, count: number, rowH: number, overscan = 8): Window {
  if (count <= 0 || rowH <= 0) return { start: 0, end: 0 };
  const first = Math.floor(Math.max(0, scrollTop) / rowH);
  const visible = Math.ceil(Math.max(viewport, rowH) / rowH);
  return { start: Math.max(0, first - overscan), end: Math.min(count, first + visible + overscan) };
}

/** The scrollTop that brings row `i` fully into view (null: already in view). */
export function scrollFor(i: number, scrollTop: number, viewport: number, rowH: number, pad = 0): number | null {
  const top = i * rowH - pad;
  const bottom = (i + 1) * rowH + pad;
  if (top < scrollTop) return Math.max(0, top);
  if (bottom > scrollTop + viewport) return bottom - viewport;
  return null;
}
