import { describe, expect, it } from 'vitest';
import { headingForLink, planBlockLink, randomBlockId } from './block-link.ts';
import { fragment } from '@lumi/lfm/fragment';

const apply = (t: string, c: { from: number; to: number; insert: string }) => t.slice(0, c.from) + c.insert + t.slice(c.to);
const id = () => 'abc123';

describe('planBlockLink', () => {
  const cases: Array<[string, string, string, string]> = [
    // [name, text with | as caret, expected text after, expected fragment]
    ['paragraph', 'intro\n\nlinha um\nlinha |dois\n\nfim', 'intro\n\nlinha um\nlinha dois ^abc123\n\nfim', 'linha um\nlinha dois ^abc123'],
    ['list item (own text, no children)', '- a\n- b|\n  - c\n- d', '- a\n- b ^abc123\n  - c\n- d', '- b ^abc123\n  - c'],
    ['nested item', '- a\n  - b|\n- c', '- a\n  - b ^abc123\n- c', '- b ^abc123'],
    ['quote run', '> um\n> do|is\n\nx', '> um\n> dois ^abc123\n\nx', '> um\n> dois ^abc123'],
    ['table: marker after a blank line', '| a |\n| - |\n| 1| |\n\nx', '| a |\n| - |\n| 1 |\n\n^abc123\n\nx', '| a |\n| - |\n| 1 |'],
    ['fenced code', '```js\nx|\n```\nfim', '```js\nx\n```\n\n^abc123\nfim', '```js\nx\n```'],
    ['trailing spaces replaced', 'texto|  ', 'texto ^abc123', 'texto ^abc123'],
  ];
  for (const [name, src, want, frag] of cases) {
    it(name, () => {
      const pos = src.indexOf('|', name.startsWith('table') ? src.indexOf('1') : 0);
      const text = src.slice(0, pos) + src.slice(pos + 1);
      const p = planBlockLink(text, pos, id)!;
      expect(p.id).toBe('abc123');
      const out = apply(text, p.change!);
      expect(out).toBe(want);
      expect(fragment(out, '^abc123')).toBe(frag);
    });
  }

  it('reuses an existing id (inline, or a marker line after the block)', () => {
    expect(planBlockLink('texto ^x1', 2)).toEqual({ id: 'x1' });
    expect(planBlockLink('| a |\n| - |\n\n^tb', 1)).toEqual({ id: 'tb' });
    expect(planBlockLink('```\nx\n```\n\n^cd', 5)).toEqual({ id: 'cd' });
    expect(planBlockLink('- a ^it\n- b', 2)).toEqual({ id: 'it' });
  });

  it('no block on a blank line or a heading', () => {
    expect(planBlockLink('a\n\nb', 2)).toBeNull();
    expect(planBlockLink('## H\n\nb', 1)).toBeNull();
  });

  it('a new id is unique in the note', () => {
    const ids = ['dup111', 'dup111', 'new222'];
    const p = planBlockLink('a ^dup111\n\nb', 12, () => ids.shift()!)!;
    expect(p.id).toBe('new222');
  });

  it('random ids are 6 lowercase base36 characters', () => {
    expect(randomBlockId()).toMatch(/^[0-9a-z]{6}$/);
  });
});

describe('headingForLink', () => {
  it('the heading on or above the caret, link-safe', () => {
    const t = '# Um\n\ntexto\n\n## Dois [x] | y\n\nmais';
    expect(headingForLink(t, 7)).toBe('Um');
    expect(headingForLink(t, t.length)).toBe('Dois x y');
    expect(headingForLink('sem título', 3)).toBeNull();
  });
});
