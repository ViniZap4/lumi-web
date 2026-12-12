// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { mapTaskIndex, noteLinksIn, panelBodySource, textTaskCounts, linkOnlyTarget, resolveLinkOnly, bodyEditEnd } from './panel-body.ts';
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
  const shown = panelBodySource(BODY);

  it('blanks the title line and the comments section, keeping the lines and offsets', () => {
    expect(shown.split('\n')).toHaveLength(BODY.split('\n').length);
    expect(shown).toHaveLength(BODY.length);
    expect(shown).not.toContain('# LUMI-251');
    expect(shown).not.toContain('[!comment]');
    expect(shown).not.toContain('Comentários');
    expect(shown).toContain('## Depois');
    expect(shown).toContain('- [x] Dono do sink');
  });

  it('a comment callout outside the section renders in place; the book heading counts', () => {
    const b = 'Texto\n\n> [!comment] @a · 2026-12-07 22:24 ^c1\n> hi\n';
    expect(panelBodySource(b)).toContain('[!comment]');
    expect(panelBodySource('## Discussão\n> [!comment] @a · 2026-12-07 22:24 ^c1\n> hi\n', 'Discussão')).not.toContain('[!comment]');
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

describe('linkOnlyTarget / resolveLinkOnly (LUMI-235)', () => {
  const notes = [
    { id: 'a', path: 'Notas/Teste LUMI-214.md', title: 'Teste LUMI-214' },
    { id: 'b', path: 'Quadros/Ideia.md', title: 'Uma ideia' },
  ];
  it('takes a card that is only a link or an embed', () => {
    expect(linkOnlyTarget('![[Teste LUMI-214]]')).toEqual({ target: 'Teste LUMI-214', md: false });
    expect(linkOnlyTarget('  [[Teste LUMI-214|apelido]] ')).toEqual({ target: 'Teste LUMI-214', md: false });
    expect(linkOnlyTarget('[x](../Quadros/Ideia.md)')).toEqual({ target: '../Quadros/Ideia.md', md: true });
    expect(linkOnlyTarget('[x](<Ideia.md>)')).toEqual({ target: 'Ideia.md', md: true });
  });
  it('leaves cards with more text, or external links, alone', () => {
    expect(linkOnlyTarget('Ver [[Teste]] amanhã')).toBeNull();
    expect(linkOnlyTarget('[[a]] [[b]]')).toBeNull();
    expect(linkOnlyTarget('[x](https://e.com/a.md)')).toBeNull();
    expect(linkOnlyTarget('texto')).toBeNull();
  });
  it('resolves wikilinks by path, title, then name, and md links from the board folder', () => {
    expect(resolveLinkOnly(notes, { target: 'Teste LUMI-214', md: false }, 'Quadros/B.md')?.id).toBe('a');
    expect(resolveLinkOnly(notes, { target: 'uma ideia', md: false }, 'Quadros/B.md')?.id).toBe('b');
    expect(resolveLinkOnly(notes, { target: 'Ideia.md', md: true }, 'Quadros/B.md')?.id).toBe('b');
    expect(resolveLinkOnly(notes, { target: '../Notas/Teste LUMI-214.md', md: true }, 'Quadros/B.md')?.id).toBe('a');
    expect(resolveLinkOnly(notes, { target: 'Nada', md: false }, 'Quadros/B.md')).toBeNull();
  });
});

describe('bodyEditEnd (panel in-place editor)', () => {
  it('stops before the trailing comments and their heading', () => {
    const b = 'Texto\n\n- [ ] a\n\n## Comentários\n\n> [!comment] @a · 2026-12-07 21:02 ^c1\n> oi\n';
    expect(b.slice(0, bodyEditEnd(b))).toBe('Texto\n\n- [ ] a');
  });
  it('cuts nothing without comments or when prose follows them', () => {
    expect(bodyEditEnd('Texto\n')).toBe(6);
    const b = 'A\n\n> [!comment] @a · 2026-12-07 21:02 ^c1\n> oi\n\nB\n';
    expect(bodyEditEnd(b)).toBe(b.length);
  });
});
