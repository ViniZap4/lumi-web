// @vitest-environment jsdom
//
// Closing a pane under a real view transition: the browser runs the DOM
// update a frame later, so focus must follow the NEW tree (it used to be
// moved on the next microtask, into a pane about to unmount).

import { describe, it, expect, vi, afterEach } from 'vitest';
import { single, splitPane } from '../../lib/pane-tree.ts';
import { notes } from '../../lib/notes.svelte.ts';
import { Workspace } from './workspace.svelte.ts';
import type { NotePaneHandle } from './panes.svelte.ts';

type VTDoc = { startViewTransition?: (cb: () => unknown) => { finished: Promise<void> } };

afterEach(() => {
  delete (document as unknown as VTDoc).startViewTransition;
  notes.selectedID = null;
  vi.restoreAllMocks();
});

function deferredTransitions(): void {
  // Like the browser: the update callback runs after the old snapshot.
  (document as unknown as VTDoc).startViewTransition = (cb) => ({
    finished: new Promise<void>((r) => setTimeout(() => void Promise.resolve(cb()).then(() => r()), 5)),
  });
}

const handle = () => ({
  focus: vi.fn<() => void>(),
  scroll: vi.fn(),
  enterEdit: vi.fn(async () => {}),
  exitEdit: vi.fn(),
  isEditing: () => false,
  element: () => null,
  notePath: () => '',
});

function twoPanes() {
  const ws = new Workspace();
  ws.pane = 'note';
  notes.selectedID = 'a';
  const state = splitPane(single('a', 'L1'), 'L1', 'row', 'b')!;
  const second = state.active;
  ws.panes.primaryLeaf = 'L1';
  ws.panes.state = state;
  const h = handle();
  ws.panes.refs[second] = h satisfies NotePaneHandle;
  const reader = vi.spyOn(ws, 'focusReader').mockImplementation(() => {});
  return { ws, second, h, reader };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('pane close / only with view transitions', () => {
  it('closing the primary focuses the promoted pane as the new primary, not the unmounting secondary', async () => {
    deferredTransitions();
    const { ws, second, h, reader } = twoPanes();
    ws.panes.closeLeaf('L1');
    await wait(30);
    expect(ws.panes.primaryLeaf).toBe(second);
    expect(ws.panes.state).toBeNull();
    expect(h.focus).not.toHaveBeenCalled();
    expect(reader).toHaveBeenCalled();
  });

  it('only-pane focuses after the tree collapsed', async () => {
    deferredTransitions();
    const { ws, second, reader } = twoPanes();
    ws.panes.onlyLeaf(second);
    await wait(1);
    // Nothing focused against the old, still-split tree.
    expect(reader).not.toHaveBeenCalled();
    await wait(30);
    expect(ws.panes.state).toBeNull();
    expect(reader).toHaveBeenCalled();
  });
});
