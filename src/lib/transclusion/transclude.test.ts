// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderBlocks, blocksToHTML } from '../markdown.ts';
import { transclude, type TranscludeHost, type TNote } from './transclude.ts';
import { findTarget } from './reveal.ts';
import { classifyLink } from '../link-open.ts';
import type { NoteSummary } from '../types.ts';

const BOOK: Record<string, { note: TNote; body: string }> = {};
function add(path: string, body: string, title?: string): void {
  const id = path.replace(/\.md$/, '');
  BOOK[id] = { note: { id, path, title: title ?? null, updated_at: '1' }, body };
}
add('plano.md', '# Plano\n\n## Riscos\n\nRisco um. ^r1\n\n## Fim\n\nfim', 'Plano de Projeto');
add('a.md', '# A\n\n![[b]]');
add('b.md', '# B\n\n![[a]]');
add('d1.md', '![[d2]]');
add('d2.md', '![[d3]]');
add('d3.md', '![[d4]]');
add('d4.md', 'fundo');
add('xss.md', '<img src=x onerror="alert(1)"><script>alert(1)</script>ok');

function host(opts: { linkable?: (n: TNote | null) => boolean } = {}): TranscludeHost & { loads: string[] } {
  const loads: string[] = [];
  return {
    loads,
    resolve: (target, from) => {
      if (!target) return from;
      const t = target.toLowerCase();
      return Object.values(BOOK).find((x) => x.note.id === t || x.note.title?.toLowerCase() === t)?.note ?? null;
    },
    load: async (n) => {
      loads.push(n.id);
      return BOOK[n.id]?.body ?? null;
    },
    linkable: opts.linkable ?? (() => true),
  };
}

function render(md: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'md-body';
  el.innerHTML = blocksToHTML(renderBlocks(md));
  document.body.append(el);
  return el;
}

describe('transclude', () => {
  it('fills a section with the shared renderer, framed with its source', async () => {
    const root = render('antes\n\n![[plano#Riscos]]\n\ndepois');
    await transclude(root, host(), null);
    const frame = root.querySelector('.md-tx')!;
    expect(frame.querySelector('.md-tx-head')!.textContent).toBe('Plano de Projeto › Riscos');
    expect(frame.querySelector('.md-tx-head')!.getAttribute('data-wiki-link')).toBe('plano#Riscos');
    const body = frame.querySelector('.md-tx-body')!;
    expect(body.querySelector('h2')!.textContent).toContain('Riscos');
    expect(body.textContent).toContain('Risco um.');
    expect(body.textContent).not.toContain('^r1');
    expect(body.textContent).not.toContain('fim');
  });

  it('card scale (board cards, canvas nodes): an "abrir" link beside the source, nested embeds plain', async () => {
    const root = render('![[plano#Riscos]]\n\n![[a]]');
    await transclude(root, host(), null, { card: true });
    const cards = root.querySelectorAll(':scope .md-b > .md-embed-note > .md-tx-card');
    expect(cards.length).toBe(2);
    const open = cards[0].querySelector(':scope > .md-tx-top > a.md-tx-open')!;
    expect(open.textContent).toBe('abrir');
    expect(open.getAttribute('data-wiki-link')).toBe('plano#Riscos');
    expect(cards[0].querySelector('.md-tx-body h2')!.textContent).toContain('Riscos');
    // Depth 2 stays the plain frame (one "abrir" per card embed).
    expect(cards[1].querySelectorAll('.md-tx-open').length).toBe(1);
  });

  it('a block transclusion and a same-note one', async () => {
    const root = render('![[plano#^r1]]');
    await transclude(root, host(), null);
    expect(root.querySelector('.md-tx-body')!.textContent!.trim()).toBe('Risco um.');
    const self = render('## Um\n\num\n\n## Dois\n\n![[#Um]]');
    await transclude(self, host(), { id: 'self', path: 'self.md' });
    // The section embedding itself is the self note's (#Um) — no cycle here.
    expect(self.querySelector('.md-tx-body')).toBeNull();
    expect(self.querySelector('.md-tx-chip')!.textContent).toContain('não encontrado');
  });

  it('missing note / heading: a muted chip that is still a link', async () => {
    const root = render('![[nada]]\n\n![[plano#Inexistente]]');
    await transclude(root, host(), null);
    const chips = root.querySelectorAll('.md-tx-chip');
    expect(chips[0].textContent).toBe('não encontrado: nada');
    expect(chips[0].getAttribute('data-wiki-link')).toBe('nada');
    expect(chips[1].textContent).toBe('não encontrado: plano#Inexistente');
    expect(chips[1].getAttribute('data-wiki-link')).toBe('plano#Inexistente');
  });

  it('a cycle stops with a ⟲ chip; depth 4 is a chip', async () => {
    const root = render('![[a]]');
    await transclude(root, host(), { id: 'host', path: 'host.md' });
    const chip = root.querySelector('.md-tx .md-tx .md-tx-chip')!;
    expect(chip.textContent).toBe('⟲ a');
    expect(chip.getAttribute('data-tx-state')).toBe('cycle');

    const deep = render('![[d1]]');
    await transclude(deep, host(), { id: 'host', path: 'host.md' });
    expect(deep.querySelectorAll('.md-tx').length).toBe(3);
    expect(deep.querySelector('[data-tx-state="depth"]')!.textContent).toBe('⟲ d4');
  });

  it('at most 20 per rendered note', async () => {
    const root = render(Array.from({ length: 22 }, () => '![[plano#Fim]]').join('\n\n'));
    await transclude(root, host(), null);
    expect(root.querySelectorAll('.md-tx').length).toBe(20);
    expect(root.querySelectorAll('[data-tx-state="limit"]').length).toBe(2);
  });

  it('fragments are sanitised like any note content', async () => {
    const root = render('![[xss]]');
    await transclude(root, host(), null);
    const body = root.querySelector('.md-tx-body')!;
    expect(body.innerHTML).not.toContain('onerror');
    expect(body.querySelector('script')).toBeNull();
  });

  it('publish reader: an unpublished target is a chip without a link', async () => {
    const root = render('![[nada#x]]');
    await transclude(root, host({ linkable: (n) => !!n }), null);
    const chip = root.querySelector('.md-tx-chip')!;
    expect(chip.tagName).toBe('SPAN');
    expect(chip.hasAttribute('data-wiki-link')).toBe(false);
  });

  it('inline ![[x]] stays a chip (no transclusion inline)', async () => {
    const root = render('veja ![[plano]] aqui');
    await transclude(root, host(), null);
    expect(root.querySelector('.md-tx')).toBeNull();
  });
});

describe('heading / block targets', () => {
  it('finds headings by text, folded text, slug and nested path; blocks by id', () => {
    const root = render('# Plano\n\n## Título X\n\ntexto ^b1\n\n## Outro\n\n### Título X\n\nfim');
    expect(findTarget(root, 'Título X')!.textContent).toContain('Título X');
    expect(findTarget(root, 'titulo x')!.tagName).toBe('H2');
    expect(findTarget(root, 'titulo-x')!.tagName).toBe('H2');
    expect(findTarget(root, 'Outro#Título X')!.tagName).toBe('H3');
    expect(findTarget(root, '^b1')!.tagName).toBe('P');
    expect(findTarget(root, 'nada')).toBeNull();
  });

  it('classifyLink carries the anchor of [[n#h]], [[#h]] and [x](n.md#slug)', () => {
    const notes = [{ id: 'p', path: 'plano.md', title: 'Plano' }, { id: 'm', path: 'dir/me.md', title: 'Me' }] as NoteSummary[];
    expect(classifyLink(notes, 'dir/me.md', 'plano#Riscos', true)).toMatchObject({ kind: 'note', anchor: 'Riscos' });
    expect(classifyLink(notes, 'dir/me.md', '#^b1', true)).toMatchObject({ kind: 'note', note: { id: 'm' }, anchor: '^b1' });
    expect(classifyLink(notes, 'dir/me.md', '../plano.md#t%C3%ADtulo-x', false)).toMatchObject({ kind: 'note', anchor: 'título-x' });
    expect(classifyLink(notes, 'dir/me.md', 'plano', true)).not.toHaveProperty('anchor');
  });
});
