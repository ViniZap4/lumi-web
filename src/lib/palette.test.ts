// Keys pressed while the palette's chunk still loads.
import { describe, expect, it } from 'vitest';
import { typeAhead, typedAhead } from './palette.ts';

const after = (...keys: string[]) => {
  const kept: string[] = [];
  keys.forEach((k) => typeAhead(kept, k));
  return typedAhead(kept);
};
describe('typed ahead of the palette', () => {
  it('characters are the query; Backspace takes the last one', () => {
    expect(after('a', 'b', 'Backspace', 'c')).toEqual({ chars: ['a', 'c'], press: [] });
    expect(after('Backspace')).toEqual({ chars: [], press: [] });
  });
  it('arrows after the last character and Enter are pressed on the list', () => {
    expect(after('ArrowDown', 'a', 'ArrowDown', 'ArrowUp', 'Enter')).toEqual({ chars: ['a'], press: ['ArrowDown', 'ArrowUp', 'Enter'] });
    expect(after('Enter')).toEqual({ chars: [], press: ['Enter'] });
  });
  it('nothing is added after Enter, and other keys are not taken', () => {
    expect(after('a', 'Enter', 'b', 'Backspace')).toEqual({ chars: ['a'], press: ['Enter'] });
    expect(['Tab', 'Shift', 'F5', 'Escape'].map((k) => typeAhead([], k))).toEqual([false, false, false, false]);
  });
});
