// @vitest-environment jsdom
//
// Local edits never reach Yjs as lone surrogate halves (CRDT protocol
// §15.3): CodeMirror + y-codemirror.next's ySync over a Y.Doc, with a
// second Y.Doc as the peer that receives every update the editor emits.

import { describe, it, expect, afterEach } from 'vitest';
import * as Y from 'yjs';
import { EditorView } from '@codemirror/view';
import { EditorState, Text } from '@codemirror/state';
import { vim, Vim, getCM } from '@replit/codemirror-vim';
import { ySync, ySyncFacet, YSyncConfig } from 'y-codemirror.next';
import { pairSafeEdits, pairSafeFixup, clusterAround, cutsPair, scrubLoneSurrogates } from './pair-safe-edits.ts';

(Range.prototype as any).getClientRects = () => [];
(Range.prototype as any).getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });

const FFFD = '\uFFFD';
const views: EditorView[] = [];
afterEach(() => {
  for (const v of views.splice(0)) v.destroy();
});

interface Rig {
  view: EditorView;
  doc: Y.Doc;
  ytext: Y.Text;
  peer: Y.Doc;
  conf: YSyncConfig;
  /** Updates the editor's Y.Doc sent to the peer (local edits, undo). */
  sent: Uint8Array[];
  /** Deltas the peer observed. */
  peerDeltas: unknown[];
}

function rig(text: string, o: { vim?: boolean; safe?: boolean } = {}): Rig {
  const doc = new Y.Doc();
  doc.clientID = 101;
  const ytext = doc.getText('content');
  ytext.insert(0, text);
  const peer = new Y.Doc();
  peer.clientID = 202;
  Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
  const conf = new YSyncConfig(ytext, null);
  const sent: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array, origin: unknown) => {
    // Local edits (ySync) and undo/redo (the UndoManager) go out; what came
    // from the peer does not echo back.
    if (origin !== 'net') {
      sent.push(u);
      Y.applyUpdate(peer, u, 'net');
    }
  });
  const peerDeltas: unknown[] = [];
  peer.getText('content').observe((e) => peerDeltas.push(e.delta));
  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      extensions: [
        o.vim ? vim({ status: false }) : [],
        o.safe === false ? [] : pairSafeEdits(),
        ySyncFacet.of(conf),
        ySync,
      ],
    }),
    parent: document.body,
  });
  views.push(view);
  return { view, doc, ytext, peer, conf, sent, peerDeltas };
}

/** CodeMirror's findDiff in spirit: common prefix/suffix in UTF-16 units. */
function domDiff(view: EditorView, next: string): void {
  const cur = view.state.doc.toString();
  let from = 0;
  while (from < cur.length && from < next.length && cur.charCodeAt(from) === next.charCodeAt(from)) from++;
  let endA = cur.length;
  let endB = next.length;
  while (endA > from && endB > from && cur.charCodeAt(endA - 1) === next.charCodeAt(endB - 1)) {
    endA--;
    endB--;
  }
  view.dispatch({
    changes: { from, to: endA, insert: next.slice(from, endB) },
    selection: { anchor: endB },
    userEvent: 'input.type',
  });
}

/** Strings a lib0 v1 update carries (UTF-8 decoded, as every peer reads them). */
function updateStrings(u: Uint8Array): string[] {
  const out: string[] = [];
  for (const s of Y.decodeUpdate(u).structs) {
    const c = (s as { content?: { str?: string } }).content;
    if (c && typeof c.str === 'string') out.push(c.str);
  }
  return out;
}

function expectConverged(r: Rig, want: string): void {
  expect(r.view.state.doc.toString()).toBe(want);
  expect(r.ytext.toString()).toBe(want);
  expect(r.peer.getText('content').toString()).toBe(want);
}

function expectNoLoneHalves(r: Rig): void {
  for (const u of r.sent) {
    for (const s of updateStrings(u)) expect(s).not.toContain(FFFD);
  }
}

describe('picker / IME replacements (findDiff keeps the shared high half)', () => {
  it('😀 → 😁 sends the whole pair, not the low half', () => {
    const r = rig('a😀b');
    domDiff(r.view, 'a😁b');
    expectConverged(r, 'a😁b');
    expectNoLoneHalves(r);
    expect(r.sent.flatMap(updateStrings)).toEqual(['😁']);
    expect(r.view.state.selection.main.head).toBe(3);
  });

  it('without the filter the same edit reaches the peer as U+FFFD (the bug)', () => {
    const r = rig('a😀b', { safe: false });
    domDiff(r.view, 'a😁b');
    expect(r.view.state.doc.toString()).toBe('a😁b');
    expect(r.peer.getText('content').toString()).not.toBe('a😁b');
    expect(r.sent.flatMap(updateStrings).join('')).toContain(FFFD);
  });

  it('inside a ZWJ sequence: 👩‍💻 → 👩‍🔬 replaces the cluster', () => {
    const r = rig('x 👩‍💻 y');
    domDiff(r.view, 'x 👩‍🔬 y');
    expectConverged(r, 'x 👩‍🔬 y');
    expectNoLoneHalves(r);
    expect(r.sent.flatMap(updateStrings)).toEqual(['👩‍🔬']);
  });

  it('flags: 🇧🇷 → 🇧🇪 and 🇧🇷 → 🇵🇹', () => {
    const r = rig('🇧🇷!');
    domDiff(r.view, '🇧🇪!');
    expectConverged(r, '🇧🇪!');
    domDiff(r.view, '🇵🇹!');
    expectConverged(r, '🇵🇹!');
    expectNoLoneHalves(r);
    for (const s of r.sent.flatMap(updateStrings)) expect(['🇧🇪', '🇵🇹']).toContain(s);
  });

  it('skin tone and keycap swaps, emoji next to emoji', () => {
    const r = rig('👍🏻👍🏻 1️⃣');
    domDiff(r.view, '👍🏻👍🏿 1️⃣');
    domDiff(r.view, '👍🏻👍🏿 2️⃣');
    domDiff(r.view, '😀😁');
    domDiff(r.view, '😀😂');
    expectConverged(r, '😀😂');
    expectNoLoneHalves(r);
  });

  it('several pair cuts in one transaction', () => {
    const r = rig('😀 and 😀');
    r.view.dispatch({
      changes: [
        { from: 1, to: 2, insert: '\uDE01' },
        { from: 8, to: 9, insert: '\uDE02' },
      ],
      userEvent: 'input.type',
    });
    expectConverged(r, '😁 and 😂');
    expectNoLoneHalves(r);
  });

  it('a lone half left in the text becomes U+FFFD here too (same as every peer)', () => {
    const r = rig('a😀b');
    // Deletes only the low half: the high half cannot travel as is.
    r.view.dispatch({ changes: { from: 2, to: 3 }, userEvent: 'delete.backward' });
    expectConverged(r, `a${FFFD}b`);
  });

  it('plain typing stays a minimal edit', () => {
    const r = rig('olá 😀 mundo');
    const before = r.view.state.doc.length;
    r.view.dispatch({ changes: { from: 4, insert: 'x' }, selection: { anchor: 5 }, userEvent: 'input.type' });
    r.view.dispatch({ changes: { from: 7, insert: 'y' }, selection: { anchor: 8 }, userEvent: 'input.type' });
    expect(r.view.state.doc.length).toBe(before + 2);
    expectConverged(r, 'olá x😀y mundo');
    expect(r.sent.flatMap(updateStrings)).toEqual(['x', 'y']);
  });
});

describe('undo, vim and remote paths', () => {
  it('Y.UndoManager undoes and redoes the widened edit', () => {
    const r = rig('a😀b');
    const um = new Y.UndoManager(r.ytext, { trackedOrigins: new Set([r.conf]) });
    domDiff(r.view, 'a😁b');
    um.stopCapturing();
    expectConverged(r, 'a😁b');
    um.undo();
    expectConverged(r, 'a😀b');
    um.redo();
    expectConverged(r, 'a😁b');
    expectNoLoneHalves(r);
  });

  it('vim r on plain text is a one-character edit', () => {
    const r = rig('abc', { vim: true });
    const cm = getCM(r.view)!;
    r.view.dispatch({ selection: { anchor: 1 } });
    for (const k of ['r', 'x']) Vim.handleKey(cm, k, 'user');
    expectConverged(r, 'axc');
    expect(r.peerDeltas).toEqual([[{ retain: 1 }, { delete: 1 }, { insert: 'x' }]]);
  });

  it('vim r and x on an emoji keep editor, Y.Text and peer equal', () => {
    const r = rig('a😀b😀c', { vim: true });
    const cm = getCM(r.view)!;
    r.view.dispatch({ selection: { anchor: 1 } });
    for (const k of ['r', 'x']) Vim.handleKey(cm, k, 'user');
    const t = r.view.state.doc.toString();
    expect(r.ytext.toString()).toBe(t);
    expect(r.peer.getText('content').toString()).toBe(t);
    expect(scrubLoneSurrogates(t)).toBe(t);
    r.view.dispatch({ selection: { anchor: t.indexOf('c') - 2 } });
    Vim.handleKey(cm, 'x', 'user');
    const t2 = r.view.state.doc.toString();
    expect(r.ytext.toString()).toBe(t2);
    expect(r.peer.getText('content').toString()).toBe(t2);
    expect(scrubLoneSurrogates(t2)).toBe(t2);
  });

  it('remote updates (even ones that cut a pair) apply untouched and echo nothing', () => {
    const r = rig('a😀b');
    const p = r.peer.getText('content');
    const sentBefore = r.sent.length;
    let localTx = 0;
    r.view.dispatch({ selection: { anchor: 0 } });
    const fromPeer = (f: () => void): void => {
      const sv = Y.encodeStateVector(r.doc);
      f();
      Y.applyUpdate(r.doc, Y.encodeStateAsUpdate(r.peer, sv), 'net');
    };
    r.doc.on('afterTransaction', (tr: Y.Transaction) => {
      if (tr.origin === r.conf) localTx++;
    });
    fromPeer(() => p.insert(4, ' 😎 tail'));
    expect(r.view.state.doc.toString()).toBe(r.ytext.toString());
    expect(r.view.state.doc.toString()).toBe('a😀b 😎 tail');
    fromPeer(() => p.insert(0, '👩‍💻 '));
    expect(r.view.state.doc.toString()).toBe(r.ytext.toString());
    // A Yjs peer that cuts a pair: Yjs turns both halves into U+FFFD in the
    // Y.Text without a delta for them; the editor follows.
    fromPeer(() => p.delete(p.toString().indexOf('😀') + 1, 1));
    expect(r.ytext.toString()).toBe(`👩‍💻 a${FFFD}b 😎 tail`);
    expect(r.view.state.doc.toString()).toBe(r.ytext.toString());
    fromPeer(() => p.insert(p.toString().indexOf('😎') + 1, 'X'));
    expect(r.ytext.toString()).toBe(`👩‍💻 a${FFFD}b ${FFFD}X${FFFD} tail`);
    expect(r.view.state.doc.toString()).toBe(r.ytext.toString());
    expect(localTx).toBe(0);
    expect(r.sent.length).toBe(sentBefore);
  });

  it('without the filter a remote pair cut leaves the editor behind the Y.Text', () => {
    const r = rig('a😀b', { safe: false });
    const p = r.peer.getText('content');
    const sv = Y.encodeStateVector(r.doc);
    p.delete(2, 1);
    Y.applyUpdate(r.doc, Y.encodeStateAsUpdate(r.peer, sv), 'net');
    expect(r.ytext.toString()).toBe(`a${FFFD}b`);
    expect(r.view.state.doc.toString()).toBe('a\uD83Db');
  });
});

describe('pairSafeFixup', () => {
  const fix = (start: string, change: { from: number; to?: number; insert?: string }) => {
    const s = EditorState.create({ doc: start });
    const tr = s.update({ changes: change });
    return pairSafeFixup(tr.startState.doc, tr.newDoc, tr.changes);
  };

  it('leaves boundary-aligned edits alone', () => {
    expect(fix('abc', { from: 1, to: 2, insert: 'x' })).toEqual([]);
    expect(fix('a😀b', { from: 1, to: 3, insert: '😁' })).toEqual([]);
    expect(fix('a😀b', { from: 3, insert: 'é' })).toEqual([]);
    expect(fix('', { from: 0, insert: '👩‍💻' })).toEqual([]);
  });

  it('widens a low-half replacement to the pair', () => {
    expect(fix('a😀b', { from: 2, to: 3, insert: '\uDE01' })).toEqual([{ from: 1, to: 3, insert: '😁' }]);
  });

  it('widens a high-half replacement to the pair and scrubs what cannot travel', () => {
    expect(fix('a😀b', { from: 1, to: 2, insert: 'x' })).toEqual([{ from: 1, to: 3, insert: `x${FFFD}` }]);
  });

  it('an insert between the halves scrubs both', () => {
    expect(fix('a😀b', { from: 2, insert: 'X' })).toEqual([{ from: 1, to: 4, insert: `${FFFD}X${FFFD}` }]);
  });

  it('grapheme widening: combining mark, ZWJ, flag', () => {
    // e + U+0301: replacing the mark alone still sends the whole cluster.
    expect(fix('café!', { from: 4, to: 5, insert: '̀' })).toEqual([{ from: 3, to: 5, insert: 'è' }]);
    expect(fix('🇧🇷', { from: 2, to: 4, insert: '🇪' })).toEqual([{ from: 0, to: 4, insert: '🇧🇪' }]);
  });

  it('merges spans that meet', () => {
    const out = fix('😀😀', { from: 1, to: 3, insert: '\uDE01\uD83D' });
    expect(out).toEqual([{ from: 0, to: 4, insert: '😁😀' }]);
  });
});

describe('helpers', () => {
  it('cutsPair', () => {
    const t = Text.of(['a😀b']);
    expect([0, 1, 2, 3, 4].map((i) => cutsPair(t, i))).toEqual([false, false, true, false, false]);
  });

  it('clusterAround', () => {
    const t = Text.of(['x👩‍💻y', 'é']);
    expect(clusterAround(t, 1)).toBeNull();
    expect(clusterAround(t, 3)).toEqual([1, 6]);
    expect(clusterAround(t, 6)).toBeNull();
    expect(clusterAround(t, 9)).toEqual([8, 10]);
    expect(clusterAround(t, 7)).toBeNull(); // line end
  });

  it('scrubLoneSurrogates', () => {
    expect(scrubLoneSurrogates('ok 😀')).toBe('ok 😀');
    expect(scrubLoneSurrogates('\uD83Dx\uDE00')).toBe(`${FFFD}x${FFFD}`);
    expect(scrubLoneSurrogates('\uDE00\uD83D')).toBe(`${FFFD}${FFFD}`);
  });
});
