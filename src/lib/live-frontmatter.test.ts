// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Annotation, EditorState } from '@codemirror/state';
import { ySyncFacet } from 'y-codemirror.next';
import { liveFrontmatter, frontmatterRange, bodyStart } from './live-frontmatter.ts';

const DOC = '---\ntitle: X\n---\n# X\n\ntexto';
const conf = {} as never;
const sync = Annotation.define<unknown>();
const mk = () => EditorState.create({ doc: DOC, extensions: [ySyncFacet.of(conf), liveFrontmatter()] });
const bodyAt = DOC.indexOf('# X');
/** Every line start, as vim's `:%s/^/x/` does in one transaction. */
const everyLine = (s: EditorState, ins: string) => Array.from({ length: s.doc.lines }, (_, i) => ({ from: s.doc.line(i + 1).from, insert: ins }));

describe('liveFrontmatter (the panel editor window, SPEC-QUADRO-VIVO §11)', () => {
  it('finds the block and the body start', () => {
    expect(frontmatterRange(DOC)).toEqual({ from: 0, to: bodyAt - 1 });
    expect(frontmatterRange('# X\n---\n')).toBeNull();
    expect(bodyStart(DOC)).toBe(bodyAt);
    expect(bodyStart('---\r\na: 1\r\n---\r\nx')).toBe('---\r\na: 1\r\n---\r\n'.length);
    expect(bodyStart('# X')).toBe(0);
  });
  it('drops local edits inside it, at its start and the join, keeps edits at the body start', () => {
    let s = mk();
    s = s.update({ changes: { from: 5, insert: 'zz' } }).state;
    expect(s.doc.toString()).toBe(DOC);
    s = s.update({ changes: { from: 0, insert: '> ' } }).state;
    expect(s.doc.toString()).toBe(DOC);
    s = s.update({ changes: { from: bodyAt - 1, to: bodyAt } }).state;
    expect(s.doc.toString()).toBe(DOC);
    s = s.update({ changes: { from: bodyAt, insert: 'a' } }).state;
    expect(s.doc.toString()).toBe(DOC.slice(0, bodyAt) + 'a' + DOC.slice(bodyAt));
  });
  it(':%s/^/x/ changes the body lines only', () => {
    const s0 = mk();
    const s = s0.update({ changes: everyLine(s0, 'x') }).state;
    expect(s.doc.toString()).toBe('---\ntitle: X\n---\nx# X\nx\nxtexto');
    expect(frontmatterRange(s.doc)).not.toBeNull();
  });
  it('remote writes pass (ops, other clients, undo)', () => {
    const s = mk().update({ changes: { from: 4, insert: 'status: a\n' }, annotations: sync.of(conf) }).state;
    expect(s.doc.toString()).toBe('---\nstatus: a\ntitle: X\n---\n# X\n\ntexto');
  });
  it('keeps the cursor out of it', () => {
    const s = mk().update({ selection: { anchor: 2 } }).state;
    expect(s.selection.main.head).toBe(bodyAt);
  });
});
