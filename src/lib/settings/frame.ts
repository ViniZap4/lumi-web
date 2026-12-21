// The settings screen is a pane view below the top bar (SPEC-SETTINGS
// §2.1), laid over the shell without unmounting it: the note underneath
// keeps its scroll, mode and session. While it is up, what it covers is
// inert (Tab and screen readers skip it) and the top bar stays usable.

const VIEWS = '.vault-home, .home-view, .vaults-view';

/** Places `node` under the top bar and makes what it covers inert.
 *  `onleave` runs when the top bar is used: whatever it opens belongs to
 *  the view underneath. Returns the undo. */
export function coverView(node: HTMLElement, onleave: () => void): () => void {
  const view = document.querySelector<HTMLElement>(VIEWS);
  const bar = view?.querySelector<HTMLElement>(':scope > .topbar') ?? null;
  const covered: HTMLElement[] = [];
  for (const el of Array.from(view?.children ?? []) as HTMLElement[]) {
    if (el === bar || el.inert) continue;
    el.inert = true;
    covered.push(el);
  }
  const place = () => {
    // Modo zen hides the bar: then the screen has the whole window.
    const shown = bar && getComputedStyle(bar).visibility !== 'hidden';
    node.style.top = `${shown ? Math.max(0, bar.getBoundingClientRect().bottom) : 0}px`;
  };
  place();
  window.addEventListener('resize', place);
  const onbar = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, a[href]')) onleave();
  };
  bar?.addEventListener('click', onbar, true);
  return () => {
    window.removeEventListener('resize', place);
    bar?.removeEventListener('click', onbar, true);
    for (const el of covered) el.inert = false;
  };
}
