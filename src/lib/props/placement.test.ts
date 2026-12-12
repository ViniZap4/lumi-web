// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteProps, railed, RAIL_MIN } from './placement.svelte.ts';

describe('note properties placement (SPEC-QUADRO-VIVO §11.1)', () => {
  it('the grid opens in place unless the device chose Lateral', () => {
    expect(railed('line', { panel: false, width: 2000 })).toBe(false);
    expect(railed('lateral', { panel: false, width: RAIL_MIN })).toBe(true);
    expect(railed('lateral', { panel: false, width: RAIL_MIN - 1 })).toBe(false);
  });
  it('the panel never takes the rail, except full screen from 720 px', () => {
    expect(railed('lateral', { panel: true, width: 2000 })).toBe(false);
    expect(railed('lateral', { panel: true, zoomed: true, width: 720 })).toBe(true);
    expect(railed('lateral', { panel: true, zoomed: true, width: 719 })).toBe(false);
  });
  it('open / closed is per context, closed by default, remembered', () => {
    expect(noteProps.isOpen('panel')).toBe(false);
    noteProps.toggle('panel');
    expect(noteProps.isOpen('panel')).toBe(true);
    expect(noteProps.isOpen('note')).toBe(false);
    expect(localStorage.getItem('lumi.note.props.open:panel')).toBe('1');
    noteProps.toggle('panel');
  });
});
