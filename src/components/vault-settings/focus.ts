/** Focus on what a press has just opened (Svelte's `autofocus` does nothing
 *  while something else has the focus). `select`: with its text selected. */
export function takeFocus(node: HTMLElement, select = false): void {
  node.focus();
  if (select && node instanceof HTMLInputElement) node.select();
}

/** A control that goes with the press on it (a question takes its place, its
 *  row is revoked) would leave the keys to the page, whose Enter goes to
 *  another control. They stay in its row, else the next, else the section.
 *  For what lies in `inside` of `root`; returns the undo. */
export function keepFocus(root: HTMLElement, inside: string): () => void {
  let path: HTMLElement[] = [];
  let index = 0;
  const remember = (e: FocusEvent): void => {
    const t = e.target as HTMLElement;
    path = [];
    if (!t.closest(inside)) return;
    for (let el: HTMLElement | null = t; el && el !== root; el = el.parentElement) path.push(el);
    const row = t.closest('li');
    index = row ? [...(row.parentElement?.children ?? [])].indexOf(row) : 0;
  };
  const gone = new MutationObserver(() => {
    if (document.activeElement !== document.body || !path.length || (path[0]!.isConnected && !path[0]!.matches(':disabled'))) return;
    for (const el of path) {
      if (!el.isConnected || !(el.matches('ul, ol, li, .row') || el.matches(inside))) continue;
      const to = el.matches('ul, ol') ? (el.children[Math.min(index, el.children.length - 1)] as HTMLElement | undefined) : el;
      if (!to) continue;
      if (!to.hasAttribute('tabindex')) to.tabIndex = -1;
      return to.focus({ preventScroll: true });
    }
  });
  root.addEventListener('focusin', remember);
  gone.observe(root, { childList: true, subtree: true });
  return () => {
    root.removeEventListener('focusin', remember);
    gone.disconnect();
  };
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
