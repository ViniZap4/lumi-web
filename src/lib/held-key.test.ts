// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest';
import { heldOnce, installHeldKey } from './held-key.ts';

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

it('in a list, moving goes on and every other key counts once', () => {
  const held = (key: string, o: KeyboardEventInit = {}, also = '') => heldOnce(new KeyboardEvent('keydown', { key, repeat: true, cancelable: true, ...o }), also);
  for (const k of ['j', 'k', 'h', 'l', 'ArrowDown', 'PageUp', 'Home', 'Tab']) expect(held(k)).toBe(false);
  for (const k of ['d', 'u', 'f']) expect(held(k, { ctrlKey: true })).toBe(false);
  for (const k of ['x', 'p', 'd', 'u', '.', 'Enter', ' ', 'J', 'ç']) expect(held(k)).toBe(true);
  expect(held('v', { ctrlKey: true })).toBe(true);
  expect(held('J', {}, 'JK')).toBe(false);
  // Else ⌃w, then Shift held before H, would lose its ⌃w; and the browser zooms.
  for (const k of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock']) expect(held(k)).toBe(false);
  for (const k of ['w', '+', '-', '=', '0']) expect(held(k, { ctrlKey: true })).toBe(false);
  expect(held('+')).toBe(true);
  expect(held('r', { metaKey: true })).toBe(false);
  expect(heldOnce(new KeyboardEvent('keydown', { key: 'x' }))).toBe(false);
});
