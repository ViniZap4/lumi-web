// Something asked for with the keyboard whose chunk is still on its way (the
// palette, the context menu, the first `:lumirun`) owns the keyboard already:
// nothing typed meanwhile reaches the note, vim or the view under it.

import { keepKey } from './palette.ts';
import { toasts } from './toasts.svelte.ts';
import tS from './i18n/catalog/shell.ts';

/** Say "abrindo…" after this. */
export const SLOW_MS = 500;
/** Give the keyboard back after this: the chunk is not coming. */
export const GIVE_UP_MS = 10_000;

interface Hold {
  load: () => Promise<unknown>;
  /** What was typed goes here (lib/palette.ts typedAhead); left out, it is dropped. */
  keys?: string[];
  /** A key was added to `keys`. */
  onkey?: () => void;
  /** Esc, a click elsewhere, a failed load or one that takes too long. */
  giveUp: () => void;
}

/** Holds the keyboard until the returned function is called. */
export function holdKeyboard({ load, keys = [], onkey, giveUp }: Hold): () => void {
  let on = true;
  let slowToast = 0;
  keys.length = 0;

  const keydown = (e: KeyboardEvent): void => {
    // Saving stays with the editor (else the browser's own dialog opens).
    if ((e.ctrlKey || e.metaKey) && e.key === 's') return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      return giveUp();
    }
    const n = keys.length;
    // The browser keeps its shortcuts (reload, copy).
    if (keepKey(keys, e)) e.preventDefault();
    if (keys.length > n) onkey?.();
  };
  // Text that comes without a key of its own: paste, an IME, dictation.
  const text = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'paste') keys.push('Unidentified');
  };
  const failed = (): void => {
    if (!on) return;
    giveUp();
    toasts.push(tS.toast.loadFailed, 'warn');
  };

  window.addEventListener('keydown', keydown, true);
  window.addEventListener('beforeinput', text, true);
  window.addEventListener('paste', text, true);
  window.addEventListener('pointerdown', giveUp, true);
  // The toast stack is the live region: a screen reader hears it too.
  const slow = setTimeout(() => (slowToast = toasts.push(tS.toast.opening, 'info', 0)), SLOW_MS);
  const late = setTimeout(failed, GIVE_UP_MS);
  load().catch(failed);

  return () => {
    on = false;
    clearTimeout(slow);
    clearTimeout(late);
    // Not in here: an effect's cleanup reads the list as it was before, and
    // would drop a toast that came with it (the failed load's).
    if (slowToast) queueMicrotask(() => toasts.dismiss(slowToast));
    window.removeEventListener('keydown', keydown, true);
    window.removeEventListener('beforeinput', text, true);
    window.removeEventListener('paste', text, true);
    window.removeEventListener('pointerdown', giveUp, true);
  };
}
