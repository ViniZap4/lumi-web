/** Focus on what a press has just opened (Svelte's `autofocus` does nothing
 *  while something else has the focus). `select`: with its text selected. */
export function takeFocus(node: HTMLElement, select = false): void {
  node.focus();
  if (select && node instanceof HTMLInputElement) node.select();
}

/** Where the focus goes when the control that had it is gone: `path` are
 *  the elements that held it, nearest first. Its row, else the row that
 *  took its place, else the first control beside it; null: nothing near. */
export function nearestTo(path: readonly HTMLElement[], index: number, stop: HTMLElement | null): HTMLElement | null {
  for (const el of path) {
    if (el === stop) return null;
    if (!el.isConnected) continue;
    if (el.matches('li.row')) return el;
    if (el.closest('li.row')) continue;
    const rows = el.querySelectorAll<HTMLElement>(':scope > li.row');
    const hit = rows[Math.min(index, rows.length - 1)] ?? el.querySelector<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)');
    if (hit) return hit;
  }
  return null;
}
