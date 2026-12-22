// A tab left open over a deploy asks for chunks that are gone: every first
// use of a part of lumi fails until the page reloads. Offer that, never do
// it: the person may have work here that was not sent.

import { toasts } from './toasts.svelte.ts';
import tS from './i18n/catalog/shell.ts';

/** Failures this close together are one (the idle preload asks for many). */
const SAME_MS = 1000;
/** A failure older than this says nothing about the next one. */
const FORGET_MS = 10 * 60_000;
const ANSWER_MS = 8000;

/** The entry script, whose hashed name changes with every build. */
const entry = (html: string): string | null => /<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/.exec(html)?.[1] ?? null;

/** The server answers, and with another build. Asked as `/`: the service
 *  worker answers `/index.html` with the copy of the build it has. */
async function newBuild(): Promise<boolean> {
  try {
    const res = await fetch('/', { cache: 'no-store', signal: AbortSignal.timeout(ANSWER_MS) });
    const theirs = res.ok ? entry(await res.text()) : null;
    return !!theirs && theirs !== document.querySelector('script[type="module"][src]')?.getAttribute('src');
  } catch {
    return false;
  }
}

/** Listens to Vite's report of a chunk that did not load; the second time,
 *  the toast with "Recarregar". */
export function installReloadOffer(reload: () => void = () => location.reload()): () => void {
  let first = -Infinity;
  let offer = 0;
  let asking = false;
  /** What was typed or changed in: a capture line, a settings form. The note
   *  is not here: it saves itself, and `beforeunload` asks when it cannot. */
  const fields = new Set<HTMLElement>();
  const oninput = (e: Event): void => {
    for (const f of fields) if (!f.isConnected) fields.delete(f);
    const f = e.target as HTMLElement;
    if (!f.closest(':is([data-pane], [data-leaf]) .cm-content')) fields.add(f);
  };
  const unsaved = (): boolean => [...fields].some((f) => f.isConnected && (f as HTMLInputElement).value !== '');

  const press = (): void => {
    if (!unsaved()) return reload();
    offer = toasts.push(tS.toast.reloadLoses, 'warn', 0, [{ label: tS.toast.reloadAnyway, run: reload }]);
  };
  const failed = async (): Promise<void> => {
    // Without a network a reload helps nothing, and may lose the page.
    if (navigator.onLine === false) return;
    const since = Date.now() - first;
    if (since > FORGET_MS) first = Date.now();
    if (since > FORGET_MS || since < SAME_MS || asking || toasts.list.some((t) => t.id === offer)) return;
    asking = true;
    const yes = await newBuild();
    asking = false;
    // As a list: a toast that stays needs its dismiss button.
    if (yes) offer = toasts.push(tS.toast.outdated, 'warn', 0, [{ label: tS.toast.reload, run: press }]);
  };
  window.addEventListener('vite:preloadError', failed);
  window.addEventListener('input', oninput, true);
  return () => {
    window.removeEventListener('vite:preloadError', failed);
    window.removeEventListener('input', oninput, true);
  };
}
