// `Space y h` / `Space y b` and the palette's "Copiar link para este
// título / bloco" in the editor (SPEC-PARTE2 §14). A missing block id
// is written as ONE ranged change in its own undo unit.

import type { EditorView } from '@codemirror/view';
import { undoUnit } from '../undo-unit.ts';
import { toasts } from '../toasts.svelte.ts';
import { headingForLink, linkHeadingText, planBlockLink } from './block-link.ts';

export type CopyKind = 'heading' | 'block';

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

/** Copy `[[name#Título]]` (or `![[…]]`) for a heading (Live's `#`). */
export function copyHeadingLink(name: string | null, title: string, embed: boolean): void {
  if (!name) {
    toasts.push('Esta nota ainda não tem nome para o link', 'warn');
    return;
  }
  const t = linkHeadingText(title);
  if (t) copy(`${embed ? '!' : ''}[[${name}#${t}]]`);
}

/** Copy the link to the caret's heading or block of the note named `name`. */
export function copyLinkFromView(view: EditorView, kind: CopyKind, name: string | null, readOnly: boolean): void {
  if (!name) {
    toasts.push('Esta nota ainda não tem nome para o link', 'warn');
    return;
  }
  const text = view.state.doc.toString();
  const pos = view.state.selection.main.head;
  if (kind === 'heading') {
    const h = headingForLink(text, pos);
    if (!h) return void toasts.push('Nenhum título no cursor nem acima dele', 'warn');
    copy(`[[${name}#${h}]]`);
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
  copy(`[[${name}#^${plan.id}]]`);
}
