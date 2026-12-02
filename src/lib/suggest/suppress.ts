// Esc on a soft suggestion (word, closer: SPEC-PARTE2 §13) keeps it
// closed for that word / opener until the caret leaves it. Tiny on
// purpose: it is part of the editor chunk (link-helper.ts installs the
// field); the providers chunk only reads it.

import { StateEffect, StateField, type EditorState } from '@codemirror/state';
import type { Completion } from '@codemirror/autocomplete';

export interface Suppressed {
  kind: 'word' | 'closer';
  /** Document offset where the word / opener starts. */
  anchor: number;
}

/** Soft completions → where their word / opener starts (set by the providers chunk). */
export const softAnchor = new WeakMap<Completion, Suppressed>();

export const suppressSoft = StateEffect.define<Suppressed | null>();

const WORD_RUN = /^[\p{L}\p{M}\p{N}_-]*$/u;

export const suppressField = StateField.define<Suppressed | null>({
  create: () => null,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(suppressSoft)) return e.value;
    if (!v) return v;
    const anchor = tr.changes.mapPos(v.anchor, 1);
    const st = tr.state;
    const head = st.selection.main.head;
    // The caret left the word / opener: forget.
    if (head < anchor || st.doc.lineAt(head).number !== st.doc.lineAt(anchor).number) return null;
    if (v.kind === 'word' && !WORD_RUN.test(st.sliceDoc(anchor, head))) return null;
    return anchor === v.anchor ? v : { ...v, anchor };
  },
});

/** Whether a soft result starting at `anchor` was dismissed with Esc. */
export function isSuppressed(state: EditorState, kind: Suppressed['kind'], anchor: number): boolean {
  const s = state.field(suppressField, false);
  return !!s && s.kind === kind && s.anchor === anchor;
}
