// Per-type icons (SPEC-NAVEGACAO §6) held to spec/vectors/icons/icons.json:
// the registry covers exactly the ids and maps the extensions the same.
import { describe, expect, it } from 'vitest';
import { ATTACHMENT_EXTENSIONS, ICON_IDS, ICONS_CORE, asIconId, attachmentIcon, bookIconId, issueIconId } from './icons.ts';
import { noteIconId } from './kindstyle.ts';
import { ICONS_MORE } from './icons-more.ts';
import { iconLabel } from './icon-labels.ts';

const ICONS = { ...ICONS_CORE, ...ICONS_MORE } as Record<(typeof ICON_IDS)[number], { path: string }>;

const a = import.meta.glob('/spec/vectors/icons/icons.json', { eager: true, import: 'default' });
const b = import.meta.glob('../../../spec/vectors/icons/icons.json', { eager: true, import: 'default' });
const doc = (Object.values(a)[0] ?? Object.values(b)[0]) as
  | { icons: { id: string; sf: string; nerd: string; ascii: string }[]; attachment_extensions: Record<string, string[]>; attachment_default: string }
  | undefined;

describe.skipIf(!doc)('icon vectors (web, enforced)', () => {
  it('covers exactly the vector ids (plus the SPEC-CORES-TIPOS ids)', () => {
    // §5.1 issue presets and §7.2 folder icons (kindstyle/kinds.json; A1 adds them to icons.json).
    const extra = ['issue.hotfix', 'issue.test', 'issue.docs', 'folder.star', 'folder.archive', 'folder.inbox', 'folder.people', 'folder.code', 'folder.media', 'folder.journal', 'folder.lock'];
    const want = [...new Set([...doc!.icons.map((i) => i.id), ...extra])].sort();
    expect([...ICON_IDS].sort()).toEqual(want);
  });
  it('maps the extensions the same', () => {
    expect(ATTACHMENT_EXTENSIONS).toEqual(doc!.attachment_extensions);
    for (const [kind, exts] of Object.entries(doc!.attachment_extensions)) {
      for (const e of exts) {
        expect(attachmentIcon(`x.${e}`)).toBe(`attachment.${kind}`);
        expect(attachmentIcon(`X.${e.toUpperCase()}`)).toBe(`attachment.${kind}`);
      }
    }
    expect(attachmentIcon('x.unknownext')).toBe(doc!.attachment_default);
    expect(attachmentIcon('noext')).toBe(doc!.attachment_default);
  });
});

describe('icon registry', () => {
  it('every id has a path and a label in both languages', () => {
    for (const id of ICON_IDS) {
      expect(ICONS[id].path.length, id).toBeGreaterThan(8);
      expect(iconLabel(id), id).toBeTruthy();
    }
  });
  it('resolves note types', () => {
    expect(noteIconId({ path: 'a.md' })).toBe('note');
    expect(noteIconId({ path: 'a.canvas' })).toBe('canvas');
    expect(noteIconId({ path: 'a.md', frontmatter: { 'kanban-plugin': 'board' } })).toBe('board');
    expect(noteIconId({ path: 'Modelos/x.md' })).toBe('note.template');
    expect(noteIconId({ path: 'Diário/2026-12-06.md' }, { dailyFolder: 'Diário' })).toBe('note.daily');
    expect(noteIconId({ path: 'p.md', frontmatter: { lumi: 'project', overview: true } })).toBe('project.overview');
    // SPEC-CORES-TIPOS C4: `scope: all` is the overview; templates win over frontmatter, folder from the book.
    expect(noteIconId({ path: 'p.md', frontmatter: { lumi: 'project', scope: 'all' } })).toBe('project.overview');
    expect(noteIconId({ path: 'Modelos/Issue.md', frontmatter: { lumi: 'issue', type: 'bug' } })).toBe('note.template');
    expect(noteIconId({ path: 'Templates/x.md' }, { templatesFolder: 'Templates' })).toBe('note.template');
    expect(noteIconId({ path: 'foto.PNG' })).toBe('attachment.image');
  });
  it('issue types: registry override, default, unknown', () => {
    expect(issueIconId('bug')).toBe('issue.bug');
    expect(issueIconId('spike')).toBe('issue.unknown');
    expect(issueIconId('spike', new Map([['spike', 'issue.feature']]))).toBe('issue.feature');
    expect(asIconId('issue.chore')).toBe('issue.chore');
    expect(asIconId('nope')).toBeNull();
  });
  it('books by binding', () => {
    expect(bookIconId({})).toBe('book');
    expect(bookIconId({ server_url: 'https://s' })).toBe('book.bound');
    expect(bookIconId({ server_url: 'https://s', mirror: true })).toBe('book.mirror');
  });
});
