// `Space v c` and `C` from the shell (SPEC-KEYMAP §4.12): the conversation
// line of the pane that has the keyboard (else the active pane, else the
// only one) opens or toggles its sheet (components/note/ConversationLine).

export interface ConvDetail {
  compose?: boolean;
  toggle?: boolean;
}

/** False when no conversation line is on screen. */
export function convCommand(detail: ConvDetail, from: Element | null = document.activeElement): boolean {
  const scope = from?.closest('[data-leaf]') ?? document.querySelector('[data-leaf].active') ?? document;
  const el = scope.querySelector('[data-conv]') ?? document.querySelector('[data-conv]');
  if (!el) return false;
  el.dispatchEvent(new CustomEvent<ConvDetail>('lumi:conv', { detail }));
  return true;
}

/** `Space v p` on a plain note (SPEC-KEYMAP §4.12, `issue.props.toggle`):
 *  the properties grid of the note on screen (components/note/NoteMetaProps).
 *  False when no properties line is on screen. */
export function propsCommand(from: Element | null = document.activeElement): boolean {
  // Only the pane with the keyboard: an issue pane has its own grid.
  const scope = from?.closest('[data-leaf]') ?? document.querySelector('[data-leaf].active') ?? document;
  const el = scope.querySelector('[data-noteprops]');
  if (!el) return false;
  el.dispatchEvent(new CustomEvent('lumi:props'));
  return true;
}
