// Live hides the comments section (docs/SPEC-QUADRO-VIVO.md §10.5): one
// atomic, read-only block. The cursor never rests in it or on its edges (a
// selection that lands there goes to the line before it, or after it when
// the section opens the note), and local edits that touch it are dropped:
// it is written only through `comment.*` (the conversation sheet). Remote
// edits (new comments, renames) flow through untouched. The section is
// found again when an edit could move it: a heading or fence character
// typed or deleted, or any change on its heading line or the line after
// it (joins); other edits map it. Part of livePreview().

import { EditorState, Facet, StateField, type Extension, type Transaction } from '@codemirror/state';
import { commentSectionLines } from './comment-section.ts';
import { guardHidden, provideHidden, type Hidden } from './live-hidden.ts';

/** The book's `comments.heading` ('' = the default). */
const headingFacet = Facet.define<string, string>({ combine: (v) => v[0] ?? '' });

function find(state: EditorState): Hidden | null {
  const doc = state.doc;
  const s = commentSectionLines(doc.toString(), state.facet(headingFacet));
  return s ? { from: doc.line(s.start + 1).from, to: doc.line(Math.max(s.start + 1, s.end)).to } : null;
}

const MOVES = /[#`~]/;
function mayMove(tr: Transaction, v: Hidden | null): boolean {
  const d = tr.startState.doc;
  const head = v ? d.lineAt(v.from) : null;
  const after = v && v.to < d.length ? d.lineAt(v.to + 1) : null;
  let hit = false;
  tr.changes.iterChanges((fa, ta, _fb, _tb, ins) => {
    if (hit) return;
    const out = tr.startState.sliceDoc(fa, ta);
    const text = ins.toString() + out;
    hit = MOVES.test(text) || (!v && text.includes('\n')) || (!!head && fa <= head.to && ta >= head.from) || (!!after && fa <= after.to && ta >= after.from - 1);
  });
  return hit;
}

const hidden = StateField.define<Hidden | null>({
  create: find,
  update(v, tr) {
    if (!tr.docChanged) return v;
    if (mayMove(tr, v)) return find(tr.state);
    if (!v) return null;
    const from = tr.changes.mapPos(v.from, -1);
    const to = tr.changes.mapPos(v.to, 1);
    return from < to ? { from, to } : find(tr.state);
  },
  provide: (f) => provideHidden(f),
});

/** Where a cursor goes when it lands in or on the block. */
function outside(h: Hidden, len: number): number {
  return h.from > 0 ? h.from - 1 : Math.min(len, h.to + 1);
}

export function liveComments(heading = ''): Extension {
  return [headingFacet.of(heading), hidden, guardHidden(hidden, outside)];
}

/** The hidden range (tests). */
export const hiddenCommentRange = (s: EditorState): Hidden | null => s.field(hidden, false) ?? null;
