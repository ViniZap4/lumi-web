// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mapTaskIndex, noteLinksIn, panelBodySource, textTaskCounts } from './panel-body.ts';
import { parseComments } from './ops/comments.ts';
import { taskMarkerInfo } from './markdown.ts';

const BODY = [
  '# LUMI-251 hjkl',
  '',
  '- [x] Dono do sink',
  '- [ ] Dono confirma',
  '',
  '## Comentários',
  '',
  '> [!comment] @vinizap · 2026-12-07 22:24 ^c1',
  '> - [ ] uma tarefa dentro do comentário',
  '',
  '> [!comment] @ana · 2026-12-07 22:31 · re ^c1 ^c2',
  '> Corrigido.',
  '',
  '## Depois',
  '',
  '- [/] tarefa depois dos comentários',
].join('\n');

describe('panel body (LUMI-271)', () => {
  const shown = panelBodySource(BODY, parseComments(BODY).comments);

  it('blanks the title line, the comment callouts and an emptied comments heading, keeping the lines', () => {
    expect(shown.split('\n')).toHaveLength(BODY.split('\n').length);
    expect(shown).not.toContain('# LUMI-251');
    expect(shown).not.toContain('[!comment]');
    expect(shown).not.toContain('Comentários');
    expect(shown).toContain('## Depois');
    expect(shown).toContain('- [x] Dono do sink');
  });

  it('keeps a comments heading that still has other content', () => {
    const b = '## Comments\n\nnotes kept\n\n> [!comment] @a · 2026-12-07 22:24 ^c1\n> hi\n';
    expect(panelBodySource(b, parseComments(b).comments)).toContain('## Comments');
  });

  it('maps a rendered task back to the full text by line (tasks inside comments skipped)', () => {
    const full = taskMarkerInfo(BODY);
    expect(mapTaskIndex(shown, BODY, 0)).toBe(0);
    expect(mapTaskIndex(shown, BODY, 1)).toBe(1);
    const last = mapTaskIndex(shown, BODY, 2);
    expect(BODY.slice(full[last].box - 1, full[last].box + 2)).toBe('[/]');
    expect(mapTaskIndex(shown, BODY, 9)).toBe(-1);
  });

  it('lists a card’s supporting notes: wikilinks and relative .md links, no embeds, no URLs, no code', () => {
    const t = 'Ver [[Roteiro]] e [[Pasta/Plano|o plano]] e [[Roteiro#Cena]]\n![[img.png]] [site](https://x.dev/a.md) [n](Notas/Uma%20nota.md) `[[nao]]`';
    expect(noteLinksIn(t).map((l) => l.target)).toEqual(['Roteiro', 'Pasta/Plano', 'Notas/Uma nota']);
  });

  it('counts a card’s tasks by status type, late by an open 📅 before today', () => {
    const typeOf = (s: string) => (s === 'x' ? 'DONE' : s === '/' ? 'IN_PROGRESS' : s === '-' ? 'CANCELLED' : 'TODO');
    const t = '- [x] a\n- [/] b 📅 2026-12-01\n- [ ] c 📅 2026-12-20\n- [-] d 📅 2026-12-01\n- [ ] e';
    expect(textTaskCounts(t, typeOf, '2026-12-10')).toEqual({ done: 1, doing: 1, todo: 2, canceled: 1, late: 1 });
  });
});
