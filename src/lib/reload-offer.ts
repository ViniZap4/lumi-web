// A tab left open over a deploy asks for chunks that are gone: every first
// use of a part of lumi fails until the page reloads. Offer that, never do
// it: the person may have work here that was not sent.

import { toasts } from './toasts.svelte.ts';
import tS from './i18n/catalog/shell.ts';

/** Failures this close together are one (the idle preload asks for many). */
const SAME_MS = 1000;

/** Listens to Vite's report of a chunk that did not load; the second time,
 *  the toast with "Recarregar". */
export function installReloadOffer(reload: () => void = () => location.reload()): () => void {
  let first: number | null = null;
  let offer = 0;
  const failed = (): void => {
    // Without a network a reload helps nothing, and may lose the page.
    if (navigator.onLine === false) return;
    const now = Date.now();
    first ??= now;
    if (now - first < SAME_MS || toasts.list.some((t) => t.id === offer)) return;
    offer = toasts.push(tS.toast.outdated, 'warn', 0, { label: tS.toast.reload, run: reload });
  };
  window.addEventListener('vite:preloadError', failed);
  return () => window.removeEventListener('vite:preloadError', failed);
}
