// Canvas gestures planned by the lumi-ops/1 planners write the same
// bytes as the model transforms they replace (canvas.ts), in the file's
// own style, and a multi-op gesture is one transaction.

import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { addEdge, addNode, commitCanvas, parseCanvas, patchEdge, patchNodes, removeItems, type CanvasOp } from './canvas.ts';
import { planCanvasCommit } from './canvas-commit.ts';
import { applyTextEdits } from '../text-diff.ts';
import { yLiveText, ORIGIN_OP } from '../live-text-y.ts';

const raw = import.meta.glob('../../test/fixtures/canvas/*.canvas', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const read = (f: string) => raw[`../../test/fixtures/canvas/${f}`];
const obsidian = read('obsidian.canvas');
const pretty = read('pretty.canvas');

const T1 = 'b1c2d3e4f5a6b7c8';
const F1 = 'c2d3e4f5a6b7c8d9';
const L1 = 'd3e4f5a6b7c8d9e0';
const G1 = '8a7c1f0e2b3d4c5a';

const gestures: [string, CanvasOp][] = [
  ['edit text', patchNodes({ [T1]: { text: 'Novo texto' } })],
  ['group label cleared', patchNodes({ [G1]: { label: undefined } })],
  ['color two nodes', patchNodes({ [T1]: { color: '2' }, [F1]: { color: undefined } })],
  ['move two nodes', patchNodes({ [T1]: { x: -360.4, y: -180 }, [L1]: { x: -300, y: 80.6 } })],
  ['resize', patchNodes({ [F1]: { width: 400, height: 260 } })],
  ['add text node', addNode({ id: 'aaaa0000bbbb1111', type: 'text', text: '', x: 10, y: 20, width: 250, height: 60 })],
  ['add file node', addNode({ id: 'aaaa0000bbbb2222', type: 'file', file: 'Notas/x.md', x: -200, y: -150, width: 400, height: 300 })],
  ['add edge', addEdge({ id: 'eeee0000ffff1111', fromNode: F1, fromSide: 'bottom', toNode: L1, toSide: 'top' })],
  ['remove nodes and an edge', removeItems([L1], ['b7c8d9e0f1a2b3c4'])],
  ['remove a node whose edges go with it', removeItems([T1], ['f5a6b7c8d9e0f1a2'])],
];

describe('canvas commits through the planners', () => {
  for (const [file, text] of [['obsidian.canvas', obsidian], ['pretty.canvas', pretty]] as const) {
    const p = parseCanvas(text);
    const ids = new Set(p.ok ? p.nodes.map((n) => n.id) : []);
    for (const [name, op] of gestures) {
      // pretty.canvas holds only some of the nodes the gestures touch.
      const touched = [T1, F1, L1, G1].filter((id) => name !== 'add text node' && name !== 'add file node' && JSON.stringify(op.calls?.(obsidian)).includes(id));
      if (!touched.every((id) => ids.has(id))) continue;
      it(`${file}: ${name} writes what the model transform writes`, () => {
        expect(op.calls?.(text)).not.toBeNull();
        const plan = planCanvasCommit(text, op);
        expect(plan.error).toBeNull();
        const legacy = applyTextEdits(text, commitCanvas(text, op));
        expect(plan.text).toBe(legacy);
        let t = text;
        for (const s of plan.steps) t = applyTextEdits(t, s);
        expect(t).toBe(legacy);
      });
    }
  }

  it('an edge patch has no registry op and commits the old way', () => {
    const op = patchEdge('f5a6b7c8d9e0f1a2', { label: 'novo' });
    expect(op.calls?.(obsidian)).toBeNull();
    const plan = planCanvasCommit(obsidian, op);
    expect(plan.steps).toEqual([commitCanvas(obsidian, op)]);
  });

  it('a stale target applies nothing', () => {
    const plan = planCanvasCommit(obsidian, patchNodes({ nope: { text: 'x' } }));
    expect(plan.steps).toEqual([]);
    expect(plan.error?.code).toBe('stale_address');
  });

  it('a multi-node gesture is one transaction with origin lumi:op and one undo step', () => {
    const doc = new Y.Doc();
    const yt = doc.getText('content');
    yt.insert(0, obsidian);
    const um = new Y.UndoManager(yt, { trackedOrigins: new Set() });
    const live = yLiveText(yt, { undoManager: um });
    const origins: unknown[] = [];
    doc.on('afterTransaction', (tr: Y.Transaction) => origins.push(tr.origin));
    const plan = planCanvasCommit(live.read(), patchNodes({ [T1]: { x: 0, y: 0 }, [L1]: { x: 500, y: 500 } }));
    expect(plan.steps.length).toBe(2);
    live.applySeq(plan.steps);
    expect(origins).toEqual([ORIGIN_OP]);
    expect(yt.toString()).toBe(plan.text);
    // A remote peer's edit is not the user's: undo leaves it.
    const peer = new Y.Doc();
    Y.applyUpdate(peer, Y.encodeStateAsUpdate(doc));
    peer.getText('content').insert(peer.getText('content').length, '\n');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(peer));
    um.undo();
    expect(yt.toString()).toBe(obsidian + '\n');
    expect(um.undoStack.length).toBe(0);
  });
});

describe('seqOps: a node plus its edge is one commit', () => {
  it('plans canvas.node.add then canvas.edge.add', async () => {
    const { seqOps, addNode, addEdge, parseCanvas } = await import('./canvas.ts');
    const { planCanvasCommit } = await import('./canvas-commit.ts');
    const { applyTextEdits } = await import('../text-diff.ts');
    const text = '{\n\t"nodes":[\n\t\t{"id":"a","type":"text","text":"A","x":0,"y":0,"width":250,"height":60}\n\t],\n\t"edges":[]\n}';
    const op = seqOps(
      addNode({ id: 'b', type: 'text', text: 'B', x: 400, y: 0, width: 260, height: 60 }),
      addEdge({ id: 'e', fromNode: 'a', fromSide: 'right', toNode: 'b', toSide: 'left' }),
    );
    const plan = planCanvasCommit(text, op);
    expect(plan.error).toBeNull();
    expect(plan.steps).toHaveLength(2);
    let t = text;
    for (const s of plan.steps) t = applyTextEdits(t, s);
    const p = parseCanvas(t);
    expect(p.ok && p.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    expect(p.ok && p.edges.map((e) => e.id)).toEqual(['e']);
  });
});
