import { describe, it, expect } from 'vitest';
import { suggest, wikiName, CALLOUTS, type IndexView, type SuggestInput } from './providers.ts';
import type { NoteSummary } from '../types.ts';

const note = (id: string, path: string, title: string, updated = '2026-01-01'): NoteSummary => ({ id, vault_id: 'v', path, title, created_at: '', updated_at: updated });
const NOTES = [
  note('road', 'work/roadmap.md', 'Roadmap', '2026-03-01'),
  note('self', 'me.md', 'Me'),
  note('idea', 'ideas.md', 'Ideas', '2026-05-01'),
  note('dup1', 'a/index.md', 'A'),
  note('dup2', 'b/index.md', 'B'),
];
const IDX: IndexView = {
  notes: () => NOTES,
  selfID: () => 'self',
  tags: () => [{ name: 'project', count: 4 }, { name: 'personal', count: 2 }, { name: 'lumi/web', count: 1 }],
  fmKeys: () => [{ name: 'tags', count: 9 }, { name: 'kanban-plugin', count: 2 }],
  media: () => ['img/photo.png', 'clip.mp4'],
  headings: (id) => (id === 'road' ? ['Q1 goals', 'Q2 goals', 'Risks'] : id === 'self' ? ['Mine'] : null),
  blocks: (id) => (id === 'road' ? ['b1', 'risk-2'] : null),
  languages: () => [
    { token: 'javascript', name: 'JavaScript', ids: ['javascript', 'js'] },
    { token: 'python', name: 'Python', ids: ['python', 'py'] },
  ],
};

function at(text: string, o: Partial<SuggestInput> = {}): SuggestInput {
  const i = text.indexOf('|');
  const before = i < 0 ? text : text.slice(0, i);
  const after = i < 0 ? '' : text.slice(i + 1);
  return { before, after, pos: before.length, inCode: false, closingFence: false, fmAbove: null, explicit: false, ...o };
}
const V1_ONLY = { snippets: false, closers: false, words: false };
const labels = (t: string, o?: Partial<SuggestInput>) => suggest(at(t, o), IDX)?.items.map((x) => x.label) ?? null;
const WIKI: IndexView = { ...IDX, linkFormat: () => 'wiki' };

describe('wikilink headings and blocks (markdown link format, the default)', () => {
  it('accepting rewrites the whole `[[nota#título` (+ `]]`) to a markdown link', () => {
    const r = suggest(at('see [[Roadmap#q2|]] x'), IDX)!;
    expect(r.items[0]).toMatchObject({ label: 'Q2 goals', kind: 'heading', insert: '[Q2 goals](<work/roadmap.md#Q2 goals>)', extend: { before: '[[Roadmap#'.length, after: 2 } });
    expect(suggest(at('[[Roadmap#^ri'), IDX)!.items[0]).toMatchObject({ insert: '[Roadmap](work/roadmap.md#^risk-2)', extend: { before: '[[Roadmap#^'.length, after: 0 } });
    // An alias after the cursor keeps the wikilink.
    expect(suggest(at('[[roadmap#Ri||al]]'), IDX)!.items[0].insert).toBe('Risks');
    // `![[` embeds stay wikilinks.
    expect(suggest(at('![[roadmap#Ri'), IDX)!.items[0].insert).toBe('Risks]]');
  });
});

describe('wikilink headings and blocks (wiki link format)', () => {
  it('[[note# lists the target headings and closes the link', () => {
    const r = suggest(at('see [[Roadmap#q2'), WIKI)!;
    expect(r.items[0]).toMatchObject({ label: 'Q2 goals', kind: 'heading', insert: 'Q2 goals]]' });
    expect(r.from).toBe('see [[Roadmap#'.length);
  });
  it('reuses an existing ]] or |alias', () => {
    expect(suggest(at('[[work/roadmap#Ri|]] x'), WIKI)!.items[0].insert).toBe('Risks');
    expect(suggest(at('[[roadmap#Ri||al]]'), WIKI)!.items[0].insert).toBe('Risks');
  });
  it('[[# is the current note; [[note#^ lists block ids', () => {
    expect(labels('[[#')).toEqual(['Mine']);
    expect(suggest(at('[[Roadmap#^ri'), WIKI)!.items[0]).toMatchObject({ label: '^risk-2', insert: 'risk-2]]', kind: 'block' });
  });
  it('an unindexed target asks for its facts; an unknown one is nothing', () => {
    expect(suggest(at('[[Ideas#'), IDX)).toMatchObject({ needs: 'idea', items: [] });
    expect(suggest(at('[[Nope#'), IDX)).toBeNull();
  });
});

describe('embeds', () => {
  it('![[ lists notes (recent first) and media, inserting the full-path target', () => {
    const r = suggest(at('![['), IDX)!;
    expect(r.items.map((x) => x.label).slice(0, 2)).toEqual(['Ideas', 'Roadmap']);
    expect(r.items.map((x) => x.label)).not.toContain('Me');
    expect(r.items.find((x) => x.kind === 'media')).toMatchObject({ label: 'photo.png', insert: '![photo.png](img/photo.png)', extend: { before: 3, after: 0 } });
    // LUMI-337: a file has one form, whatever the link format; what closes
    // the old one goes with it.
    for (const linkFormat of ['wiki', 'markdown'] as const) {
      expect(suggest(at('![[phot|]] fim'), { ...IDX, linkFormat: () => linkFormat })!.items.find((x) => x.kind === 'media')).toMatchObject({ insert: '![photo.png](img/photo.png)', extend: { before: 3, after: 2 } });
    }
    // The caret inside a name already there: nothing of it stays behind.
    expect(suggest(at('![[pho|to.png]] fim'), IDX)!.items.find((x) => x.kind === 'media')).toMatchObject({ insert: '![photo.png](img/photo.png)', extend: { before: 3, after: 'to.png]]'.length } });
    expect(suggest(at('![[pho|to.png|400]]'), IDX)!.items.find((x) => x.kind === 'media')).toMatchObject({ insert: 'img/photo.png', extend: { before: 0, after: 'to.png'.length } });
    expect(suggest(at('![[Road|map]]'), IDX)!.items[0]).toMatchObject({ insert: 'work/roadmap', extend: { before: 0, after: 3 } });
    // Text after an embed still open is not its name.
    expect(suggest(at('![[phot| e o resto | da linha'), IDX)!.items.find((x) => x.kind === 'media')).toMatchObject({ insert: '![photo.png](img/photo.png)', extend: { before: 3, after: 0 } });
    // One with its own fields only changes file.
    const kept = suggest(at('![[phot||400]]'), IDX)!.items.find((x) => x.kind === 'media')!;
    expect([kept.insert, kept.extend]).toEqual(['img/photo.png', undefined]);
    expect(suggest(at('![[road|]]'), IDX)!.items[0]).toMatchObject({ label: 'Roadmap', insert: 'work/roadmap' });
  });
  it('wikiName: the file name, or the path when ambiguous', () => {
    expect(wikiName(NOTES[0], NOTES)).toBe('roadmap');
    expect(wikiName(NOTES[3], NOTES)).toBe('a/index');
  });
});

describe('tags', () => {
  it('#q at a boundary lists book tags with counts', () => {
    const r = suggest(at('text #pe'), IDX)!;
    expect(r.items[0]).toMatchObject({ label: '#personal', insert: 'personal', detail: '2 notas', kind: 'tag' });
    expect(r.from).toBe('text #'.length);
    expect(labels('(#lu')).toEqual(['#lumi/web']);
  });
  it('matches the query as typed (no loose subsequence: Enter accepts)', () => {
    expect(labels('#pro')).toEqual(['#project']);
    expect(labels('#web')).toEqual(['#lumi/web']);
    expect(labels('#xyz')).toBeNull();
  });
  it('needs a character; not mid-word, in code, in a link destination or for digits', () => {
    expect(labels('text #')).toBeNull();
    expect(labels('a#pro')).toBeNull();
    expect(labels('x #pro', { inCode: true })).toBeNull();
    expect(labels('[x](#pro', { providers: V1_ONLY })).toBeNull();
    expect(labels('[x](#pro')).toEqual(['Fechar )']); // v2 closer
    expect(labels('#12')).toBeNull();
  });
});

describe('callouts', () => {
  it('> [! lists the 11 kinds with pt-BR labels and the canonical keyword', () => {
    const r = suggest(at('> [!'), IDX)!;
    expect(r.items).toHaveLength(CALLOUTS.length);
    expect(r.items[4]).toMatchObject({ label: 'Dica', detail: 'tip', insert: 'tip]' });
    expect(r.section).toContain(']+');
  });
  it('matches labels (accent-insensitive), keywords and aliases; reuses a ]', () => {
    expect(labels('> [!cita')).toContain('Citação');
    expect(labels('> > [!avi')![0]).toBe('Aviso');
    expect(suggest(at('> [!bug'), IDX)!.items[0].insert).toBe('danger]');
    const r = suggest(at('> [!ti|]'), IDX)!;
    expect(r.to - r.from).toBe(3);
  });
  it('not outside a quote', () => {
    expect(labels('[!tip', { providers: V1_ONLY })).toBeNull();
  });
});

describe('code fences', () => {
  it('``` + query lists languages incl. mermaid and math', () => {
    expect(labels('```py')).toEqual(['python']);
    expect(labels('~~~mer')).toEqual(['mermaid']);
    expect(labels('```ma')![0]).toBe('math');
    expect(labels('```js')).toEqual(['javascript']);
  });
  it('nothing on a bare fence (Enter must make a newline) or a closing fence', () => {
    expect(labels('```')).toBeNull();
    expect(labels('```', { explicit: true })!.length).toBeGreaterThan(2);
    expect(labels('```py', { closingFence: true })).toBeNull();
  });
});

describe('frontmatter', () => {
  it('keys used across the book, minus those present', () => {
    const r = suggest(at('ka', { fmAbove: ['title: x'] }), IDX)!;
    expect(r.items[0]).toMatchObject({ label: 'kanban-plugin', insert: 'kanban-plugin: ', kind: 'key' });
    expect(labels('t', { fmAbove: ['title: x'] })).toEqual(['tags']);
    expect(suggest(at('ta|: [a]', { fmAbove: [] }), IDX)!.items[0].insert).toBe('tags');
  });
  it('tags: list items and inline lists suggest book tags', () => {
    expect(labels('  - pro', { fmAbove: ['title: x', 'tags:', '  - a'] })).toEqual(['project']);
    expect(labels('  - pro', { fmAbove: ['aliases:'] })).toBeNull();
    expect(labels('tags: [a, pe', { fmAbove: [] })).toEqual(['personal']);
  });
  it('no tag popup in frontmatter prose', () => {
    expect(labels('note: #pro', { fmAbove: [] })).toBeNull();
  });
});
