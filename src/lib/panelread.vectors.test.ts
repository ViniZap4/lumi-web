// @vitest-environment jsdom
// spec/vectors/panelread conformance (docs/SPEC-QUADRO-VIVO.md §11
// "Reading first"): the hidden title H1 and the entry caret. Skips
// without spec/.
import { describe, expect, it } from 'vitest';
import { entryCaret, titleH1Lines } from './panel-body.ts';

interface Case {
  name: string;
  input: { body: string; title: string };
  expect: { hidden: { start: number; end: number } | null; landing: number };
}
const a = import.meta.glob('/spec/vectors/panelread/panelread.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../spec/vectors/panelread/panelread.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as { cases: Case[] } | undefined;

describe.skipIf(!doc)('panelread vectors (web)', () => {
  it('has cases', () => expect(doc!.cases.length).toBeGreaterThanOrEqual(20));
  for (const c of doc?.cases ?? []) {
    it(c.name, () => {
      expect(titleH1Lines(c.input.body, c.input.title)).toEqual(c.expect.hidden);
      expect(entryCaret(c.input.body, c.input.title)).toBe(c.expect.landing);
    });
  }
});
