// One hidden, atomic, read-only block in Live (the frontmatter in the
// panel's editor, live-frontmatter.ts; the comments section, live-
// comments.ts). The block is replaced by nothing, the cursor never rests
// in it, and a LOCAL change that touches it is dropped: any change with
// fromA <= to and toA >= from, zero-length inserts at its edges included
// (CodeMirror's changeFilter lets those through, so `:%s/^/> /` could
// unhide a block that opens the note). The break after it is part of the
// guard (a join below is a change starting at `to`). Remote writes (other
// clients, the executor's ops, the session's undo: everything
// y-codemirror applies from the Y.Text) pass.

import { ChangeSet, EditorState, Transaction, type ChangeSpec, type Extension, type StateField } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { ySyncFacet } from 'y-codemirror.next';

export interface Hidden {
  from: number;
  to: number;
}

/** A change y-codemirror applied from the Y.Text: its sync annotation
 *  carries the binding's config, the ySyncFacet value (the annotation
 *  type itself is not exported). */
export function isRemote(tr: Transaction): boolean {
  const conf = tr.startState.facet(ySyncFacet) as unknown;
  if (!conf) return false;
  return ((tr as unknown as { annotations: readonly { value: unknown }[] }).annotations ?? []).some((a) => a.value === conf);
}

/** The block's decorations and atomic range (a StateField's `provide`). */
export function provideHidden(f: StateField<Hidden | null>): Extension {
  const decos = (s: EditorState): DecorationSet => {
    const h = s.field(f);
    return h && h.to > h.from ? Decoration.set(Decoration.replace({ block: true }).range(h.from, h.to)) : Decoration.none;
  };
  return [EditorView.decorations.compute([f], decos), EditorView.atomicRanges.of((view) => decos(view.state))];
}

/** Keeps the cursor out (`outside` says where it goes) and drops local
 *  changes that touch the block, keeping the rest of the transaction. */
export function guardHidden(field: StateField<Hidden | null>, outside: (h: Hidden, len: number) => number): Extension {
  const keepOut = EditorState.transactionFilter.of((tr) => {
    if (!tr.selection) return tr;
    const h = tr.state.field(field, false);
    if (!h || !tr.selection.ranges.some((r) => r.head >= h.from && r.head <= h.to)) return tr;
    return [tr, { selection: { anchor: outside(h, tr.state.doc.length) }, sequential: true }];
  });
  const readOnly = EditorState.transactionFilter.of((tr) => {
    if (!tr.docChanged || isRemote(tr)) return tr;
    const h = tr.startState.field(field, false);
    if (!h) return tr;
    const kept: ChangeSpec[] = [];
    let dropped = false;
    tr.changes.iterChanges((fa, ta, _fb, _tb, ins) => {
      if (fa <= h.to && ta >= h.from) dropped = true;
      else kept.push({ from: fa, to: ta, insert: ins });
    });
    if (!dropped) return tr;
    if (!kept.length) return [];
    const userEvent = tr.annotation(Transaction.userEvent);
    return { changes: ChangeSet.of(kept, tr.startState.doc.length), effects: tr.effects, ...(userEvent ? { userEvent } : {}) };
  });
  return [keepOut, readOnly];
}
