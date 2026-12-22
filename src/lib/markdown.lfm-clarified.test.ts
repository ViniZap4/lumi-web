// @vitest-environment jsdom
//
// What SPEC-LFM 1.4 clarified and the pinned vectors do not hold yet:
// footnotes (§3.12), unclosed inline tags (§3.9), sizes after two
// backslashes (§3.14) and block ids on embeds (§3.16).

import { describe, it, expect } from 'vitest';
import { createDocRenderCache, renderBlocks, renderMarkdown } from './markdown.ts';

const dom = (md: string): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = renderMarkdown(md);
  return d;
};
/** The visible text, one line per block, footnote numbers as {n}. */
const text = (md: string): string => {
  const d = dom(md);
  for (const s of d.querySelectorAll('sup.md-fn-ref')) s.replaceWith(`{${s.textContent}}`);
  for (const b of d.querySelectorAll('br')) b.replaceWith('/');
  d.querySelectorAll('.md-footnotes, .md-anchor').forEach((e) => e.remove());
  return (d.textContent ?? '').replace(/\s+/g, ' ').trim();
};
const notes = (md: string): string[] =>
  [...dom(md).querySelectorAll('.md-footnotes li')].map((li) => {
    li.querySelector('.md-fn-back')?.remove();
    return `${li.id.slice(3)}: ${li.textContent!.trim()}`;
  });

describe('footnote definitions (§3.12)', () => {
  it('only at column 0 and with a space; anywhere else the line stays as text', () => {
    expect(text('  [^1]: x')).toBe('[^1]: x');
    expect(text('> [^1]: x')).toBe('[^1]: x');
    expect(text('- [^1]: x')).toBe('[^1]: x');
    expect(text('[^1]:x')).toBe('[^1]:x');
    expect(text('[^1]: https://a.example "t"\n\n  [^2]: https://b.example')).toBe('[^2]: https://b.example');
  });

  it('there, a defined id is a reference like any other', () => {
    expect(text('> [^1]: x\n\n[^1]: n')).toBe('{1}: x');
  });

  it('an ordinary link definition still works', () => {
    expect(dom('[a][x]\n\n[x]: https://a.example').querySelector('a')?.getAttribute('href')).toBe('https://a.example');
  });

  it('the line is removed: the paragraph goes on, the list stays tight', () => {
    const p = dom('x[^1]\n[^1]: n\ny');
    expect(p.querySelectorAll('.md-b > p')).toHaveLength(1);
    expect(text('x[^1]\n[^1]: n\ny')).toBe('x{1}/y');
    expect(dom('- a[^1]\n[^1]: n\n- b').querySelector('li p')).toBeNull();
    expect(dom('- a[^1]\n[^1]: n\n- b').querySelectorAll('ul')).toHaveLength(1);
  });

  it('blocks keep the lines of the source, also with a definition above or inside', () => {
    const at = (md: string) => renderBlocks(md).filter((b) => b.key !== 'footnotes').map((b) => [b.line, b.endLine]);
    expect(at('[^1]: n\n[^2]: m\n\na[^1]\n\nb')).toEqual([[3, 4], [5, 6]]);
    expect(at('x[^1]\n[^1]: n\ny\n\nz')).toEqual([[0, 3], [4, 5]]);
  });
});

describe('footnote numbers (§3.12)', () => {
  it('a reference in code or escaped does not count, and its note is dropped', () => {
    for (const other of ['`[^b]`', '\\[^b]', '`` `[^b]` ``', '![x[^b]](a.png)']) {
      const md = `${other} a[^a]\n\n[^b]: B\n[^a]: A`;
      expect(text(md), other).toContain('a{1}');
      expect(notes(md), other).toEqual(['a: A']);
    }
  });

  it('references inside used definitions count, after those of the body', () => {
    const md = 'x[^1] y[^3]\n\n[^1]: one[^2]\n[^2]: two[^1]\n[^3]: three';
    expect(text(md)).toBe('x{1} y{2}');
    expect(notes(md)).toEqual(['1: one3', '3: three', '2: two1']);
  });

  it('a definition nobody reaches goes with the references in it', () => {
    expect(notes('x\n\n[^1]: one[^2]\n[^2]: two')).toEqual([]);
    expect(notes('x[^3]\n\n[^1]: one[^2]\n[^2]: two\n[^3]: three')).toEqual(['3: three']);
  });

  it('document order runs through tables, lists, quotes and callouts', () => {
    const md = '| h[^a] |\n|---|\n| c[^b] |\n\n- i[^c]\n  - j[^d]\n\n> [!note] t[^e]\n> **b**[^f]\n\n# H[^g]\n\n' + [...'gfedcba'].map((x) => `[^${x}]: ${x}`).join('\n');
    expect(notes(md)).toEqual([...'abcdefg'].map((x) => `${x}: ${x}`));
    expect(text(md)).toBe('h{1} c{2} i{3} j{4} t{5}b{6} H{7}');
  });

  it('typing with a document cache gives what a fresh render gives', () => {
    const cache = createDocRenderCache();
    const steps = ['a[^1]\n\nb', 'a[^1]\n\nb\n\n[^1]: n', 'a[^1] `[^2]`\n\nb\n\n[^1]: n[^2]\n[^2]: m', 'a `[^1]`\n\nb\n\n[^1]: n[^2]\n[^2]: m', 'a[^2]\n\nb[^1]\n[^1]: n\nc\n\n[^2]: m'];
    for (const s of steps) expect(renderBlocks(s, { cache })).toEqual(renderBlocks(s));
  });
});

describe('an unclosed inline tag takes nothing with it (§3.9)', () => {
  it('only the tag goes; the text after it stays', () => {
    for (const tag of ['script', 'style', 'title', 'textarea', 'xmp', 'noembed', 'noframes', 'noscript', 'plaintext', 'template', 'svg', 'math', 'select', 'object', 'SCRIPT', 'script src="https://x.example/a.js"', 'style media=">"']) {
      expect(text(`a <${tag}>b **c**`), tag).toBe('a b c');
    }
    expect(text('a <script>b `</script>` c')).toBe('a b </script> c');
    expect(text('a <script>b \\</script> c')).toBe('a b </script> c');
  });

  it('what a code span or an escape holds closes nothing, wherever the tag is', () => {
    expect(text('`x` a <script>b ``</script> ` c`` d')).toBe('x a b </script> ` c d');
    expect(text('a <script>b ``` c</script>d')).toBe('a d'); // backticks nobody closes are text
    expect(text('a <script>b \\`c</script> `d')).toBe('a `d');
    expect(text('*a <script>b* <title>c</title> d <script>e')).toBe('a b d e');
  });

  it('closed, its content is dropped as before', () => {
    expect(text('a <script>b</script> c')).toBe('a c');
    expect(text('a <style>b</STYLE > c')).toBe('a c');
  });

  it('each block on its own: the next list item cannot close it', () => {
    expect(text('- a <script>b\n- c</script> d')).toBe('a b c d');
  });

  it('what comes back is never live', () => {
    const md = [
      'a <script>alert(1)', 'a <script>x &lt;img src=x onerror=alert(1)&gt; < y',
      'a <style>* {} <img src=x onerror=alert(1)>', 'a <svg><script>alert(1)', 'a <template><img src=x onerror=alert(1)>',
      'a <noscript><p title="</noscript><img src=x onerror=alert(1)>">', 'a <textarea><script>alert(1)', 'a <math><mtext><table><mglyph><style><img src=x onerror=alert(1)>',
      'a <iframe src="https://evil.example/">b', 'a <plaintext><script>alert(1)</script>',
      'a <script <script>>alert(1)', 'a <xmp><a href="javascript:alert(1)">z',
    ];
    for (const m of md) {
      const d = dom(m);
      expect(d.querySelector('script, style, svg, math, template, textarea, noscript, object, iframe'), m).toBeNull();
      for (const el of d.querySelectorAll('*')) {
        for (const a of el.attributes) {
          expect(a.name.startsWith('on'), m).toBe(false);
          expect(/^\s*javascript:/i.test(a.value), m).toBe(false);
        }
      }
    }
    expect(text(md[1])).toBe('a x <img src=x onerror=alert(1)> < y');
  });

  it('media without its closing tag shows, and so does the text after it', () => {
    const d = dom('a <video src="v.mp4" controls>b');
    expect(d.querySelector('video')?.textContent).toBe('');
    expect(d.textContent).toContain('b');
  });

  it('many of them stay cheap', () => {
    const t0 = performance.now();
    renderMarkdown('a <script>'.repeat(3000));
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  // Something closes, so what follows each tag has to be read.
  it.each([
    ['a closing tag of another kind', 'a <script>'.repeat(3000) + ' </b>'],
    ['code spans and escapes', 'a <script> `</script>` \\</script> '.repeat(1500) + '</b>'],
    ['tags in emphasis', '*a <script>* '.repeat(3000) + '</b>'],
    ['backticks nothing closes', 'a ' + '<script>'.repeat(50) + '`'.repeat(20000) + 'x'.repeat(20000) + '</b>'],
    ['backtick runs of every length', 'a ' + Array.from({ length: 250 }, (_, i) => '<script> ' + '`'.repeat(i + 1)).join(' ') + '</b>'],
    ['tags that never end', 'a <script '.repeat(3000) + '</b>'],
    ['others inside emphasis, both with something closed', '*a <script></i>* <script> '.repeat(1500) + '</b>'],
    ['all of them closed', 'a <title>b</title> '.repeat(2000)],
  ])('nor do many before %s', (_name, md) => {
    const t0 = performance.now();
    renderMarkdown(md);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});

describe('embeds (§3.14, §3.16)', () => {
  it('a pipe after any backslash does not split, so two backslashes give no size', () => {
    for (const md of ['![[a.png|x\\\\|400]]', '![x\\\\|400](a.png)', '![[a.png|x\\|400]]']) {
      const e = dom(md).querySelector('.md-embed')!;
      expect(e.getAttribute('data-w'), md).toBeNull();
      expect(e.getAttribute('data-alt'), md).toContain('400');
    }
    expect(dom('![[a.png|x|400]]').querySelector('.md-embed')!.getAttribute('data-w')).toBe('400px');
  });

  it('a marker at the end of an embed line is hidden, and links reach the embed by it', () => {
    for (const md of ['![[nota]] ^id', '![x](a.png) ^id', '![x](https://youtu.be/abcdefghijk) ^id']) {
      const e = dom(md).querySelector('.md-embed')!;
      expect(e.getAttribute('data-block'), md).toBe('id');
      expect(e.textContent, md).not.toContain('^id');
    }
  });

  it('a marker alone under an embed stays text; under a paragraph it names it', () => {
    expect(text('![[nota]]\n\n^id')).toContain('^id');
    expect(dom('![[nota]]\n\n^id').querySelector('[data-block]')).toBeNull();
    expect(dom('para\n\n^id').querySelector('p')!.getAttribute('data-block')).toBe('id');
    expect(dom('see ![[nota]]\n\n^id').querySelector('p')!.getAttribute('data-block')).toBe('id');
  });
});
