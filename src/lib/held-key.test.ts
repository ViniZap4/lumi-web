// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { installHeldKey } from './held-key.ts';

let stop: () => void;
beforeEach(() => {
  document.body.innerHTML = '<button>Revogar</button><form><input id="t"><input id="p" type="password"></form><textarea></textarea><div class="cm-content" contenteditable="true"></div>';
  stop = installHeldKey();
});
afterEach(() => stop());
const press = (sel: string, key: string, repeat: boolean) => {
  const e = new KeyboardEvent('keydown', { key, repeat, bubbles: true, cancelable: true });
  document.querySelector(sel)!.dispatchEvent(e);
  return e.defaultPrevented;
};

it('a held Enter never presses a button nor sends a form (signing in) again; the first one does', () => {
  for (const sel of ['button', '#t', '#p']) {
    expect(press(sel, 'Enter', false)).toBe(false);
    expect(press(sel, 'Enter', true)).toBe(true);
  }
});

it('text goes on: Enter in a text, any other key everywhere', () => {
  for (const sel of ['textarea', '.cm-content']) expect(press(sel, 'Enter', true)).toBe(false);
  expect(press('#t', ' ', true)).toBe(false);
  expect(press('button', 'j', true)).toBe(false);
});
