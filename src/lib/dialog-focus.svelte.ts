// A dialog owns the keyboard from the key or click that asks for it. While
// its chunk loads the keys are held (lib/hold-keyboard.ts); what was typed
// goes to its text field once that has the focus, or to nobody. Never to the
// view behind.

import { tick, untrack } from 'svelte';
import { holdKeyboard } from './hold-keyboard.ts';
import type { LazyComponent } from '../views/vault/lazy.svelte.ts';

/** `use:focusFirst` on the field a dialog starts at. The `autofocus`
 *  attribute only works while nothing else has the focus, and the row or
 *  button that opened the dialog has it. */
export function focusFirst(node: HTMLElement): void {
  node.focus({ preventScroll: true });
}

/** Fields that hold text (never a checkbox or a radio). */
const TEXT = /^(text|search|url|email|tel|password)$/;

/** Type the kept keys into the dialog's focused text field, up to the first
 *  one that is not text (Tab, Enter: nobody saw what they would do). A
 *  password is typed whole or not at all: a cut one cannot be seen, and a
 *  wrong one counts towards the account's lock. */
export function typeEarly(keys: readonly string[]): void {
  const el = document.activeElement;
  if (!keys.length || !(el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT.test(el.type))) || !el.closest('[role="dialog"]')) return;
  if (el.type === 'password' && keys.some((k) => k.length > 1 && k !== 'Backspace')) return;
  const text: string[] = [];
  for (const k of keys) {
    if (k === 'Backspace') text.pop();
    else if (k.length === 1) text.push(k);
    else break;
  }
  if (!text.length) return;
  el.value += text.join('');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Call while a component initialises, above the dialog's own `{#if}`. */
export function holdForDialog(open: () => unknown, layer: Pick<LazyComponent<unknown>, 'ready' | 'preload'>, close: () => void): void {
  // Before the dialog mounts: it remembers what has the focus then.
  $effect.pre(() => {
    if (!open() || layer.ready) return;
    const keys: string[] = [];
    // It moves the focus: what its listeners read is not ours to follow.
    const release = untrack(() => holdKeyboard({
      load: layer.preload,
      keys,
      // A second click (a double click on the button) still wants the dialog.
      giveUp: (why) => {
        keys.length = 0;
        if (why !== 'click') close();
      },
    }));
    return () => {
      release();
      // Some dialogs take the focus one tick after they mount.
      void tick().then(tick).then(() => {
        if (open()) typeEarly(keys);
      });
    };
  });
}
