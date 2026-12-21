// Keys of the `picker` context (SPEC-NAVEGACAO-PROJETOS §6.4), shared by
// the view, cycle and grouping pickers: letters move while the query is
// empty and are text once it has some; Ctrl-n/p, Ctrl-j/k and the arrows
// always move; Esc clears the query, then closes. Pure; held to the
// `picker` keymap cases by projnav.vectors.test.ts.

import type { KeyLike } from '../../shell-keymap.ts';

export interface PickerState {
  query?: boolean;
  /** The cursor is on a group header (a quarter), or on an account of the
   *  account switcher (never on "Adicionar conta"). */
  row?: 'group' | 'account';
}

export type PickerCommand = { command: string; args?: Record<string, unknown> } | null;

export function pickerKey(e: KeyLike, st: PickerState = {}): PickerCommand {
  const k = e.key;
  if (e.metaKey || e.altKey) return null;
  if (e.ctrlKey) return k === 'n' || k === 'j' ? { command: 'palette.next' } : k === 'p' || k === 'k' ? { command: 'palette.prev' } : null;
  if (k === 'ArrowDown') return { command: 'palette.next' };
  if (k === 'ArrowUp') return { command: 'palette.prev' };
  if (k === 'Enter') return st.row === 'group' ? { command: 'project.fold', args: { op: 'toggle' } } : { command: 'palette.run' };
  if (k === 'Escape') return { command: st.query ? 'picker.clear' : 'palette.close' };
  if (st.query) return null;
  if (k === 'x' && st.row === 'account') return { command: 'accounts.signout' };
  switch (k) {
    case 'j': return { command: 'palette.next' };
    case 'k': return { command: 'palette.prev' };
    case 'G': return { command: 'cursor.bottom' };
    case 'q': return { command: 'palette.close' };
    case 'h': return { command: 'project.fold', args: { op: 'close' } };
    case 'l': return { command: 'project.fold', args: { op: 'open' } };
  }
  return null;
}
