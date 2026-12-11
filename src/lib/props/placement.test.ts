import { describe, expect, it } from 'vitest';
import { propsContext, propsLayout, PANE_RAIL_MIN } from './placement.svelte.ts';

describe('issue properties placement (SPEC-QUADRO-VIVO §11)', () => {
  it('the docked / floating panel is always the top line, however wide', () => {
    const c = propsContext({ inPanel: true, zoomed: false, width: 2000 });
    expect(c).toBe('panel');
    expect(propsLayout(c, 'rail', true)).toBe('top');
    expect(propsLayout(c, 'rail', false)).toBe('top');
  });
  it('a full-screen panel is a whole note: the preference applies', () => {
    const c = propsContext({ inPanel: true, zoomed: true, width: 900 });
    expect(c).toBe('full');
    expect(propsLayout(c, 'rail', true)).toBe('rail');
    expect(propsLayout(c, 'top', true)).toBe('top');
    expect(propsLayout(c, 'rail', false)).toBe('hidden');
    expect(propsContext({ inPanel: true, zoomed: true, width: 719 })).toBe('panel');
  });
  it('a pane gets the rail from 1100 px', () => {
    expect(PANE_RAIL_MIN).toBe(1100);
    expect(propsContext({ inPanel: false, zoomed: false, width: 1100 })).toBe('full');
    expect(propsContext({ inPanel: false, zoomed: false, width: 1099 })).toBe('panel');
    expect(propsLayout('full', 'rail', true, true)).toBe('rail');
    expect(propsLayout('panel', 'rail', true, true)).toBe('top');
    // a pane of any width honours the hidden state
    expect(propsLayout('panel', 'rail', false, true)).toBe('hidden');
  });
});
