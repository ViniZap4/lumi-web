// @vitest-environment jsdom
//
// A history return restores the entry's view mode and scroll position
// (SPEC-NAVEGACAO §1.2). The controller runs over a stub workspace: one
// primary pane whose note, mode and scroller the test moves by hand.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { vaults } from '../../lib/vaults.svelte.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { NoteHistory } from '../../lib/book-home.ts';
import { NavController } from './nav.svelte.ts';

function stub() {
  const reader = document.createElement('div');
  let h = 2000;
  Object.defineProperties(reader, {
    scrollHeight: { get: () => h, configurable: true },
    clientHeight: { value: 500, configurable: true },
  });
  const edit = { mode: false, loading: false, enter: vi.fn(async () => void (edit.mode = true)), exit: vi.fn(() => void (edit.mode = false)) };
  const ws: any = {
    panes: { primaryLeaf: 'L1', activeLeafId: 'L1', state: null, leafList: [], info: {}, refs: {}, setLeafApp: vi.fn() },
    edit,
    pane: 'note',
    noteHistory: new NoteHistory(),
    soloApp: null,
    soloTab: null,
    readerEl: () => reader,
    flash: vi.fn(),
    cmd: { overlayOpen: () => false },
    openIn: vi.fn((id: string) => void (notes.selectedID = id)),
  };
  return { ws, reader, edit, grow: (n: number) => (h = n) };
}

beforeEach(() => {
  vaults.selectedID = 'v1';
  notes.list = [{ id: 'a', title: 'A', path: 'a.md' }, { id: 'b', title: 'B', path: 'b.md' }] as never;
  notes.selectedID = 'a';
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vaults.selectedID = null;
  notes.selectedID = null;
});
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('history restore', () => {
  it('back returns to the scroll and the mode of the entry', async () => {
    const { ws, reader, edit } = stub();
    const nav = new NavController(ws);
    nav.settle(); // entry A (reader)
    reader.scrollTop = 750; // 50 % of the extent
    nav.capture('L1');
    notes.selectedID = 'b';
    nav.settle(); // entry B
    edit.mode = true; // B is edited in Live/Source
    nav.capture('L1');

    reader.scrollTop = 0;
    expect(nav.back()).toBe(true);
    expect(ws.openIn).toHaveBeenCalledWith('a', 'current', 'L1', expect.anything());
    await tick();
    expect(reader.scrollTop).toBe(750);
    expect(edit.exit).toHaveBeenCalled(); // A was read, not edited

    nav.forward();
    await tick();
    expect(edit.enter).toHaveBeenCalled(); // B comes back in the editor
  });
});
