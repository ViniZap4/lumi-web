// The item menu of Início's cursor row (`m`, the menu key, ⇧F10, right
// click): what each section offers, with a one-letter accelerator per
// action (typed while the menu is open). Same list on the Apple client
// (LumiKit InicioMenu). Pure: HomeView binds each id to its action.

import type { AgendaItem } from '../dates/agenda.svelte.ts';
import type { HomeSection } from './home-cursor.ts';
import t from '../i18n/catalog/home.ts';

export type HomeMenuID =
  | 'open'
  | 'split'
  | 'linked'
  | 'toggle'
  | 'status'
  | 'today'
  | 'tomorrow'
  | 'nextWeek'
  | 'promote'
  | 'recentsBook';

export interface HomeMenuEntry {
  id: HomeMenuID;
  label: string;
  /** The accelerator (and the hint shown on the row). */
  keys: string;
  disabled?: boolean;
}

const checkable = (it: AgendaItem) => it.kind === 'task' || it.kind === 'card' || it.kind === 'note';
const hasMarker = (it: AgendaItem) => (it.kind === 'task' || it.kind === 'card') && !!it.addr;

/** The menu of a row in `sec` (`item`: the Hoje item). Ações has none. */
export function homeMenu(sec: HomeSection, opts: { item?: AgendaItem; readOnly?: boolean; today?: string } = {}): HomeMenuEntry[] {
  switch (sec) {
    case 'hoje': {
      const it = opts.item;
      if (!it) return [];
      const ro = !!opts.readOnly;
      const out: HomeMenuEntry[] = [
        { id: 'open', label: t.menu.open, keys: '⏎' },
        { id: 'split', label: t.menu.split, keys: 'o' },
      ];
      if (it.linked_note) out.push({ id: 'linked', label: t.menu.linked, keys: 'n' });
      if (checkable(it)) out.push({ id: 'toggle', label: it.done ? t.menu.reopen : t.menu.complete, keys: 'x', disabled: ro });
      if (hasMarker(it)) out.push({ id: 'status', label: t.menu.status, keys: 's', disabled: ro });
      if (it.kind !== 'daily') {
        const overdue = !!it.overdue || (!!opts.today && !!it.date && it.date < opts.today);
        if (overdue) out.push({ id: 'today', label: t.menu.today, keys: 'h', disabled: ro });
        out.push({ id: 'tomorrow', label: t.menu.tomorrow, keys: 'a', disabled: ro });
        out.push({ id: 'nextWeek', label: t.menu.nextWeek, keys: 'w', disabled: ro });
      }
      out.push({ id: 'promote', label: t.menu.promote, keys: 't', disabled: ro || !hasMarker(it) });
      return out;
    }
    case 'recentes':
      return [
        { id: 'open', label: t.menu.open, keys: '⏎' },
        { id: 'split', label: t.menu.split, keys: 'o' },
        { id: 'recentsBook', label: t.menu.recentsOnly, keys: 'b' },
      ];
    case 'books':
      return [
        { id: 'open', label: t.menu.openBook, keys: '⏎' },
        { id: 'recentsBook', label: t.menu.bookRecents, keys: 'b' },
      ];
    default:
      return [];
  }
}
