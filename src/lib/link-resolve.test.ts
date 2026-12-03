import { describe, it, expect } from 'vitest';
import { resolveLinkPath, decodeTarget, linkTargetPath, displayTarget } from './link-resolve.ts';
import { classifyLink, findNoteByWiki } from './link-open.ts';
import { findNoteByHref } from './links.ts';
import type { NoteSummary } from './types.ts';

const n = (path: string, title = ''): NoteSummary => ({ id: path, vault_id: 'v', path, title, created_at: '', updated_at: '' });

// The "Exemplos" book (owner report #14–16).
const BOOK = [
  n('Comece aqui.md', 'Comece aqui'),
  n('Formatação/Texto e citações.md'),
  n('Formatação/Alinhamento e mídia.md'),
  n('Componentes/Blocos reutilizáveis.md'),
  n('Componentes/Usando componentes.md'),
  n('Projetos/Quadro do projeto.md'),
  n('Projetos/Mapa.canvas'),
];
const at = (p: string) => BOOK.find((x) => x.path === p)!;

describe('link resolution — Obsidian shortest path', () => {
  it('a basename from the book root finds the note in its folder', () => {
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Texto e citações')).toBe(at('Formatação/Texto e citações.md'));
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Blocos reutilizáveis')).toBe(at('Componentes/Blocos reutilizáveis.md'));
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Mapa.canvas')).toBe(at('Projetos/Mapa.canvas'));
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Mapa')).toBe(at('Projetos/Mapa.canvas'));
  });
  it('percent-encoded markdown destinations decode (#14: no `%20` leak)', () => {
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Texto%20e%20cita%C3%A7%C3%B5es.md')).toBe(at('Formatação/Texto e citações.md'));
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Forma%C3%A7%C3%A3o/Texto%20e%20citações.md')).toBeNull();
    expect(resolveLinkPath(BOOK, 'Comece aqui.md', 'Formata%C3%A7%C3%A3o/Texto%20e%20cita%C3%A7%C3%B5es.md')).toBe(at('Formatação/Texto e citações.md'));
    // Markdown links are exact (links contract §1): no shortest-path search.
    expect(findNoteByHref(BOOK, 'Comece aqui.md', 'Texto%20e%20citações.md#callouts')).toBeNull();
    expect(findNoteByHref(BOOK, 'Comece aqui.md', 'Formata%C3%A7%C3%A3o/Texto%20e%20citações.md#callouts')?.path).toBe('Formatação/Texto e citações.md');
  });
  it('markdown links: relative to the note folder, `/` = book root, `<…>` destinations', () => {
    expect(findNoteByHref(BOOK, 'Formatação/Alinhamento e mídia.md', '<Texto e citações.md#Citações>')?.path).toBe('Formatação/Texto e citações.md');
    expect(findNoteByHref(BOOK, 'Formatação/Alinhamento e mídia.md', '<../Componentes/Blocos reutilizáveis.md#^regra>')?.path).toBe('Componentes/Blocos reutilizáveis.md');
    expect(findNoteByHref(BOOK, 'Formatação/Alinhamento e mídia.md', '</Comece aqui.md>')?.path).toBe('Comece aqui.md');
    // Not relative to the folder → no root fallback for a `/`-less link.
    expect(findNoteByHref(BOOK, 'Formatação/Alinhamento e mídia.md', '<Comece aqui.md>')).toBeNull();
    expect(findNoteByHref(BOOK, 'Formatação/Alinhamento e mídia.md', 'Texto%20e%20cita%C3%A7%C3%B5es')?.path).toBe('Formatação/Texto e citações.md');
  });
  it('NFD file names match NFC text (macOS) and vice versa', () => {
    const nfd = [n('Formatação/Texto e citações.md'.normalize('NFD'))];
    expect(resolveLinkPath(nfd, '', 'Texto e citações')).toBe(nfd[0]);
    expect(resolveLinkPath(BOOK, '', 'Texto e citações'.normalize('NFD'))).toBe(at('Formatação/Texto e citações.md'));
  });
  it('relative to the folder first, then the root, then a unique suffix', () => {
    const book = [n('a/nota.md'), n('nota.md'), n('b/nota.md'), n('b/sub/x.md'), n('x.md')];
    expect(resolveLinkPath(book, 'a/outra.md', 'nota')?.path).toBe('a/nota.md');
    expect(resolveLinkPath(book, 'c/outra.md', 'nota')?.path).toBe('nota.md');
    expect(resolveLinkPath(book, 'b/y.md', 'sub/x')?.path).toBe('b/sub/x.md');
    expect(resolveLinkPath(book, 'c/y.md', 'sub/x')?.path).toBe('b/sub/x.md');
    expect(resolveLinkPath(book, 'c/y.md', 'x')?.path).toBe('x.md');
    expect(resolveLinkPath(book, 'c/y.md', '/b/nota.md')?.path).toBe('b/nota.md');
    expect(resolveLinkPath(book, 'b/sub/x.md', '../nota.md')?.path).toBe('b/nota.md');
    // Explicitly relative paths never fall back to a search.
    expect(resolveLinkPath(book, 'b/sub/x.md', './nota.md')).toBeNull();
  });
  it('case-sensitive before case-insensitive', () => {
    const book = [n('docs/Plano.md'), n('arquivo/plano.md')];
    expect(resolveLinkPath(book, '', 'Plano')?.path).toBe('docs/Plano.md');
    expect(resolveLinkPath(book, '', 'plano')?.path).toBe('arquivo/plano.md');
    expect(resolveLinkPath([n('docs/Plano.md')], '', 'PLANO')?.path).toBe('docs/Plano.md');
  });
  it('an ambiguous name prefers the linking note’s folder, then fewer segments, then the first path', () => {
    const book = [n('z/deep/nota.md'), n('y/nota.md'), n('x/nota.md')];
    expect(resolveLinkPath(book, 'z/deep/q/r.md', 'nota')?.path).toBe('z/deep/nota.md');
    expect(resolveLinkPath(book, 'w/r.md', 'nota')?.path).toBe('x/nota.md');
  });
  it('external, empty and control targets resolve to nothing', () => {
    expect(resolveLinkPath(BOOK, '', 'https://x.org/a.md')).toBeNull();
    expect(resolveLinkPath(BOOK, '', '//evil/x')).toBeNull();
    expect(resolveLinkPath(BOOK, '', '')).toBeNull();
    expect(resolveLinkPath(BOOK, '', 'a\u0000b')).toBeNull();
  });
  it('a file literally named with `%` still resolves', () => {
    const book = [n('50%25 off.md')];
    expect(resolveLinkPath(book, '', '50%25 off')?.path).toBe('50%25 off.md');
  });
  it('attachments: no note extensions, exact file names', () => {
    const files = [{ path: 'attachments/foto.png' }, { path: 'Formatação/img/Gráfico 1.png' }];
    expect(resolveLinkPath(files, 'Comece aqui.md', 'foto.png', { exts: [] })?.path).toBe('attachments/foto.png');
    expect(resolveLinkPath(files, 'Formatação/a.md', 'img/Gr%C3%A1fico%201.png', { exts: [] })?.path).toBe('Formatação/img/Gráfico 1.png');
    expect(resolveLinkPath(files, '', 'foto', { exts: [] })).toBeNull();
  });
  it('helpers', () => {
    expect(decodeTarget('a%20b')).toBe('a b');
    expect(decodeTarget('100%')).toBe('100%');
    expect(decodeTarget('%E0%A4%A')).toBe('%E0%A4%A');
    expect(linkTargetPath('Nota#Título|apelido')).toBe('Nota');
    expect(displayTarget('Texto%20e%20cita%C3%A7%C3%B5es.md')).toBe('Texto e citações.md');
  });
});

describe('wikilinks and fragments route through the resolver', () => {
  it('[[Nota]], [[Nota#Título]], [[Nota#^id]], [[Nota#H|alias]] and [[#H]]', () => {
    const from = 'Comece aqui.md';
    expect(classifyLink(BOOK, from, 'Texto e citações', true)).toEqual({ kind: 'note', note: at('Formatação/Texto e citações.md') });
    expect(classifyLink(BOOK, from, 'Texto e citações#Callouts', true)).toEqual({ kind: 'note', note: at('Formatação/Texto e citações.md'), anchor: 'Callouts' });
    expect(classifyLink(BOOK, from, 'Texto e citações#Toggles (callouts dobráveis)', true)).toMatchObject({ kind: 'note', anchor: 'Toggles (callouts dobráveis)' });
    expect(classifyLink(BOOK, from, 'Blocos reutilizáveis#^regra-de-ouro', true)).toMatchObject({ kind: 'note', anchor: '^regra-de-ouro', note: at('Componentes/Blocos reutilizáveis.md') });
    expect(classifyLink(BOOK, from, 'Usando componentes#Seção inteira|veja a transclusão', true)).toMatchObject({ kind: 'note', anchor: 'Seção inteira', note: at('Componentes/Usando componentes.md') });
    expect(classifyLink(BOOK, from, '#Atalhos úteis', true)).toEqual({ kind: 'note', note: at('Comece aqui.md'), anchor: 'Atalhos úteis' });
  });
  it('a missing target reports the decoded name', () => {
    expect(classifyLink(BOOK, 'Comece aqui.md', 'Nada%20aqui.md')).toEqual({ kind: 'missing', path: 'Nada aqui.md' });
    expect(classifyLink(BOOK, 'Comece aqui.md', 'Nada%20aqui', true)).toEqual({ kind: 'missing', path: 'Nada aqui' });
  });
  it('title stays the last resort', () => {
    expect(findNoteByWiki([n('x/abc.md', 'Meu título')], 'Meu título')?.path).toBe('x/abc.md');
  });
});
