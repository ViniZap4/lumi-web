import { describe, expect, it } from 'vitest';
import { Annotation, EditorSelection, EditorState } from '@codemirror/state';
import { ySyncFacet } from 'y-codemirror.next';
import { commentSectionLines, hideCommentSection } from './comment-section.ts';
import { hiddenCommentRange, liveComments } from './live-comments.ts';

// lumi-spec vectors/quadro/comments.json `section` (CommentSectionLines).
type Sec = { name: string; text: string; heading: string; expect: { start: number; end: number } | null };
const sub = import.meta.glob('/spec/vectors/quadro/comments.json', { eager: true, import: 'default' }) as Record<string, { section?: Sec[] }>;
const umb = import.meta.glob('../../../spec/vectors/quadro/comments.json', { eager: true, import: 'default' }) as Record<string, { section?: Sec[] }>;
const file = Object.values(sub)[0] ?? Object.values(umb)[0];
const cases = file?.section ?? [];

describe.skipIf(!cases.length)('CommentSectionLines vectors (vectors/quadro/comments.json section)', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    expect(commentSectionLines(c.text, c.heading)).toEqual(c.expect);
  });
});

const NOTE = ['# Nota', '', 'Texto.', '', '## Comentários', '', '> [!comment] @ana · 2026-12-10 10:00 ^c1', '> oi', '', '## Depois', 'fim'].join('\n');

describe('the comments section (SPEC-QUADRO-VIVO §10.1, §10.5)', () => {
  it('runs from the heading to the next heading of the same level; the book heading counts', () => {
    expect(commentSectionLines(NOTE)).toEqual({ start: 4, end: 9 });
    expect(commentSectionLines('## Discussão\n> x\n', 'discussao')).toEqual({ start: 0, end: 2 });
    expect(commentSectionLines('# Notas\ntexto')).toBeNull();
  });
  it('Reading blanks it and keeps lines and offsets; a callout elsewhere stays', () => {
    const out = hideCommentSection(NOTE);
    expect(out).toHaveLength(NOTE.length);
    expect(out).not.toContain('[!comment]');
    expect(out).toContain('## Depois');
    const loose = '> [!comment] @ana · 2026-12-10 10:00 ^c1\n> fora';
    expect(hideCommentSection(loose)).toBe(loose);
  });
});

describe('Live hides it as one atomic, read-only block', () => {
  // A stand-in binding: y-codemirror marks its transactions with its config.
  const conf = {} as never;
  const sync = Annotation.define<unknown>();
  const ySyncAnnotation = { of: () => sync.of(conf) };
  const state = (doc = NOTE) => EditorState.create({ doc, extensions: [ySyncFacet.of(conf), liveComments()] });
  it('covers the section lines', () => {
    const s = state();
    const h = hiddenCommentRange(s)!;
    expect(s.sliceDoc(h.from, h.to)).toMatch(/^## Comentários[\s\S]*> oi\n$/);
  });
  it('maps over plain typing and looks again when a heading changes', () => {
    let s = state();
    s = s.update({ changes: { from: 9, insert: 'mais ' } }).state;
    expect(s.sliceDoc(hiddenCommentRange(s)!.from).startsWith('## Comentários')).toBe(true);
    const head = s.doc.line(5).from;
    s = s.update({ changes: { from: head, to: head + 3 }, annotations: ySyncAnnotation.of() }).state;
    expect(hiddenCommentRange(s)).toBeNull();
  });
  it('a cursor inside or at its start goes before it; at the top of the note, after it', () => {
    let s = state();
    const h = hiddenCommentRange(s)!;
    s = s.update({ selection: EditorSelection.cursor(h.from + 3) }).state;
    expect(s.selection.main.head).toBe(h.from - 1);
    s = s.update({ selection: EditorSelection.cursor(h.from) }).state;
    expect(s.selection.main.head).toBe(h.from - 1);
    let t = state('## Comentários\n> [!comment] @ana · 2026-12-10 10:00 ^c1\n> oi\n# Fim\nx');
    t = t.update({ selection: EditorSelection.cursor(0) }).state;
    expect(t.selection.main.head).toBe(hiddenCommentRange(t)!.to + 1);
  });
  it('drops local typing that touches it and joins across its breaks', () => {
    const s = state();
    const h = hiddenCommentRange(s)!;
    for (const at of [h.from, h.from + 4, h.to]) expect(s.update({ changes: { from: at, insert: 'x' } }).state.doc.toString()).toBe(NOTE);
    expect(s.update({ changes: { from: h.from - 1, to: h.from } }).state.doc.toString()).toBe(NOTE); // a join above
    expect(s.update({ changes: { from: h.to, to: h.to + 1 } }).state.doc.toString()).toBe(NOTE); // a join below
    expect(s.update({ changes: { from: 0, insert: 'x' } }).state.doc.toString()).toBe('x' + NOTE);
  });
  it('a section that opens the note: no insert at 0, :%s/^/x/ leaves it whole', () => {
    const doc = '## Comentários\n> [!comment] @ana · 2026-12-10 10:00 ^c1\n> oi\n# Fim\nx';
    const s = state(doc);
    expect(s.update({ changes: { from: 0, insert: '> ' } }).state.doc.toString()).toBe(doc);
    const all = Array.from({ length: s.doc.lines }, (_, i) => ({ from: s.doc.line(i + 1).from, insert: 'x' }));
    const t = s.update({ changes: all }).state;
    expect(t.doc.toString()).toBe('## Comentários\n> [!comment] @ana · 2026-12-10 10:00 ^c1\n> oi\nx# Fim\nxx');
    expect(hiddenCommentRange(t)!.from).toBe(0);
  });
  it('a remote edit passes and is followed: a rename, a join below, a new comment', () => {
    const remote = ySyncAnnotation.of();
    let s = state();
    const head = s.doc.line(5);
    s = s.update({ changes: { from: head.from + 3, to: head.to, insert: 'Comments' }, annotations: remote }).state;
    expect(s.sliceDoc(hiddenCommentRange(s)!.from).startsWith('## Comments')).toBe(true);
    const after = s.doc.line(10);
    s = s.update({ changes: { from: after.from - 1, to: after.from + 3 }, annotations: remote }).state; // "## Depois" joins the line above
    expect(hiddenCommentRange(s)!.to).toBe(s.doc.length); // no next heading: the section runs to the end
    const before = hiddenCommentRange(s)!.to;
    s = s.update({ changes: { from: before, insert: '\n> [!comment] @bia · 2026-12-10 11:00 ^c2\n> oi' }, annotations: remote }).state;
    expect(hiddenCommentRange(s)!.to).toBeGreaterThan(before);
  });
});
