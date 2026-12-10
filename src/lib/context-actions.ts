// Context-menu actions for the explorer and reader. Each item mirrors
// a shell key (lib/shell-keymap.ts): the menu shows that key and runs
// the very same action, so the mouse path teaches the keyboard path.
// Pure — the view decides what each action does.

import type { Entry } from './notetree.ts';
import type { ShellAction } from './shell-keymap.ts';
import tS from './i18n/catalog/shell.ts';

export type MenuActionKind = ShellAction['kind'] | 'copyLink' | 'newFolder' | 'newBoard' | 'openRight' | 'openBelow' | 'convertLink' | 'adopt';

export interface MenuItem {
  id: string;
  label: string;
  /** The key that does the same thing (shown, and a menu mnemonic). */
  keys: string;
  action: MenuActionKind;
  danger?: boolean;
  disabled?: boolean;
  /** Separator above this item. */
  sep?: boolean;
}

export interface MenuContext {
  /** Structural ops (create/rename/delete) need the server. */
  offline?: boolean;
  /** Something was yanked (paste available). */
  canPaste?: boolean;
  /** The menu is for the open note (reader). */
  reader?: boolean;
}

/** Menu for a row (note/folder), the reader's note, or empty space. */
export function menuFor(entry: Entry | null, c: MenuContext = {}): MenuItem[] {
  const off = !!c.offline;
  if (!entry) {
    return [
      { id: 'new', label: tS.menu.newNote, keys: 'a', action: 'create', disabled: off },
      { id: 'new-board', label: tS.menu.newBoard, keys: '␣nk', action: 'newBoard', disabled: off },
      { id: 'new-folder', label: tS.menu.newFolder, keys: 'a dir/', action: 'newFolder', disabled: off },
      { id: 'paste', label: tS.menu.paste, keys: 'p', action: 'paste', disabled: off || !c.canPaste },
      { id: 'filter', label: tS.menu.filter, keys: '/', action: 'filter', sep: true },
      { id: 'hidden', label: tS.menu.hidden, keys: '.', action: 'toggleHidden' },
      { id: 'refresh', label: tS.menu.refresh, keys: 'R', action: 'refresh' },
    ];
  }
  if (entry.kind === 'folder') {
    return [
      { id: 'open', label: tS.menu.openFolder, keys: '⏎', action: 'open' },
      { id: 'new', label: tS.menu.newNoteHere, keys: 'a', action: 'create', disabled: off, sep: true },
      { id: 'rename', label: tS.menu.renameMove, keys: 'r', action: 'rename', disabled: off && !entry.virtual },
      // SPEC-CORES-TIPOS §7.5: right-click a folder → "Estilo…".
      { id: 'style', label: tS.menu.folderStyle, keys: 's', action: 'folderStyle' },
      { id: 'paste', label: tS.menu.paste, keys: 'p', action: 'paste', disabled: off || !c.canPaste },
      { id: 'delete', label: entry.virtual ? tS.menu.removeEmptyFolder : tS.menu.delete, keys: 'd', action: 'delete', danger: true, sep: true, disabled: !entry.virtual },
    ];
  }
  const items: MenuItem[] = [];
  if (!c.reader) {
    items.push(
      { id: 'open', label: tS.menu.open, keys: '⏎', action: 'open' },
      // The same three as the row's inline actions (SPEC-PARTE2 §3).
      { id: 'open-right', label: tS.menu.openRight, keys: '⌃v', action: 'openRight' },
      { id: 'open-below', label: tS.menu.openBelow, keys: '⌃s', action: 'openBelow' },
    );
  }
  items.push(
    { id: 'edit', label: tS.menu.edit, keys: 'e', action: 'edit' },
    { id: 'rename', label: tS.menu.renameMove, keys: 'r', action: 'rename', disabled: off, sep: true },
    { id: 'yank', label: c.reader ? tS.menu.copyText : tS.menu.yank, keys: 'y', action: 'yank' },
  );
  if (!c.reader) items.push({ id: 'paste', label: tS.menu.paste, keys: 'p', action: 'paste', disabled: off || !c.canPaste });
  items.push(
    { id: 'link', label: tS.menu.copyLink, keys: '', action: 'copyLink' },
    // Projects v2 (SPEC-PROJECTS-V2 §7.1): any markdown note can become an issue.
    { id: 'adopt', label: tS.menu.adopt, keys: '', action: 'adopt', disabled: off || (entry.kind === 'note' && entry.note.kind === 'canvas') },
    // In the reader `d` scrolls half a page: no direct key there.
    { id: 'delete', label: tS.menu.delete, keys: c.reader ? '' : 'd', action: 'delete', danger: true, disabled: off, sep: true },
  );
  return items;
}

/** Key → item for menu mnemonics (first char of `keys`; ⏎ = Enter). */
export function mnemonic(items: readonly MenuItem[], key: string): MenuItem | null {
  for (const it of items) {
    if (it.disabled || !it.keys) continue;
    const k = it.keys === '⏎' ? 'Enter' : it.keys.split(' ')[0];
    if (k === key) return it;
  }
  return null;
}
