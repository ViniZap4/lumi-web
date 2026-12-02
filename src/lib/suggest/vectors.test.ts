// Suggestions v2 against the shared vectors (spec/vectors/suggest):
// snippets, closers and words, the same cases the Mac runs.
import { describe, expect, it } from 'vitest';
import { suggestV2, type SuggestInput } from './providers.ts';
import { SNIPPETS, matchSnippets } from './snippets.ts';
import { scanWords, WordTable } from './words.ts';

interface Words {
  note: string;
  book: string[];
}
interface Case {
  name: string;
  line_before: string;
  line_after: string;
  at_line_start?: boolean;
  in_code?: boolean;
  now?: string;
  words?: Words;
  expect: null | {
    from: number;
    to: number;
    kind: string;
    soft: boolean;
    items?: string[];
    items_include?: string[];
    items_exclude?: string[];
    details?: string[];
    accept?: { item?: string; insert: string; caret: number };
  };
}
interface Vectors {
  snippets: Array<{ keyword: string; label: string; aliases: string[]; body: string; line_start: boolean }>;
  words: Words;
  cases: Case[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/suggest/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/suggest/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const vectors = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Vectors | undefined;

const tables = new Map<Words, WordTable>();
function table(w: Words): WordTable {
  let t = tables.get(w);
  if (!t) {
    t = new WordTable(scanWords(w.note), w.book.map((b) => scanWords(b)));
    tables.set(w, t);
  }
  return t;
}

function localDate(s: string): Date {
  const [d, t] = s.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, mo - 1, da, h, mi);
}

describe.skipIf(!vectors)('suggestions v2: shared vectors', () => {
  // The body still runs when skipped (CI checks out web-client alone).
  const v = vectors;
  const cases = v?.cases ?? [];

  it('ships the canonical snippet table', () => {
    expect(SNIPPETS.map((s) => ({ keyword: s.keyword, label: s.label, aliases: [...s.aliases], body: s.body, line_start: s.lineStart }))).toEqual(v!.snippets);
  });

  for (const c of cases) {
    it(c.name, () => {
      // Offsets in the vectors are line offsets: put the line at 0.
      const inp: SuggestInput = {
        before: c.line_before,
        after: c.line_after,
        pos: c.line_before.length,
        inCode: !!c.in_code,
        closingFence: false,
        fmAbove: null,
        explicit: false,
        now: c.now ? localDate(c.now) : new Date(2026, 0, 1, 0, 0),
      };
      if (c.at_line_start !== undefined) {
        const m = matchSnippets(c.line_before, c.line_after);
        if (m) expect(m.atLineStart).toBe(c.at_line_start);
      }
      const r = suggestV2(inp, table(c.words ?? v!.words));
      const e = c.expect;
      if (!e) {
        expect(r).toBeNull();
        return;
      }
      expect(r).not.toBeNull();
      const ids = r!.items.map((x) => x.id);
      expect({ from: r!.from, to: r!.to, kind: r!.items[0].kind }).toEqual({ from: e.from, to: e.to, kind: e.kind });
      expect(['word', 'closer'].includes(r!.items[0].kind)).toBe(e.soft);
      if (e.items) expect(ids).toEqual(e.items);
      for (const id of e.items_include ?? []) expect(ids).toContain(id);
      for (const id of e.items_exclude ?? []) expect(ids).not.toContain(id);
      if (e.details) expect(r!.items.slice(0, e.details.length).map((x) => x.detail)).toEqual(e.details);
      if (e.accept) {
        const it = e.accept.item ? r!.items.find((x) => x.id === e.accept!.item) : r!.items[0];
        expect(it).toBeDefined();
        expect({ insert: it!.insert, caret: it!.caret ?? it!.insert.length }).toEqual({ insert: e.accept.insert, caret: e.accept.caret });
      }
    });
  }
});
