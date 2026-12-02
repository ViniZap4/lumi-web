// Link resolution against the shared vectors (spec/vectors/links): the
// same cases every client runs. Skips when spec/ is not checked out.
import { describe, expect, it } from 'vitest';
import { resolveLinkPath } from './link-resolve.ts';

interface Case {
  name: string;
  files: string;
  from: string;
  target: string;
  exts?: string[];
  expect: string | null;
}
interface Vectors {
  books: Record<string, string[]>;
  default_exts: string[];
  cases: Case[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/links/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../spec/vectors/links/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const vectors = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Vectors | undefined;

describe.skipIf(!vectors)('link resolution: shared vectors', () => {
  for (const c of vectors?.cases ?? []) {
    it(c.name, () => {
      const items = vectors!.books[c.files].map((path) => ({ path }));
      const hit = resolveLinkPath(items, c.from, c.target, { exts: c.exts ?? vectors!.default_exts });
      expect(hit?.path ?? null).toBe(c.expect);
    });
  }
});
