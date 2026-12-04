// Cross-book panes (SPEC-PARTE2 §3.1): a pane holding a note of another
// book. The pure tree keeps and persists the leaf's vault; saved layouts
// keep cross-book panes while their book is on this device; the other
// book's note list loads on demand.

import { describe, it, expect, vi } from 'vitest';
import { single, splitPane, setNote, isForeign, parsePaneState, pruneNotes, leaves, findLeaf } from './pane-tree.ts';
import { readSavedLayout } from '../views/vault/panes.svelte.ts';
import { ForeignNotes } from './foreign-notes.svelte.ts';
import { PAGE_SIZE } from './notes.svelte.ts';
import type { NoteSummary } from './types.ts';

const two = () => splitPane(single('a', 'L1'), 'L1', 'row', 'far', 'L2', false, 'v2')!;

describe('pane tree: the vault of a leaf', () => {
  it('a split can open a note of another book; the leaf carries its vault', () => {
    const s = two();
    expect(findLeaf(s.root, 'L2')).toEqual({ kind: 'leaf', id: 'L2', note: 'far', vault: 'v2' });
    expect(findLeaf(s.root, 'L1')?.vault).toBeUndefined();
    expect(isForeign(findLeaf(s.root, 'L2'), 'v1')).toBe(true);
    expect(isForeign(findLeaf(s.root, 'L1'), 'v1')).toBe(false);
    expect(isForeign(findLeaf(s.root, 'L2'), 'v2')).toBe(false);
  });

  it('following a link inside the pane keeps its book; an explicit vault moves it', () => {
    let s = setNote(two(), 'L2', 'other');
    expect(findLeaf(s.root, 'L2')).toMatchObject({ note: 'other', vault: 'v2' });
    s = setNote(s, 'L2', 'home-note', null);
    expect(findLeaf(s.root, 'L2')?.vault).toBeUndefined();
    s = setNote(s, 'L1', 'x', 'v3');
    expect(findLeaf(s.root, 'L1')).toMatchObject({ note: 'x', vault: 'v3' });
  });

  it('persisting round-trips the vault (and rejects a malformed one)', () => {
    const s = two();
    const back = parsePaneState(JSON.parse(JSON.stringify(s)));
    expect(back).toEqual(s);
    const bad = JSON.parse(JSON.stringify(s));
    bad.root.children[1].vault = 'bad vault/../x';
    expect(findLeaf(parsePaneState(bad)!.root, 'L2')?.vault).toBeUndefined();
  });

  it('pruning asks per vault; "unknown" (undefined) keeps the pane', () => {
    const s = two();
    const seen: Array<[string, string | null]> = [];
    const kept = pruneNotes(s, (n, v) => {
      seen.push([n, v]);
      return v ? undefined : true;
    });
    expect(kept).toBe(s);
    expect(seen).toEqual([['a', null], ['far', 'v2']]);
    const gone = pruneNotes(s, (_n, v) => (v ? false : true));
    expect(gone && leaves(gone.root).map((l) => l.id)).toEqual(['L1']);
  });
});

describe('readSavedLayout with cross-book panes', () => {
  const raw = (state: unknown, primary: string) => JSON.stringify({ v: 1, state, primary });

  it('keeps a cross-book pane while its book is on this device', () => {
    const s = two();
    const got = readSavedLayout(raw(s, 'L1'), new Set(['a']), (v) => v === 'v2', 'v1');
    expect(got?.primary).toBe('L1');
    expect(findLeaf(got!.state.root, 'L2')).toMatchObject({ note: 'far', vault: 'v2' });
  });

  it('drops it when that book is gone (one pane left: no layout)', () => {
    expect(readSavedLayout(raw(two(), 'L1'), new Set(['a']), () => false, 'v1')).toBeNull();
  });

  it('the primary is never a cross-book pane', () => {
    const s = splitPane(two(), 'L2', 'row', 'b', 'L3')!;
    const got = readSavedLayout(raw({ ...s, active: 'L2' }, 'L2'), new Set(['a', 'b']), () => true, 'v1');
    expect(got?.primary).toBe('L1');
  });

  it('a layout of only cross-book panes is no layout', () => {
    const s = splitPane(single('far', 'L1'), 'L1', 'row', 'far2', 'L2')!;
    const foreign = JSON.parse(JSON.stringify(s));
    foreign.root.children.forEach((c: { vault?: string }) => (c.vault = 'v2'));
    expect(readSavedLayout(raw(foreign, 'L1'), new Set(), () => true, 'v1')).toBeNull();
  });
});

describe('ForeignNotes', () => {
  const n = (id: string): NoteSummary => ({ id, vault_id: 'v2', path: id + '.md', title: id, created_at: '', updated_at: '' });

  it('loads every page of another book once; refresh refetches', async () => {
    const all = Array.from({ length: PAGE_SIZE + 3 }, (_, i) => n('n' + i));
    const fetch = vi.fn(async (_v: string, o: { offset?: number; limit?: number } = {}) => {
      const off = o.offset ?? 0;
      return { notes: all.slice(off, off + (o.limit ?? PAGE_SIZE)), limit: o.limit ?? PAGE_SIZE, offset: off };
    });
    const f = new ForeignNotes(fetch);
    expect(f.get('v2').loaded).toBe(false);
    await Promise.all([f.ensure('v2'), f.ensure('v2')]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(f.list('v2')).toHaveLength(PAGE_SIZE + 3);
    await f.ensure('v2');
    expect(fetch).toHaveBeenCalledTimes(2);
    await f.refresh('v2');
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('a failure keeps what it had; retain forgets books no pane needs', async () => {
    let fail = false;
    const f = new ForeignNotes(async () => {
      if (fail) throw new Error('offline');
      return { notes: [n('x')], limit: PAGE_SIZE, offset: 0 };
    });
    await f.ensure('v2');
    fail = true;
    await f.refresh('v2');
    expect(f.get('v2')).toMatchObject({ loaded: true, error: 'offline' });
    expect(f.list('v2').map((x) => x.id)).toEqual(['x']);
    f.retain([]);
    expect(f.get('v2').loaded).toBe(false);
    expect(f.list(null)).toEqual([]);
  });
});
