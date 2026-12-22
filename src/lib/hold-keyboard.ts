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
  giveUp: (why: 'esc' | 'click' | 'failed') => void;
}

/** No listener stops a dead key or an IME that composes in the text: the
 *  focus waits right after the editor, where a screen reader stays in its
 *  place and hears "abrindo…". Returns what gives it back; the editor kept
 *  its caret. */
function leaveText(): () => void {
  const text = document.activeElement as HTMLElement | null;
  if (!text?.matches('.cm-content')) return () => {};
  const wait = document.createElement('div');
  wait.tabIndex = -1;
  wait.setAttribute('role', 'group');
  wait.setAttribute('aria-label', tS.toast.opening);
  wait.style.cssText = 'position:absolute;width:1px;height:1px;outline:none';
  text.closest('.cm-editor')?.after(wait);
  wait.focus({ preventScroll: true });
  return () => {
    // Someone else may have it by now.
    if (document.activeElement === wait) text.focus({ preventScroll: true });
    wait.remove();
  };
}

/** Holds the keyboard until the returned function is called (once or more). */
export function holdKeyboard({ load, keys = [], onkey, giveUp }: Hold): () => void {
  let on = true;
  let slowToast = 0;
  keys.length = 0;
  const back = leaveText();
  const cancel = (why: 'esc' | 'click' | 'failed'): void => {
    release();
    giveUp(why);
  };
  const click = (): void => cancel('click');

  const keydown = (e: KeyboardEvent): void => {
    // Saving stays with the editor (else the browser's own dialog opens).
    if ((e.ctrlKey || e.metaKey) && e.key === 's') return;
    e.stopImmediatePropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      return cancel('esc');
    }
    const n = keys.length;
    // The browser keeps its shortcuts (reload, copy).
    if (keepKey(keys, e)) e.preventDefault();
    if (keys.length > n) onkey?.();
  };
  // Text that comes or goes without a key of its own: paste, cut, dictation.
  const text = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'paste') keys.push('Unidentified');
  };
  const failed = (): void => {
    if (!on) return;
    cancel('failed');
    toasts.push(tS.toast.loadFailed, 'warn');
  };

  window.addEventListener('keydown', keydown, true);
  window.addEventListener('beforeinput', text, true);
  window.addEventListener('paste', text, true);
  window.addEventListener('cut', text, true);
  window.addEventListener('pointerdown', click, true);
  // The toast stack is the live region: a screen reader hears it too.
  const slow = setTimeout(() => (slowToast = toasts.push(tS.toast.opening, 'info', 0)), SLOW_MS);
  const late = setTimeout(failed, GIVE_UP_MS);
  load().catch(failed);

  function release(): void {
    if (!on) return;
    on = false;
    clearTimeout(slow);
    clearTimeout(late);
    // Not in here: an effect's cleanup reads the list as it was before, and
    // would drop a toast that came with it (the failed load's).
    if (slowToast) queueMicrotask(() => toasts.dismiss(slowToast));
    window.removeEventListener('keydown', keydown, true);
    window.removeEventListener('beforeinput', text, true);
    window.removeEventListener('paste', text, true);
    window.removeEventListener('cut', text, true);
    window.removeEventListener('pointerdown', click, true);
    back();
  }
  return release;
}
