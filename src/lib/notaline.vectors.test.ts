// vectors/notaline conformance (docs/SPEC-QUADRO-VIVO.md §10.5, §11.1):
// compose, fit and summarise against lumi-spec. Skips cleanly without
// spec/ (CI runs without it).
import { describe, expect, it } from 'vitest';
import { compose, fit, summarise, type ConvInput, type FitItem, type LineInput } from './notaline.ts';

interface Doc<C> {
  [section: string]: C[] | unknown;
}
type Case<I, E> = { name: string; input: I; expect: E };

const glob = (a: Record<string, unknown>, b: Record<string, unknown>) => (Object.values(a)[0] ?? Object.values(b)[0]) as Doc<unknown> | undefined;
const prop = glob(
  import.meta.glob('/spec/vectors/notaline/propline.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../spec/vectors/notaline/propline.json', { eager: true, import: 'default' }),
);
const conv = glob(
  import.meta.glob('/spec/vectors/notaline/convline.json', { eager: true, import: 'default' }),
  import.meta.glob('../../../spec/vectors/notaline/convline.json', { eager: true, import: 'default' }),
);

describe.skipIf(!prop)('notaline vectors: the properties line', () => {
  const p = prop ?? { compose: [], fit: [] };
  const composeCases = p.compose as Case<LineInput, unknown>[];
  const fitCases = p.fit as Case<{ items: FitItem[]; sep: number; more: number; budget: number }, unknown>[];
  it('has cases', () => expect(composeCases.length + fitCases.length).toBeGreaterThan(10));
  for (const c of composeCases) it(`compose: ${c.name}`, () => expect(compose(c.input)).toEqual(c.expect));
  for (const c of fitCases)
    it(`fit: ${c.name}`, () => {
      const { items, sep, budget, more } = c.input;
      expect(fit(items, sep, budget, more)).toEqual(c.expect);
    });
});

describe.skipIf(!conv)('notaline vectors: the conversation line', () => {
  const c = conv ?? { cases: [] };
  const cases = c.cases as Case<ConvInput, unknown>[];
  it('has cases', () => expect(cases.length).toBeGreaterThan(5));
  for (const k of cases) it(k.name, () => expect(summarise(k.input)).toEqual(k.expect));
});

describe('notaline', () => {
  it('a line without properties or tasks is empty', () => {
    expect(compose({ today: '2026-12-11', closed: false, props: [{ key: 'tags', type: 'tags', value: [] }], tasks: { total: 0, done: 0, late: 0 } })).toEqual({ items: [], more: 0 });
  });
  it('fit measures +N with the caller’s width', () => {
    const r = fit([{ w: 50, drop: null, prop: true }, { w: 40, drop: 2, prop: true }], 10, 80, 0, () => 15);
    expect(r).toEqual({ kept: [0], more: 1, clipped: false });
  });
});
