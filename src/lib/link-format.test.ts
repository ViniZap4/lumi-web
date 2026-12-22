import { describe, it, expect } from 'vitest';
import {
  markdownDestination, markdownNoteLink, noteLink, relativePath, relativizePastedLink, rootedMarkdownLink, shortestWikiName,
  transclusionLink, wikiNoteLink, linkLabel,
} from './link-format.ts';
import { findNoteByHref } from './links.ts';
import { classifyLink } from './link-open.ts';
import type { NoteSummary } from './types.ts';

const n = (path: string, title = ''): NoteSummary => ({ id: path, vault_id: 'v', path, title, created_at: '', updated_at: '' });
const BOOK = [
  n('Comece aqui.md', 'Comece aqui'),
  n('Formatação/Texto e citações.md', 'Texto e citações'),
  n('Formatação/Alinhamento e mídia.md'),
  n('Componentes/Blocos reutilizáveis.md'),
  n('Projetos/Plano(v2).md'),
  n('Projetos/plano.md', 'Plano do projeto'),
  n('Arquivo/plano.md'),
  n('Projetos/Mapa.canvas'),
];

describe('markdown link form (links contract §2)', () => {
  it('relative path from the linking note, <…> only when spaces/parens', () => {
    expect(relativePath('Comece aqui.md', 'Formatação/Texto e citações.md')).toBe('Formatação/Texto e citações.md');
    expect(relativePath('Formatação/Alinhamento e mídia.md', 'Componentes/Blocos reutilizáveis.md')).toBe('../Componentes/Blocos reutilizáveis.md');
    expect(markdownNoteLink('Comece aqui.md', BOOK[1])).toBe('[Texto e citações](<Formatação/Texto e citações.md>)');
    expect(markdownNoteLink('Projetos/x.md', BOOK[5])).toBe('[Plano do projeto](plano.md)');
    expect(markdownNoteLink('Comece aqui.md', BOOK[4])).toBe('[Plano(v2)](<Projetos/Plano(v2).md>)');
  });
  it('fragments: heading text as written, ^id; labels: alias > heading > title > stem', () => {
    expect(markdownNoteLink('Comece aqui.md', BOOK[1], { fragment: 'Citações longas' })).toBe('[Citações longas](<Formatação/Texto e citações.md#Citações longas>)');
    expect(markdownNoteLink('Projetos/x.md', BOOK[5], { fragment: 'Escopo' })).toBe('[Escopo](plano.md#Escopo)');
    expect(markdownNoteLink('Projetos/x.md', BOOK[5], { fragment: '^regra' })).toBe('[Plano do projeto](plano.md#^regra)');
    expect(markdownNoteLink('Projetos/x.md', BOOK[5], { fragment: 'A#B', alias: 'veja' })).toBe('[veja](plano.md#A#B)');
    expect(linkLabel(BOOK[3])).toBe('Blocos reutilizáveis');
  });
  it('LUMI-337: a `%`, `#` or `?` that would change the path is escaped, and nothing else', () => {
    const cases: [string, string][] = [
      ['C#/x.md', 'C%23/x.md'], ['o que?.md', '<o que%3F.md>'], ['a%20b.md', 'a%2520b.md'], ['100% de #1.md', '<100%25 de %231.md>'],
      ['100%.md', '100%.md'], ['Meta 100%.md', '<Meta 100%.md>'], ['%zz.md', '%zz.md'], ['a`b.md', 'a%60b.md'], ['foto:1.md', './foto:1.md'],
    ];
    for (const [path, dest] of cases) {
      expect(markdownDestination(path)).toBe(dest);
      expect(findNoteByHref([n(path), n('a b.md')], 'n.md', dest)?.path).toBe(path);
      const rooted = rootedMarkdownLink(n(path));
      expect(relativizePastedLink(rooted, 'n.md', [n(path)])).toBe(markdownNoteLink('n.md', n(path)));
    }
  });
  it('code in a heading: the link still finds it', () => {
    expect(markdownNoteLink('n.md', n('x.md', 'X'), { fragment: 'Usar `go` 100%' })).toBe('[Usar \\`go\\` 100%](<x.md#Usar %60go%60 100%25>)');
  });
  it('nothing else percent-encoded; <…> escapes \\ < >; ] escaped in the label', () => {
    expect(markdownDestination('a/a<b>.md')).toBe('<a/a\\<b\\>.md>');
    expect(markdownDestination('a/x.md', 'Título')).toBe('a/x.md#Título');
    expect(findNoteByHref([n('a/a<b>.md')], '', '<a/a\\<b\\>.md>')?.path).toBe('a/a<b>.md');
    expect(markdownNoteLink('', n('x.md', 'a [b]'))).toBe('[a \\[b\\]](x.md)');
  });
  it('round-trips through the markdown resolver and fragment router', () => {
    for (const from of ['Comece aqui.md', 'Formatação/Alinhamento e mídia.md', 'Projetos/x.md', 'a/b/c.md']) {
      for (const to of BOOK) {
        const link = markdownNoteLink(from, to, { fragment: 'Título com espaço' });
        const dest = /\]\((.*)\)$/.exec(link)![1];
        expect(findNoteByHref(BOOK, from, dest)?.path).toBe(to.path);
        const t = classifyLink(BOOK, from, dest.replace(/^<|>$/g, ''));
        expect(t).toMatchObject({ kind: 'note', anchor: 'Título com espaço' });
      }
    }
  });
});

describe('wiki form: shortest unambiguous path', () => {
  it('bare name when unique, else the shortest unique suffix', () => {
    expect(shortestWikiName(BOOK, 'Comece aqui.md', 'Formatação/Texto e citações.md')).toBe('Texto e citações');
    expect(shortestWikiName(BOOK, 'Comece aqui.md', 'Projetos/plano.md')).toBe('Projetos/plano');
    expect(shortestWikiName(BOOK, 'Comece aqui.md', 'Arquivo/plano.md')).toBe('Arquivo/plano');
    // From inside Projetos/ the relative stage makes the bare name exact.
    expect(shortestWikiName(BOOK, 'Projetos/x.md', 'Projetos/plano.md')).toBe('plano');
    expect(shortestWikiName(BOOK, '', 'Projetos/Mapa.canvas')).toBe('Mapa.canvas');
  });
  it('wikiNoteLink keeps fragment and alias', () => {
    expect(wikiNoteLink(BOOK, '', BOOK[1], { fragment: 'H', alias: 'veja' })).toBe('[[Texto e citações#H|veja]]');
    expect(noteLink('wiki', BOOK, '', BOOK[6])).toBe('[[Arquivo/plano]]');
    expect(noteLink('markdown', BOOK, '', BOOK[6])).toBe('[plano](Arquivo/plano.md)');
  });
  it('transclusion is always the full path', () => {
    expect(transclusionLink('Formatação/Texto e citações.md', 'Citações')).toBe('![[Formatação/Texto e citações#Citações]]');
    expect(transclusionLink('a.md')).toBe('![[a]]');
  });
});

describe('copy + paste', () => {
  it('a rooted copy is relativized on paste into another note', () => {
    const link = rootedMarkdownLink(BOOK[1], { fragment: 'Citações' });
    expect(link).toBe('[Citações](</Formatação/Texto e citações.md#Citações>)');
    expect(relativizePastedLink(link, 'Componentes/Blocos reutilizáveis.md', BOOK)).toBe('[Citações](<../Formatação/Texto e citações.md#Citações>)');
    expect(relativizePastedLink('[x](/nope.md)', 'a.md', BOOK)).toBeNull();
    expect(relativizePastedLink('text [x](</Comece aqui.md>)', 'a.md', BOOK)).toBeNull();
  });
  it('a deep link to a note of this book pastes as a link; others stay text', async () => {
    const { lumiPaste } = await import('./link-paste.ts');
    const { looksLikeLumiLink } = await import('./link-helper.ts');
    const deps = { notes: () => BOOK, fromPath: () => 'Componentes/x.md', linkFormat: () => 'markdown' as const, vaultID: () => 'v1' };
    const url = 'https://lumi.example/#/b/v1/n/' + encodeURIComponent('Comece aqui.md');
    expect(looksLikeLumiLink(url)).toBe(true);
    expect(lumiPaste(url, deps)).toBe('[Comece aqui](<../Comece aqui.md>)');
    expect(lumiPaste('https://lumi.example/#/b/other/n/x', deps)).toBeNull();
    expect(looksLikeLumiLink('[a](https://x)')).toBe(false);
    expect(looksLikeLumiLink('[a](</b.md>)')).toBe(true);
  });
});

describe('ambiguous wikilinks (links contract §1)', () => {
  it('classifyLink reports the pick and every candidate', () => {
    const t = classifyLink(BOOK, 'Comece aqui.md', 'plano', true);
    expect(t.kind).toBe('note');
    if (t.kind !== 'note') return;
    expect(t.ambiguous?.map((x) => x.path).sort()).toEqual(['Arquivo/plano.md', 'Projetos/plano.md']);
    expect(t.note.path).toBe(t.ambiguous![0].path);
    // An explicit path is never ambiguous; neither is a unique name.
    expect(classifyLink(BOOK, 'Comece aqui.md', 'Projetos/plano', true)).not.toHaveProperty('ambiguous');
    expect(classifyLink(BOOK, 'Comece aqui.md', 'Texto e citações', true)).not.toHaveProperty('ambiguous');
  });
});

describe('the editor and the planners write the same link', () => {
  it('link-format.ts ≡ ops/links.ts (markdownLink, shortest wiki)', async () => {
    const ops = await import('./ops/links.ts');
    const ix = new ops.LinkIndex(BOOK.map((x) => x.path));
    for (const from of ['Comece aqui.md', 'Formatação/Alinhamento e mídia.md', 'Projetos/x.md']) {
      for (const to of BOOK) {
        for (const frag of ['', 'Título com espaço', '^id', 'A(b)']) {
          const label = linkLabel(to, { fragment: frag });
          expect(markdownNoteLink(from, to, { fragment: frag })).toBe(ops.markdownLink(from, to.path, label, frag, frag !== ''));
        }
        expect(shortestWikiName(BOOK, from, to.path)).toBe(ix.shortestWikiTarget(from, to.path));
      }
    }
  });
});
