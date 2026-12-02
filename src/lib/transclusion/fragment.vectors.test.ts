// The shared transclusion vectors (spec/vectors/transclusion, SPEC-LFM
// 1.2 §3.16): fragment extraction, heading slugs and the depth / cycle /
// limit walk. The Mac and the TUI run the same files.
//
// Vectors come from the `spec/` submodule, else the umbrella checkout's
// `spec/`. Without either (CI checks out web-client alone) the suite is
// skipped; the describe body never touches missing data.
import { describe, expect, it } from 'vitest';
import { fragment, slug } from './fragment.ts';
import { expandPlan, type BookNote, type ExpandStep } from './expand.ts';
import { stripFrontmatter } from '../hover-preview.ts';

interface FragmentCase { id: string; desc: string; fixture?: string; md?: string; subpath?: string; expect: string | null }
interface ExpandCase { id: string; host: string; expect: ExpandStep[] }

type Found = Record<string, unknown>;
const sub = {
  fragment: import.meta.glob('/spec/vectors/transclusion/fragment.cases.json', { eager: true, import: 'default' }) as Found,
  slug: import.meta.glob('/spec/vectors/transclusion/slug.cases.json', { eager: true, import: 'default' }) as Found,
  expand: import.meta.glob('/spec/vectors/transclusion/expand.cases.json', { eager: true, import: 'default' }) as Found,
  book: import.meta.glob('/spec/vectors/transclusion/fixtures/book/**/*.md', { eager: true, query: '?raw', import: 'default' }) as Found,
};
const umb = {
  fragment: import.meta.glob('../../../../spec/vectors/transclusion/fragment.cases.json', { eager: true, import: 'default' }) as Found,
  slug: import.meta.glob('../../../../spec/vectors/transclusion/slug.cases.json', { eager: true, import: 'default' }) as Found,
  expand: import.meta.glob('../../../../spec/vectors/transclusion/expand.cases.json', { eager: true, import: 'default' }) as Found,
  book: import.meta.glob('../../../../spec/vectors/transclusion/fixtures/book/**/*.md', { eager: true, query: '?raw', import: 'default' }) as Found,
};
const src = Object.keys(sub.fragment).length ? sub : Object.keys(umb.fragment).length ? umb : null;
const first = <T>(f: Found | undefined): T | undefined => (f ? (Object.values(f)[0] as T | undefined) : undefined);

/** Fixture path relative to the family dir (`fixtures/book/plano.md`) → text. */
function fixtures(): Map<string, string> {
  const out = new Map<string, string>();
  for (const [p, text] of Object.entries(src?.book ?? {})) {
    out.set(p.slice(p.indexOf('fixtures/book/')), String(text));
  }
  return out;
}

describe.skipIf(!src)('spec/vectors/transclusion', () => {
  const files = fixtures();
  const frag = first<{ cases: FragmentCase[] }>(src?.fragment)?.cases ?? [];
  const slugs = first<{ cases: Array<{ text: string; slug: string }> }>(src?.slug)?.cases ?? [];
  const exp = first<{ book: Array<{ path: string; title?: string }>; cases: ExpandCase[] }>(src?.expand);

  describe('fragment', () => {
    for (const c of frag) {
      it(`${c.id}: ${c.desc}`, () => {
        const text = c.fixture ? files.get(c.fixture) : c.md;
        expect(text, `fixture ${c.fixture}`).toBeTypeOf('string');
        expect(fragment(stripFrontmatter(text!), c.subpath)).toBe(c.expect);
      });
    }
  });

  describe('slug', () => {
    for (const c of slugs) it(JSON.stringify(c.text), () => expect(slug(c.text)).toBe(c.slug));
  });

  describe('expand', () => {
    const book: BookNote[] = (exp?.book ?? []).map((n) => ({
      path: n.path,
      ...(n.title ? { title: n.title } : {}),
      body: stripFrontmatter(files.get('fixtures/book/' + n.path) ?? ''),
    }));
    for (const c of exp?.cases ?? []) {
      it(c.id, () => expect(expandPlan(book, c.host)).toEqual(c.expect));
    }
  });
});
