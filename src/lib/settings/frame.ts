// The settings screen is a pane view below the top bar (SPEC-SETTINGS
// §2.1), laid over the shell without unmounting it: the note underneath
// keeps its scroll, mode and session. While it is up, what it covers is
// inert (Tab and screen readers skip it) and the top bar stays usable. So do
// the toasts, which lie over the screen: one may ask something ("Recarregar
// mesmo assim").

const VIEWS = '.vault-home, .home-view, .vaults-view';

/** Places `node` under the top bar and makes what it covers inert, also
 *  when the view underneath changes (another book, Início leaving).
 *  `onleave` runs when the top bar is used: whatever it opens belongs to
 *  the view underneath. When it says no (edits to ask about), the click
 *  goes nowhere. Returns the undo. */
export function coverView(node: HTMLElement, onleave: () => boolean): () => void {
  const covered = new Set<HTMLElement>();
  const views = () => [...document.querySelectorAll<HTMLElement>(VIEWS)];
  const barOf = (v: HTMLElement) => v.querySelector<HTMLElement>(':scope > .topbar');
  const place = () => {
    // Modo zen hides the bar: then the screen has the whole window.
    const bar = views().map(barOf).find((b) => b) ?? null;
    const shown = bar && getComputedStyle(bar).visibility !== 'hidden';
    const top = `${shown ? Math.max(0, bar.getBoundingClientRect().bottom) : 0}px`;
    if (node.style.top !== top) node.style.top = top;
  };
  const cover = () => {
    for (const v of views()) {
      const bar = barOf(v);
      for (const el of Array.from(v.children) as HTMLElement[]) {
        if (el === bar || el.inert || el.matches('.toast-stack')) continue;
        el.inert = true;
        covered.add(el);
      }
    }
    place();
  };
  cover();
  const watch = new MutationObserver((ms) => {
    if (ms.some((m) => !node.contains(m.target) && (m.target as HTMLElement).matches?.(`body, ${VIEWS}, :has(> :is(${VIEWS}))`))) cover();
  });
  watch.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', place);
  const onbar = (e: MouseEvent) => {
    const el = e.target as HTMLElement;
    if (!node.contains(el) && el.closest(':is(.vault-home, .home-view, .vaults-view) > .topbar') && el.closest('button, a[href]') && !onleave()) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  document.addEventListener('click', onbar, true);
  return () => {
    watch.disconnect();
    window.removeEventListener('resize', place);
    document.removeEventListener('click', onbar, true);
    for (const el of covered) el.inert = false;
  };
}
