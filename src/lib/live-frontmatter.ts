// The panel's editor shows only the note's editable window
// (docs/SPEC-QUADRO-VIVO.md §11): the frontmatter is the panel's header and
// properties, so here it is one hidden, atomic, read-only block
// (live-hidden.ts). A cursor that lands in it goes to the line after it.
// The panel adds it; a pane's editor does not. `frontmatterRange` (from
// frontmatter-range.ts) is the one frontmatter rule the panel body uses.

import { StateField, type Extension } from '@codemirror/state';
import { frontmatterRange, bodyStart } from './frontmatter-range.ts';
import { guardHidden, provideHidden, type Hidden } from './live-hidden.ts';

export { frontmatterRange, bodyStart };

const hidden = StateField.define<Hidden | null>({
  create: (s) => frontmatterRange(s.doc),
  update: (v, tr) => (tr.docChanged ? frontmatterRange(tr.state.doc) : v),
  provide: (f) => provideHidden(f),
});

export function liveFrontmatter(): Extension {
  return [hidden, guardHidden(hidden, (h, len) => Math.min(len, h.to + 1))];
}
