// Keys pressed while the palette's (or the menu's) chunk still loads.
import { describe, expect, it } from 'vitest';
import { keepKey, typedAhead } from './palette.ts';

type Mods = Partial<Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'repeat' | 'isComposing'>>;
const ev = (key: string, mods: Mods = {}) => ({ key, ...mods }) as KeyboardEvent;
const kept = (...evs: Array<string | KeyboardEvent>) => {
  const keys: string[] = [];
  for (const e of evs) keepKey(keys, typeof e === 'string' ? ev(e) : e);
  return keys;
};
const after = (...evs: Array<string | KeyboardEvent>) => typedAhead(kept(...evs));
const LOST = 'Unidentified';

describe('typed ahead of the palette', () => {
  it('characters are the query; Backspace takes the last one, and then a letter is a search', () => {
    expect(after('a', 'b', 'Backspace', 'c')).toEqual({ chars: ['a', 'c'], press: [], edited: true, lost: false });
    expect(after('x', 'Backspace', 'u')).toMatchObject({ chars: ['u'], edited: true });
    expect(after('Backspace', 'u')).toMatchObject({ chars: ['u'], edited: false });
  });
  it('moves after the last character and Enter are pressed on the list', () => {
    expect(after('ArrowDown', 'a', 'Tab', ev('Tab', { shiftKey: true }), 'PageDown', 'PageUp', 'ArrowUp', 'Enter')).toMatchObject({
      chars: ['a'],
      press: ['Tab', 'Shift+Tab', 'PageDown', 'PageUp', 'ArrowUp', 'Enter'],
    });
  });
  it('erasing a character drops the moves on the list it gave; erasing nothing drops nothing', () => {
    expect(after('a', 'b', 'ArrowDown', 'Backspace', 'ArrowUp').press).toEqual(['ArrowUp']);
    expect(after('ArrowDown', 'Backspace', 'Enter').press).toEqual(['ArrowDown', 'Enter']);
  });
  it('nothing is added after Enter; an Enter alone or held down is ignored', () => {
    expect(after('a', 'Enter', 'b', 'Backspace')).toMatchObject({ chars: ['a'], press: ['Enter'] });
    expect(after('Enter', 'a')).toMatchObject({ chars: ['a'], press: [] });
    expect(after('a', ev('Enter', { repeat: true })).press).toEqual([]);
    expect(typedAhead(['Enter'], 'n').press).toEqual(['Enter']); // `Space n`, Enter
  });
  it('the letters the editor typed are erased like the others', () => {
    expect(typedAhead(['Backspace', 't'], 't')).toMatchObject({ chars: ['t'], edited: true });
    expect(typedAhead(['k'], 'n')).toMatchObject({ chars: ['n', 'k'], edited: false });
    expect(typedAhead(['Backspace', 'Enter'], 'n')).toMatchObject({ chars: [], press: [] });
  });
  it('once something could not be kept, no Enter counts', () => {
    for (const e of [ev('d', { ctrlKey: true }), ev('n', { ctrlKey: true }), ev('Dead'), ev('Process'), ev('a', { isComposing: true }), ev('@', { ctrlKey: true, altKey: true }), ev('ł', { altKey: true }), ev('ArrowLeft'), ev('Home')]) {
      expect(after('a', e, 'b', 'Enter'), e.key).toEqual({ chars: ['a', 'b'], press: [], edited: false, lost: true });
    }
  });
  it('the key that opened it, held down, is not its text', () => {
    expect(kept(ev(' ', { repeat: true }), ev(' ', { repeat: true }), 'a', ev('a', { repeat: true }))).toEqual(['a', 'a']);
  });
  it('Delete is taken and does nothing; the browser keeps its shortcuts', () => {
    const keys: string[] = [];
    expect([ev('Shift'), ev('F5'), ev('r', { ctrlKey: true }), ev('c', { metaKey: true }), ev('ArrowLeft', { altKey: true }), ev('i', { metaKey: true, altKey: true })].map((e) => keepKey(keys, e))).toEqual([false, false, false, false, false, false]);
    expect(keys).toEqual([]);
    expect(keepKey(keys, ev('Delete'))).toBe(true);
    expect(typedAhead([...keys, 'a', 'Enter'])).toMatchObject({ lost: false, press: ['Enter'] });
    expect(kept(ev('Dead'))).toEqual([LOST]);
  });
});
