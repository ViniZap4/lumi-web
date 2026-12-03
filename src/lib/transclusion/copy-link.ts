// `Space y h` / `Space y b` and the palette's "Copiar link para este
// título / bloco" in the editor (SPEC-PARTE2 §14). A missing block id
// is written as ONE ranged change in its own undo unit.

import type { EditorView } from '@codemirror/view';
import { undoUnit } from '../undo-unit.ts';
import { toasts } from '../toasts.svelte.ts';
import { headingForLink, linkHeadingText, planBlockLink } from './block-link.ts';
import { copyLinkText, type CopyTarget, type LinkFormat } from '../link-format.ts';

export { copyLinkText };

export type CopyKind = 'heading' | 'block';

/** Who a copied link names and how (NoteEditor / MarkdownView). */
export interface CopyCtx {
  format: LinkFormat;
  notes: readonly { path: string }[];
  note: CopyTarget | null;
}

function copy(link: string): void {
  const done = () => toasts.push('Link copiado', 'info');
  const fail = () => toasts.push('Área de transferência indisponível', 'warn');
  try {
    if (navigator.clipboard) void navigator.clipboard.writeText(link).then(done, fail);
    else fail();
  } catch {
    fail();
  }
}

/** Copy the link to a heading (or `![[…]]`) (Live's / the reader's `#`). */
export function copyHeadingLink(c: CopyCtx, title: string, embed: boolean): void {
  if (!c.note?.path) {
    toasts.push('Esta nota ainda não tem nome para o link', 'warn');
    return;
  }
  const t = linkHeadingText(title);
  if (t) copy(copyLinkText(c.format, c.notes, c.note, t, embed));
}

/** Copy the link to the caret's heading or block of the note `c.note`. */
export function copyLinkFromView(view: EditorView, kind: CopyKind, c: CopyCtx, readOnly: boolean): void {
  const note = c.note?.path ? c.note : null;
  if (!note) {
    toasts.push('Esta nota ainda não tem nome para o link', 'warn');
    return;
  }
  const text = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  if (kind === 'heading') {
    const h = headingForLink(text, pos);
    if (!h) return void toasts.push('Nenhum título no cursor nem acima dele', 'warn');
    copy(copyLinkText(c.format, c.notes, note, h));
    return;
  }
  const plan = planBlockLink(text, pos);
  if (!plan) return void toasts.push('Nenhum bloco no cursor', 'warn');
  if (plan.change) {
    if (readOnly || view.state.readOnly) {
      toasts.push('Este livro é somente leitura: não dá para criar o ^id do bloco.', 'warn');
      return;
    }
    view.dispatch({ changes: plan.change, annotations: undoUnit.of({}), userEvent: 'input.blockid' });
  }
  copy(copyLinkText(c.format, c.notes, note, '^' + plan.id));
}
