// One press, one answer: a key that is held (`event.repeat`) never presses a
// button again. What it opened may have its focus on another button by then.

/** Text that a held Enter or Space goes on writing. */
const writes = (el: HTMLElement | null, key: string): boolean =>
  !!el && (el.matches('textarea') || !!el.closest('[contenteditable]:not([contenteditable="false"])') || (key === ' ' && el.matches('input:not([type=checkbox], [type=radio], [type=button], [type=range])')));

/** A held Enter or Space outside a text. */
export const isHeld = (e: KeyboardEvent): boolean => e.repeat && (e.key === 'Enter' || e.key === ' ') && !writes(e.target as HTMLElement | null, e.key);

/** Keys that go on while they are held: moving and scrolling, plus what the
 *  caller moves with (`also`). Modifiers, ⌃w and the browser's zoom are none
 *  of our actions. */
const moves = (e: KeyboardEvent, also: string): boolean =>
  /^(Arrow|Page)|^(Home|End|Tab|Shift|Control|Alt|AltGraph|Meta|CapsLock)$/.test(e.key) || (e.ctrlKey ? /^[hjkldufbneypw+=0-]$/.test(e.key) : /^[hjkl]$/.test(e.key) || (e.key.length === 1 && also.includes(e.key)));

/** In a list or a page, outside its text fields: a held key that isn't for
 *  moving counts once. Every other key, so that a new one is covered too. */
export function heldOnce(e: KeyboardEvent, also = ''): boolean {
  if (!e.repeat || e.metaKey || moves(e, also)) return false;
  // Space presses a button or a checkbox when it is let go: the browser's.
  if (e.key !== ' ' || !(e.target as HTMLElement | null)?.matches?.('button, input, summary')) e.preventDefault();
  return true;
}

/** For the whole app: buttons, links, and the forms that Enter sends. Space
 *  needs nothing, it presses when it is let go. */
export function installHeldKey(): () => void {
  const stop = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' && isHeld(e) && (e.target as HTMLElement).matches?.('button, a[href], summary, input, select, [role="button"]')) e.preventDefault();
  };
  window.addEventListener('keydown', stop, true);
  return () => window.removeEventListener('keydown', stop, true);
}
