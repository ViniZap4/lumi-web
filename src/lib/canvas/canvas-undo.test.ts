// `u` in a canvas after somebody else's edit (B-100), with two Yjs docs, for
// files in lumi's layout and in others: what is undone is one's own edit, and
// the file stays valid JSON.
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { yLiveText } from '../live-text-y.ts';
import type { LiveText } from '../live-text.ts';
import { addNode, parseCanvas, patchEdge, patchNodes, removeItems, type CanvasNode, type CanvasOp } from './canvas.ts';
import { planCanvasCommit } from './canvas-commit.ts';
import { KeptLayout } from './keep-layout.ts';

const J = {
  nodes: [
    { id: 'n1', type: 'text', text: 'um, [2] {"x": 1}\n\tdois', x: 0, y: 0, width: 200, height: 80 },
    { id: 'n2', type: 'text', text: 'dois', x: 300, y: 20, width: 200, height: 80 },
    { id: 'n3', type: 'text', text: 'três 🙂', x: 600, y: 20, width: 200, height: 80, own: { a: [1, null, true] } },
  ],
  edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2' }],
};
const spaced = (v: unknown): string => JSON.stringify(v, null, 1).replace(/\n */g, ' ');
const LAYOUTS: Record<string, string> = {
  'one line': JSON.stringify(J),
  'one line with a line break at the end': JSON.stringify(J) + '\n',
  'one line, spaces': spaced(J),
  'one node per line, spaces': `{\n  "nodes": [\n    ${J.nodes.map(spaced).join(',\n    ')}\n  ],\n  "edges": [ ${spaced(J.edges[0])} ]\n}\n`,
  'CRLF': JSON.stringify(J, null, 2).replace(/\n/g, '\r\n'),
  'other spellings': JSON.stringify(J).replace('"x":300', '"x":3.0e2').replace('três', 'tr\\u00eas').replace('"y":0', '"y":0.0'),
  'no edges key': JSON.stringify({ nodes: J.nodes }),
  'lumi (tabs)': '{\n\t"nodes":[\n' + J.nodes.map((n) => '\t\t' + JSON.stringify(n)).join(',\n') + '\n\t],\n\t"edges":[\n\t\t' + JSON.stringify(J.edges[0]) + '\n\t]\n}',
  'lumi (indent)': JSON.stringify(J, null, 2),
};

interface Person { doc: Y.Doc; lt: LiveText; um: Y.UndoManager }
function two(src: string): [Person, Person] {
  const docs = [new Y.Doc(), new Y.Doc()];
  docs[0].getText('content').insert(0, src);
  Y.applyUpdate(docs[1], Y.encodeStateAsUpdate(docs[0]));
  return docs.map((doc) => {
    const um = new Y.UndoManager(doc.getText('content'), { trackedOrigins: new Set() });
    return { doc, um, lt: yLiveText(doc.getText('content'), { undoManager: um }) };
  }) as [Person, Person];
}
function sync(a: Person, b: Person): void {
  const [u, v] = [Y.encodeStateAsUpdate(a.doc, Y.encodeStateVector(b.doc)), Y.encodeStateAsUpdate(b.doc, Y.encodeStateVector(a.doc))];
  Y.applyUpdate(b.doc, u, 'ws');
  Y.applyUpdate(a.doc, v, 'ws');
  expect(a.lt.read()).toBe(b.lt.read());
}
function commit(p: Person, op: CanvasOp): void {
  const plan = planCanvasCommit(p.lt.read(), op);
  expect(plan.error).toBeNull();
  p.lt.applySeq(plan.steps);
  expect(p.lt.read()).toBe(plan.text);
}
const ok = (t: string): boolean => parseCanvas(t).ok;
type Any = { nodes: Record<string, unknown>[]; edges?: Record<string, unknown>[] };
/** As the view reads it (a comma missing between two cards is no error). */
const file = (p: Person): Any => {
  const r = parseCanvas(p.lt.read());
  if (!r.ok) throw new Error(r.error);
  return r.data.top as Any;
};
const place = (p: Person): string => file(p).nodes.map((n) => `${String(n.x)},${String(n.y)}`).join(' ');

for (const [name, src] of Object.entries(LAYOUTS)) {
  describe(`u after somebody else's edit: ${name}`, () => {
    const cases: Record<string, [CanvasOp, CanvasOp, string, string]> = {
      'another node': [patchNodes({ n1: { x: 20 } }), patchNodes({ n3: { y: 40 } }), '0,0 300,20 600,40', '20,0 300,20 600,40'],
      'the same node': [patchNodes({ n1: { x: 20 } }), patchNodes({ n1: { y: 20 } }), '0,20 300,20 600,20', '20,20 300,20 600,20'],
      'several nodes': [patchNodes({ n1: { x: 20 }, n3: { x: 620 } }), patchNodes({ n2: { y: 40 } }), '0,0 300,40 600,20', '20,0 300,40 620,20'],
    };
    for (const [c, [mine, theirs, undone, redone]] of Object.entries(cases)) {
      it(`${c}: takes back one's own, and redo brings it again`, () => {
        const [a, b] = two(src);
        commit(a, mine);
        sync(a, b);
        commit(b, theirs);
        sync(a, b);
        expect(a.lt.undo!(ok)).toBe(true);
        sync(a, b);
        expect(place(a)).toBe(undone);
        expect(a.lt.redo!(ok)).toBe(true);
        sync(a, b);
        expect(place(b)).toBe(redone);
      });
      it(`${c}, both first edits at the same time`, () => {
        const [a, b] = two(src);
        commit(a, mine);
        commit(b, theirs);
        sync(a, b);
        expect(place(a)).toBe(redone);
        expect(a.lt.undo!(ok)).toBe(true);
        sync(a, b);
        expect(place(a)).toBe(undone);
        expect(b.lt.undo!(ok)).toBe(true);
        sync(a, b);
        expect(file(a).nodes).toEqual(J.nodes);
      });
    }
    it('undo alone gives the exact bytes back', () => {
      const [a] = two(src);
      const n: CanvasNode = { id: 'n4', type: 'text', text: 'a "b" \\ \n c', x: 1, y: 2, width: 3, height: 4 };
      for (const op of [patchNodes({ n2: { text: 'novo', color: '1' } }), addNode(n), removeItems(['n2']), patchEdge('e1', { label: 'x' })]) {
        const plan = planCanvasCommit(src, op);
        a.lt.applySeq(plan.steps);
        a.lt.undo!(ok);
        expect(a.lt.read()).toBe(src);
      }
    });
  });
}

describe('the first edit of a file in another layout', () => {
  it('writes the change, not the file; one line stays one line', () => {
    const src = LAYOUTS['one line'];
    expect(planCanvasCommit(src, patchNodes({ n2: { x: 340 } })).steps).toEqual([[{ from: src.indexOf('300') + 1, to: src.indexOf('300') + 2, insert: '4' }]]);
    const plan = planCanvasCommit(src, addNode({ id: 'n4', type: 'text', text: 'l1\nl2\tx', x: 0, y: 0, width: 10, height: 10 }));
    expect(plan.text).not.toMatch(/[\n\t]/);
    expect((JSON.parse(plan.text) as Any).nodes.at(-1)!.text).toBe('l1\nl2\tx');
  });
  it('two cards added at once: the next edit writes the comma they lack, not the file', () => {
    const [a, b] = two(LAYOUTS['one line']);
    const n = (id: string): CanvasNode => ({ id, type: 'text', text: id, x: 0, y: 0, width: 10, height: 10 });
    commit(a, addNode(n('A')));
    commit(b, addNode(n('B')));
    sync(a, b);
    expect(file(a).nodes).toHaveLength(5);
    const plan = planCanvasCommit(a.lt.read(), patchNodes({ n2: { x: 340 } }));
    expect(plan.steps.flat().reduce((k, e) => k + e.to - e.from + e.insert.length, 0)).toBeLessThan(5);
    commit(a, patchNodes({ n2: { x: 340 } }));
    expect((JSON.parse(a.lt.read()) as Any).nodes).toHaveLength(5);
  });
  it('a card with a text of a million characters', () => {
    const src = JSON.stringify({ nodes: [{ ...J.nodes[0], text: 'a\\"'.repeat(350_000) }, J.nodes[1]], edges: [] });
    expect(planCanvasCommit(src, patchNodes({ n2: { x: 340 } })).steps.flat()).toHaveLength(1);
  });
  it('opening and reading write nothing', () => {
    for (const src of Object.values(LAYOUTS)) {
      const [a] = two(src);
      let n = 0;
      a.doc.on('update', () => n++);
      KeptLayout.of(a.lt.read());
      parseCanvas(a.lt.read());
      expect(n).toBe(0);
    }
  });
  it('means the same as the op on the file in lumi\'s layout: random files, layouts and ops', () => {
    let s = 7;
    const r = (n: number): number => (s = (s * 48271) % 2147483647) % n;
    const T = ['', 'a', 'x "y"', '1, 2: [3]', 'é🙂', 'l1\nl2', '\\', '{}', '  '];
    for (let i = 0; i < 400; i++) {
      const nodes = Array.from({ length: r(5) }, (_, k) => ({ id: `n${k}`, type: 'text', text: T[r(T.length)], x: r(3000) - 1500, y: r(20), width: 1 + r(300), height: 10, ...(r(3) ? {} : { color: String(1 + r(6)) }) }));
      const edges = nodes.length > 1 ? [{ id: 'e', fromNode: 'n0', toNode: 'n1' }] : [];
      const top = r(4) ? { nodes, edges } : { meta: { v: 1.5 }, edges, nodes };
      const plain = JSON.stringify(top);
      // White space of any kind around the punctuation.
      const src = (plain.match(/"(?:[^"\\]|\\.)*"|[{}[\]:,]|[^{}[\]:,"]+/g) ?? []).map((t) => t + ['', '', ' ', '\n', '\t', '\r\n  '][r(i % 3 ? 6 : 1)]).join('');
      const id = `n${r(5)}`;
      const has = nodes.some((n) => n.id === id);
      const op = [
        () => (has ? patchNodes({ [id]: { x: r(4000) - 2000, y: r(20) } }) : addNode({ id: 'new', type: 'text', text: T[r(T.length)], x: 1, y: 2, width: 3, height: 4 })),
        () => (has ? patchNodes({ [id]: { text: T[r(T.length)], color: r(2) ? '3' : undefined } }) : addNode({ id: 'g', type: 'group', label: 'G', x: 1, y: 2, width: 3, height: 4 })),
        () => (has ? removeItems([id]) : addNode({ id: 'new', type: 'link', url: 'https://example.com', x: 1, y: 2, width: 3, height: 4 })),
        () => (edges.length ? patchEdge('e', { label: T[r(T.length)] }) : addNode({ id: 'new', type: 'text', text: 'z', x: 1, y: 2, width: 3, height: 4 })),
      ][r(4)]();
      const kept = KeptLayout.of(src);
      const plan = planCanvasCommit(src, op);
      const want = planCanvasCommit(kept?.plain ?? src, op);
      expect(plan.error).toBeNull();
      expect(JSON.parse(plan.text)).toEqual(JSON.parse(want.text));
      if (kept) {
        const steps = want.steps.map((e) => kept.move(e));
        expect(steps.every(Boolean)).toBe(true);
      }
    }
  });
});

describe('two people editing and undoing at random', () => {
  it('undo and redo never make a valid file invalid, and one not taken changes nothing', () => {
    let s = 11;
    const r = (n: number): number => (s = (s * 48271) % 2147483647) % n;
    let refused = 0;
    for (let i = 0; i < 300; i++) {
      for (const name of ['one line', 'other spellings', 'lumi (tabs)']) {
        const people = two(LAYOUTS[name]);
        s = 1000 + i;
        for (let k = 0; k < 12; k++) {
          const p = people[r(2)];
          const was = p.lt.read();
          if (!ok(was)) break;
          const id = `n${1 + r(3)}`;
          const what = r(8);
          if (what > 2 && !file(p).nodes.some((n) => n.id === id)) continue;
          if (what < 2) {
            const done = p.lt.undo!(ok);
            expect(ok(p.lt.read())).toBe(true);
            if (!done) {
              refused++;
              expect(p.lt.read()).toBe(was);
            }
          } else if (what === 2) {
            const done = p.lt.redo!(ok);
            expect(ok(p.lt.read())).toBe(true);
            if (!done) expect(p.lt.read()).toBe(was);
          } else if (what === 3) commit(p, patchNodes({ [id]: { text: ['a', 'b "c"', ''][r(3)] } }));
          else if (what === 4) commit(p, removeItems([id]));
          else commit(p, patchNodes({ [id]: { x: r(2000), y: r(9) } }));
          if (r(2)) sync(...people);
        }
        sync(...people);
      }
    }
    expect(refused).toBeGreaterThan(0);
  }, 60_000);
});

describe('a step that would leave invalid JSON', () => {
  /** What an older client does: the whole file written again in one edit. */
  function broken(): [Person, Person] {
    const [a, b] = two(LAYOUTS['one line']);
    const t = a.doc.getText('content');
    a.lt.apply([{ from: 0, to: t.length, insert: LAYOUTS['lumi (tabs)'].replace('"x":0', '"x":20') }]);
    sync(a, b);
    commit(b, patchNodes({ n3: { y: 40 } }));
    sync(a, b);
    return [a, b];
  }
  it('is not taken, for undo, and leaves both as they were', () => {
    const [a, b] = broken();
    const was = a.lt.read();
    expect(a.lt.undo!(ok)).toBe(false);
    expect(a.lt.read()).toBe(was);
    sync(a, b);
    // Forgotten: u again has nothing left, and one's next edit undoes as ever.
    expect(a.lt.undo!(ok)).toBe(true);
    expect(a.lt.read()).toBe(was);
    commit(a, patchNodes({ n2: { x: 340 } }));
    expect(a.lt.undo!(ok)).toBe(true);
    expect(a.lt.read()).toBe(was);
  });
  it('is what breaks it without the check', () => {
    const [a] = broken();
    a.lt.undo!();
    expect(ok(a.lt.read())).toBe(false);
  });
  it('for redo too', () => {
    const [a, b] = two(LAYOUTS['one line']);
    a.lt.apply([{ from: 0, to: a.lt.read().length, insert: LAYOUTS['lumi (tabs)'] }]);
    sync(a, b);
    a.lt.undo!(ok);
    sync(a, b);
    commit(b, patchNodes({ n3: { y: 40 } }));
    sync(a, b);
    const was = a.lt.read();
    const took = a.lt.redo!(ok);
    expect(ok(a.lt.read())).toBe(true);
    if (!took) expect(a.lt.read()).toBe(was);
    expect(took).toBe(false);
  });
  it('a text that is broken already may be undone', () => {
    const [a] = two('{"nodes":[],"edges":[]}');
    a.lt.apply([{ from: 0, to: 1, insert: '' }]);
    a.lt.apply([{ from: 0, to: 0, insert: 'x' }]);
    expect(a.lt.undo!(ok)).toBe(true);
    expect(a.lt.undo!(ok)).toBe(true);
    expect(a.lt.read()).toBe('{"nodes":[],"edges":[]}');
    expect(a.um.undoStack).toHaveLength(0);
  });
});
