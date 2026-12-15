// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { panel, type PanelItem } from './panel.svelte.ts';
import { paneLetter, toBody } from './panel-window.ts';

const it1: PanelItem = { vault: 'v', noteID: 'n1', path: 'a.md', title: 'A' };
const it2: PanelItem = { vault: 'v', noteID: 'n2', path: 'b.md', title: 'B' };

beforeEach(() => {
  panel.close();
  panel.source = null;
  localStorage.clear();
});

describe('side panel state (SPEC-NAVEGACAO §4)', () => {
  it('Tab opens on the cursor item, with focus inside', () => {
    panel.source = { current: () => it1, focusBack: () => {} };
    panel.toggle();
    expect(panel.item).toEqual(it1);
    expect(panel.focused).toBe(true);
  });
  it('follows the cursor and replaces its content in place', () => {
    panel.show(it1);
    panel.follow(it2);
    expect(panel.item).toEqual(it2);
    panel.follow(null);
    expect(panel.item).toEqual(it2);
  });
  it('does not open by following', () => {
    panel.follow(it1);
    expect(panel.open).toBe(false);
  });
  it('Tab with the panel open swaps focus; swapping back returns to the board', () => {
    let back = 0;
    panel.source = { current: () => it1, focusBack: () => back++ };
    panel.show(it1);
    panel.swapFocus();
    expect(panel.focused).toBe(false);
    expect(back).toBe(1);
    panel.swapFocus();
    expect(panel.focused).toBe(true);
  });
  it('Esc closes and hands focus back to the board', () => {
    let back = 0;
    panel.source = { current: () => it1, focusBack: () => back++ };
    panel.show(it1);
    panel.close();
    expect(panel.open).toBe(false);
    expect(back).toBe(1);
  });
  it('remembers the dock side and the width per device, within 360..560', () => {
    panel.setDock('left');
    expect(localStorage.getItem('lumi.panel.dock')).toBe('left');
    panel.setWidth(900);
    expect(panel.width).toBe(560);
    panel.setWidth(100);
    expect(panel.width).toBe(360);
  });
  it('side: the dock, or bottom as a sheet; toBody / focusIn move the keyboard (SPEC-NAVEGACAO-PROJETOS §3.2)', () => {
    let back = 0;
    panel.source = { current: () => it1, focusBack: () => back++ };
    panel.setDock('right');
    expect(panel.side).toBe('right');
    panel.sheet = true;
    expect(panel.side).toBe('bottom');
    panel.sheet = false;
    panel.show(it1);
    toBody();
    expect(panel.focused).toBe(false);
    expect(back).toBe(1);
    panel.focusIn();
    expect(panel.focused).toBe(true);
    expect(paneLetter('left')).toBe('h');
    expect(paneLetter('down')).toBe('j');
    expect(paneLetter('nowhere')).toBeNull();
  });
});
