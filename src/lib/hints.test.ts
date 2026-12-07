// Hint labels (SPEC-NAVEGACAO §3.4) held to spec/vectors/hints/labels.json.
import { describe, expect, it } from 'vitest';
import { HINT_ALPHABET, HINT_MAX, filterHints, hintLabels } from './hints.ts';

const a = import.meta.glob('/spec/vectors/hints/labels.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../spec/vectors/hints/labels.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { alphabet: string; max: number; cases: { n: number; labels: string[] }[] } | undefined;

describe.skipIf(!doc)('hint labels vectors (web, enforced)', () => {
  it('alphabet and max', () => {
    expect(HINT_ALPHABET).toBe(doc!.alphabet);
    expect(HINT_MAX).toBe(doc!.max);
  });
  for (const c of doc?.cases ?? []) it(`n = ${c.n}`, () => expect(hintLabels(c.n)).toEqual(c.labels));
});

describe('hint labels', () => {
  it('are prefix-free for every n', () => {
    for (const n of [1, 14, 15, 27, 40, 100, 150, 196]) {
      const l = hintLabels(n);
      expect(l).toHaveLength(n);
      for (const x of l) for (const y of l) if (x !== y) expect(y.startsWith(x), `${x} / ${y} @${n}`).toBe(false);
    }
  });
  it('cap at 196', () => expect(hintLabels(500)).toHaveLength(196));
  it('filter by typed prefix and report a unique hit', () => {
    const l = hintLabels(30);
    const f = filterHints(l, 'h');
    expect(f.live.length).toBeGreaterThan(1);
    expect(f.hit).toBeNull();
    expect(filterHints(l, 'hs').hit).toBe(l.indexOf('hs'));
  });
});
