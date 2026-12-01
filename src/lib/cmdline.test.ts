import { describe, it, expect } from 'vitest';
import { openCmdline, setCmdlineOpener, spaceChordStep } from './cmdline.ts';

describe('cmdline', () => {
  it('opens through the registered shell only', () => {
    expect(openCmdline()).toBe(false);
    let n = 0;
    const off = setCmdlineOpener(() => n++);
    expect(openCmdline()).toBe(true);
    expect(n).toBe(1);
    off();
    expect(openCmdline()).toBe(false);
  });

  it('Space ; chord: Space arms, ; opens, anything else replays the Space', () => {
    expect(spaceChordStep(false, '<Space>')).toBe('arm');
    expect(spaceChordStep(false, ';')).toBe('pass');
    expect(spaceChordStep(false, 'j')).toBe('pass');
    expect(spaceChordStep(true, ';')).toBe('cmdline');
    expect(spaceChordStep(true, 'j')).toBe('replay');
    expect(spaceChordStep(true, '<Space>')).toBe('replay');
    expect(spaceChordStep(true, null)).toBe('replay');
  });
});
