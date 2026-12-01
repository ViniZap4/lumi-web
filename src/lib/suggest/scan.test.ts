import { describe, it, expect } from 'vitest';
import { scanNote, lineTags, factsFromContent, isTagName } from './scan.ts';

describe('lineTags (LFM §3.8)', () => {
  it('finds tags at a boundary, not mid-word, digits-only, code, links or URLs', () => {
    expect(lineTags('#start mid #proj/lumi (#paren) a#b #123 #v2 #-x')).toEqual(['start', 'proj/lumi', 'paren', 'v2']);
    expect(lineTags('`#code` [#inlink](x.md) [[n#h]] https://x.io/#frag <a#b>')).toEqual([]);
    expect(lineTags('ação #ação_1, fim')).toEqual(['ação_1']);
  });
  it('isTagName needs a non-digit', () => {
    expect(isTagName('2026q1')).toBe(true);
    expect(isTagName('123')).toBe(false);
  });
});

describe('scanNote', () => {
  const text = [
    '---',
    'title: X',
    'tags:',
    '  - alpha',
    '  - beta',
    'kanban-plugin: basic',
    '---',
    '# Intro #ht',
    'text #gamma ^blk-1',
    '```js',
    '# not a heading #nottag',
    '```',
    '## Next ##',
    '![[pic.png]] ![[Other note]] ![alt](../img/a%20b.jpg) ![x](https://e.com/y.png)',
  ].join('\n');
  it('collects tags, keys, headings, blocks and media; skips fences', () => {
    const f = scanNote(text, 'notes/n.md');
    expect(f.tags.sort()).toEqual(['alpha', 'beta', 'gamma', 'ht']);
    expect(f.fmKeys).toEqual(['title', 'tags', 'kanban-plugin']);
    expect(f.headings).toEqual(['Intro #ht', 'Next']);
    expect(f.blocks).toEqual(['blk-1']);
    expect(f.media.sort()).toEqual(['img/a b.jpg', 'pic.png']);
  });
  it('leaves out the line being typed', () => {
    expect(scanNote('a #pro\nb #done', '', 0).tags).toEqual(['done']);
  });
  it('content from /content: frontmatter comes parsed', () => {
    const f = factsFromContent('# H\n#body', { title: 'x', tags: ['fm', '#hash', '12'], aliases: [] });
    expect(f.fmKeys).toEqual(['title', 'tags', 'aliases']);
    expect(f.tags.sort()).toEqual(['body', 'fm', 'hash']);
    expect(factsFromContent('', { tags: 'a, b' }).tags).toEqual(['a', 'b']);
  });
});
