import { describe, expect, it } from 'vitest';
import { modeOf, modeStep, scrollFraction, scrollTopFor } from './restore.ts';
import { NavHistory } from './history.ts';

describe('history restore', () => {
  it('scroll round-trips as a fraction of the extent', () => {
    const f = scrollFraction(450, 1500, 500);
    expect(f).toBeCloseTo(0.45);
    expect(scrollTopFor(f!, 1500, 500)).toBe(450);
    // The page grew meanwhile: the same relative place.
    expect(scrollTopFor(f!, 2500, 500)).toBe(900);
    expect(scrollFraction(0, 400, 500)).toBeNull();
    expect(scrollTopFor(2, 1500, 500)).toBe(1000);
  });
  it('modes: what to do to reach the stored one', () => {
    expect(modeOf(false, 'live')).toBe('reader');
    expect(modeOf(true, 'source')).toBe('source');
    expect(modeStep('reader', true)).toBe('exit');
    expect(modeStep('reader', false)).toBeNull();
    expect(modeStep('live', false)).toBe('enter');
    expect(modeStep('source', true)).toBeNull();
    expect(modeStep('board', true)).toBeNull();
    expect(modeStep(null, true)).toBeNull();
  });
  it('an entry keeps its scroll and mode while the pane keeps showing it', () => {
    const h = new NavHistory();
    h.push({ key: 'a', title: 'A', mode: 'reader' });
    h.remember(0.4);
    h.setMode('source');
    h.push({ key: 'a', title: 'A' }); // the same address pushed again
    expect(h.current).toMatchObject({ scroll: 0.4, mode: 'source' });
    h.push({ key: 'b', title: 'B', mode: 'reader' });
    h.back();
    expect(h.current).toMatchObject({ key: 'a', scroll: 0.4, mode: 'source' });
  });
});
