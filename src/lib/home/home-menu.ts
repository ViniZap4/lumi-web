// The item menu of Início's cursor row (`m`, the menu key, ⇧F10, right
// click): what each section offers, with a one-letter accelerator per
// action (typed while the menu is open). Same list on the Apple client
// (LumiKit InicioMenu). Pure: HomeView binds each id to its action.

import type { HomeSection } from './home-cursor.ts';
import t from '../i18n/catalog/home.ts';

export type HomeMenuID = 'open' | 'split';

export interface HomeMenuEntry {
  id: HomeMenuID;
  label: string;
  /** The accelerator (and the hint shown on the row). */
  keys: string;
}

/** The menu of a row in `sec`: a book opens; a recent note also opens beside. */
export function homeMenu(sec: HomeSection): HomeMenuEntry[] {
  if (sec === 'recentes') {
    return [
      { id: 'open', label: t.menu.open, keys: '⏎' },
      { id: 'split', label: t.menu.split, keys: 'o' },
    ];
  }
  return [{ id: 'open', label: t.menu.openBook, keys: '⏎' }];
}
