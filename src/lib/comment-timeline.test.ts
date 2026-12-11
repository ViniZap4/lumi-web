// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { enhanceComments, parseCommentHead } from './comment-timeline.ts';
import { renderMarkdown } from './markdown.ts';

describe('comment timeline (SPEC-QUADRO-VIVO §10.1)', () => {
  it('parses headers; malformed is null', () => {
    expect(parseCommentHead('@vinizap (agente) · 2026-12-07 21:20 · re ^c1')).toEqual({ author: 'vinizap', agent: true, at: '2026-12-07T21:20', edited: false, re: 'c1' });
    expect(parseCommentHead('@ana · 2026-12-08 09:10 · editado')?.edited).toBe(true);
    expect(parseCommentHead('just a note')).toBeNull();
  });

  it('turns rendered comments into entries; replies and plain ones marked', () => {
    const d = document.createElement('div');
    d.innerHTML = renderMarkdown('> [!comment] @vinizap · 2026-12-10 19:43 ^c1\n> # test\n\n> [!comment] @ana · 2026-12-10 20:00 · re ^c1 ^c2\n> ok\n\n> [!comment] no header\n> x\n');
    enhanceComments(d, Date.parse('2026-12-10T21:43'));
    const els = [...d.querySelectorAll<HTMLElement>('.md-callout')];
    expect(els.map((e) => e.dataset.cmt)).toEqual(['root', 'reply', 'plain']);
    expect(els[0].querySelector('.md-cmt-who')?.textContent).toBe('vinizap');
    expect(els[0].querySelector('.md-cmt-av')?.textContent).toBe('V');
    expect(els[0].querySelector('h1')).not.toBeNull();
    enhanceComments(d);
    expect(d.querySelectorAll('.md-cmt-av').length).toBe(2);
  });
});
