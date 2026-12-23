// One press, one answer: a key that is held (`event.repeat`) never presses a
// button again. What it opened may have its focus on another button by then.

/** Text that a held Enter or Space goes on writing. */
const writes = (el: HTMLElement | null, key: string): boolean =>
  !!el && (el.matches('textarea') || !!el.closest('[contenteditable]:not([contenteditable="false"])') || (key === ' ' && el.matches('input:not([type=checkbox], [type=radio], [type=button], [type=range])')));

/** A held Enter or Space outside a text. */
export const isHeld = (e: KeyboardEvent): boolean => e.repeat && (e.key === 'Enter' || e.key === ' ') && !writes(e.target as HTMLElement | null, e.key);

/** For the whole app: buttons, links, and the forms that Enter sends. Space
 *  needs nothing, it presses when it is let go. */
export function installHeldKey(): () => void {
  const stop = (e: KeyboardEvent): void => {
    if (e.key === 'Enter' && isHeld(e) && (e.target as HTMLElement).matches?.('button, a[href], summary, input, select, [role="button"]')) e.preventDefault();
  };
  window.addEventListener('keydown', stop, true);
  return () => window.removeEventListener('keydown', stop, true);
}
