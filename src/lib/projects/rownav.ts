// j/k (and arrows) move focus through a view's `[data-row]` elements;
// Enter / v act on the focused row (its own handlers). A Svelte action.

export function rowNav(node: HTMLElement): { destroy(): void } {
  const rows = () => [...node.querySelectorAll<HTMLElement>('[data-row]')].filter((el) => el.offsetParent !== null || el.getClientRects().length);
  const onkey = (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement;
    if (tg.tagName === 'INPUT' || tg.tagName === 'SELECT' || tg.tagName === 'TEXTAREA' || e.metaKey || e.ctrlKey || e.altKey) return;
    const dir = e.key === 'j' || e.key === 'ArrowDown' ? 1 : e.key === 'k' || e.key === 'ArrowUp' ? -1 : 0;
    if (e.key === 'g' || e.key === 'G') {
      const rs = rows();
      const el = e.key === 'G' ? rs[rs.length - 1] : rs[0];
      if (el) {
        e.preventDefault();
        el.focus();
        el.scrollIntoView?.({ block: 'nearest' });
      }
      return;
    }
    if (!dir) return;
    const rs = rows();
    if (!rs.length) return;
    e.preventDefault();
    const cur = rs.findIndex((r) => r === document.activeElement || r.contains(document.activeElement));
    const next = rs[Math.max(0, Math.min(rs.length - 1, cur < 0 ? (dir > 0 ? 0 : rs.length - 1) : cur + dir))];
    next.focus();
    next.scrollIntoView?.({ block: 'nearest' });
  };
  node.addEventListener('keydown', onkey);
  return { destroy: () => node.removeEventListener('keydown', onkey) };
}
