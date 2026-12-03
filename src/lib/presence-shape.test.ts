// Remote caret shapes (CRDT client protocol §4.5). The cases are the
// shared vectors spec/vectors/crdt/presence.cases.json (a copy lives in
// src/test/fixtures so the suite runs without the spec checkout; when
// the checkout is present both must agree).
import { describe, it, expect } from 'vitest';
import fixture from '../test/fixtures/presence.cases.json';
import { caretCell, caretShape, localPeerMode, peerMode, type PeerMode } from './presence-shape.ts';

type Cases = typeof fixture;
type Found = Record<string, Cases>;
const spec =
  Object.values(import.meta.glob('/spec/vectors/crdt/presence.cases.json', { eager: true, import: 'default' }) as Found)[0] ??
  Object.values(import.meta.glob('../../../spec/vectors/crdt/presence.cases.json', { eager: true, import: 'default' }) as Found)[0];

function run(cases: Cases): void {
  for (const m of cases.modes) {
    it(`mode ${JSON.stringify(m.value)}${'missing' in m ? ' (missing)' : ''} → ${m.expect}`, () => {
      const state: Record<string, unknown> = 'missing' in m && m.missing ? {} : { mode: m.value };
      expect(peerMode(state.mode)).toBe(m.expect);
    });
  }
  for (const c of cases.cells) {
    it(`cell ${c.id}`, () => {
      expect(caretCell(peerMode(c.mode), c.anchor, c.head, c.text)).toEqual(c.expect);
    });
  }
}

describe('presence vectors (fixture)', () => run(fixture));
describe.skipIf(!spec)('presence vectors (spec checkout)', () => {
  it('matches the fixture copy', () => expect(spec).toEqual(fixture));
  if (spec) run(spec);
});

describe('caretShape / localPeerMode', () => {
  it('maps every mode', () => {
    const all: [PeerMode, string][] = [['normal', 'block'], ['visual', 'block'], ['replace', 'underline'], ['insert', 'bar'], ['none', 'bar']];
    for (const [m, s] of all) expect(caretShape(m)).toBe(s);
  });
  it('vim off publishes none; codemirror-vim mode names pass through', () => {
    expect(localPeerMode(false, 'normal')).toBe('none');
    expect(localPeerMode(true, 'plain')).toBe('none');
    expect(localPeerMode(true, 'replace')).toBe('replace');
    expect(localPeerMode(true, 'visual')).toBe('visual');
    expect(localPeerMode(true, undefined)).toBe('none');
  });
});
