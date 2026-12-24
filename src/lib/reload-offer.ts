// A tab left open over a deploy asks for chunks that are gone: every first
// use of a part of lumi fails until the page reloads. Offer that, never do
// it: the person may have work here that was not sent.

import { toasts } from './toasts.svelte.ts';
import { hasUnsaved, isSaving, saved } from './unsaved.ts';
import tS from './i18n/catalog/shell.ts';

/** Failures this close together are one (the idle preload asks for many). */
const SAME_MS = 1000;
/** A failure older than this says nothing about the next one. */
const FORGET_MS = 10 * 60_000;
const MISSING = 'part-missing';
const ANSWER_MS = 8000;
/** How long a reload waits for the writes on their way. */
const SAVE_MS = 5000;

/** Where text is typed: no switches, lists or search boxes, nor a view that
 *  answers for its own fields (lib/unsaved.ts). */
const DRAFT = 'textarea, input:not([type]), input[type=text], input[type=url], input[type=email], [contenteditable]';
const NO_DRAFT = '[role=combobox], [data-no-draft], [data-pane] .cm-content, [data-leaf] .cm-content';

/** The entry script, whose hashed name changes with every build. Only of a
 *  page of lumi (index.html): a login page may answer at the same address. */
const entry = (html: string): string | null =>
  /<meta name="application-name" content="lumi"/.test(html) ? (/<script[^>]*\btype="module"[^>]*\bsrc="([^"]+)"/.exec(html)?.[1] ?? null) : null;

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

let current: (() => Promise<void>) | null = null;
/** The reload somebody asked for: writes on their way go first, and text that
 *  is only here is asked about ("Recarregar mesmo assim"). */
export const reloadSafely = (): void => void (current ? current() : location.reload());
/** Asking again is no use. Chromium remembers a failed import until the page
 *  reloads; elsewhere a second failure in a row says as much. Without a
 *  network a reload helps nothing either. */
export const onlyReloadHelps = (failures: number): boolean => navigator.onLine !== false && (failures > 1 || 'userAgentData' in navigator);

/** Listens to Vite's report of a chunk that did not load; the second time,
 *  the toast with "Recarregar". The first time already for one that nothing
 *  asks for again soon (`part-missing`, the editor's session). */
export function installReloadOffer(reload: () => void = () => location.reload()): () => void {
  let first = -Infinity;
  let offer = 0;
  let asking = false;
  /** Where something was typed: a capture line, a comment. The note is not
   *  here: it saves itself, and `beforeunload` asks when it cannot. */
  const fields = new Set<HTMLElement>();
  const oninput = (e: Event): void => {
    for (const f of fields) if (!f.isConnected) fields.delete(f);
    const f = e.target as HTMLElement;
    if (f.matches(DRAFT) && !f.closest(NO_DRAFT)) fields.add(f);
  };
  const unsaved = (): boolean => hasUnsaved() || [...fields].some((f) => f.isConnected && (f as HTMLInputElement).value !== '');

  const ask = (text: string): void => {
    offer = toasts.push(text, 'warn', 0, [{ label: tS.toast.reloadAnyway, run: reload }]);
  };
  const press = async (): Promise<void> => {
    // A field that saves when it is left: a click on the toast left it, the
    // keyboard or a hint may not have. Its write goes before the reload.
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.matches('input, textarea, select')) at.blur();
    let end: Awaited<ReturnType<typeof saved>> = 'saved';
    if (isSaving()) {
      offer = toasts.push(tS.toast.reloadSaving, 'info', 0);
      end = await saved(SAVE_MS);
      toasts.dismiss(offer);
    }
    if (end === 'late') ask(tS.toast.reloadLate);
    else if (end === 'failed' || unsaved()) ask(tS.toast.reloadLoses);
    else reload();
  };
  current = press;
  const failed = async (e: Event): Promise<void> => {
    const now = e.type === MISSING;
    // Without a network a reload helps nothing, and may lose the page.
    if (navigator.onLine === false) return;
    const since = Date.now() - first;
    if (since > FORGET_MS) first = Date.now();
    if ((!now && (since > FORGET_MS || since < SAME_MS)) || asking || toasts.list.some((t) => t.id === offer)) return;
    asking = true;
    const yes = await newBuild();
    asking = false;
    // As a list: a toast that stays needs its dismiss button.
    if (yes) offer = toasts.push(tS.toast.outdated, 'warn', 0, [{ label: tS.toast.reload, run: () => void press() }]);
  };
  window.addEventListener('vite:preloadError', failed);
  window.addEventListener(MISSING, failed);
  window.addEventListener('input', oninput, true);
  return () => {
    if (current === press) current = null;
    window.removeEventListener('vite:preloadError', failed);
    window.removeEventListener(MISSING, failed);
    window.removeEventListener('input', oninput, true);
  };
}
