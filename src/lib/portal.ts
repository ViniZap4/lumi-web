// Moves an element into another container while `target` resolves to
// one, and back to where it was rendered when it stops resolving.
// Used by the single-pane note bar: its markup (and state) stays in the
// pane component, but it shows inside the shell's top bar, so the top
// row is one bar in line with the window controls.

export type PortalTarget = string | HTMLElement | null | undefined;

function resolve(t: PortalTarget): HTMLElement | null {
  if (!t) return null;
  if (typeof t !== 'string') return t;
  return typeof document !== 'undefined' ? document.querySelector<HTMLElement>(t) : null;
}

export function portal(node: HTMLElement, target: PortalTarget) {
  // A comment marks the home position so the node can return to it.
  const home = document.createComment('portal-home');
  node.parentNode?.insertBefore(home, node);

  function apply(t: PortalTarget): void {
    const dest = resolve(t);
    if (dest) {
      if (node.parentNode !== dest) dest.appendChild(node);
      node.dataset.portaled = '';
    } else {
      if (home.parentNode && node.previousSibling !== home) home.parentNode.insertBefore(node, home.nextSibling);
      delete node.dataset.portaled;
    }
  }

  apply(target);
  return {
    update: apply,
    destroy() {
      node.remove();
      home.remove();
    },
  };
}
