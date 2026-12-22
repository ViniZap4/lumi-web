// @vitest-environment jsdom
//
// While something loads, the editor is not the focused element: a dead key or
// an IME, which no listener can stop, has no text to compose in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdKeyboard } from './hold-keyboard.ts';
import { toasts } from './toasts.svelte.ts';

let editor: HTMLElement;
let release: () => void = () => {};
const giveUp = vi.fn();
const hold = () => (release = holdKeyboard({ load: () => new Promise(() => {}), giveUp }));
const at = () => document.activeElement as HTMLElement;

beforeEach(() => {
  document.body.innerHTML = '<button>antes</button><div data-pane="editor"><div class="cm-editor"><div class="cm-content" contenteditable="true" tabindex="0">um texto</div></div></div><input>';
  editor = document.querySelector<HTMLElement>('.cm-content')!;
  giveUp.mockClear();
});
afterEach(() => {
  release();
  toasts.clear();
});

describe('the focus while the keyboard is held', () => {
  it('waits next to the editor, with a name, in the same pane, and comes back', () => {
    editor.focus();
    hold();
    expect(at()).not.toBe(editor);
    expect(at().closest('[contenteditable]')).toBeNull();
    expect(at().closest('[data-pane]')?.getAttribute('data-pane')).toBe('editor');
    expect(editor.compareDocumentPosition(at()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(at().getAttribute('aria-label')).toBe('abrindo…');
    release();
    expect(at()).toBe(editor);
    expect(document.querySelectorAll('[data-pane] > *')).toHaveLength(1);
  });

  it('is back before what cancels it runs: Esc, and a click, whose own focus wins', () => {
    for (const e of [new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }), new Event('pointerdown', { bubbles: true, cancelable: true })]) {
      editor.focus();
      hold();
      giveUp.mockImplementationOnce(() => expect(at()).toBe(editor));
      at().dispatchEvent(e);
      expect(giveUp).toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(e.type === 'keydown');
      const field = document.querySelector('input')!;
      field.focus();
      release();
      expect(at()).toBe(field);
    }
  });

  it('is not moved from anything but the text, nor taken from who has it since', () => {
    const button = document.querySelector('button')!;
    button.focus();
    hold();
    expect(at()).toBe(button);
    release();
    editor.focus();
    hold();
    button.focus();
    release();
    expect(at()).toBe(button);
  });
});

it('nothing is cut from under it either', () => {
  const under = vi.fn();
  document.body.addEventListener('cut', under);
  hold();
  const e = new Event('cut', { bubbles: true, cancelable: true });
  editor.dispatchEvent(e);
  expect(e.defaultPrevented).toBe(true);
  expect(under).not.toHaveBeenCalled();
  document.body.removeEventListener('cut', under);
});
