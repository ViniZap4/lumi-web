// The calendar's and the agenda's keys (legend line, `?` card) and the
// calendar filter (tipo, tag, pessoa). Pure.

import type { LegendItem } from '../legend.ts';
import type { AgendaItem } from '../ops/dates-ops.ts';
import t from '../i18n/catalog/dates.ts';

/** The calendar's keys, labelled in the active locale. */
export function calKeys(): LegendItem[] {
  const k = t.calKeys;
  return [
    { keys: 'h l', label: k.day },
    { keys: 'j k', label: k.weekHour },
    { keys: 'H L', label: k.monthWeek },
    { keys: 't', label: k.today },
    { keys: 'm w d', label: k.modes },
    { keys: 'Tab', label: k.item },
    { keys: '⏎', label: k.open },
    { keys: 'o', label: k.beside },
    { keys: 'a', label: k.newTask },
    { keys: 'x', label: k.complete },
    { keys: '> <', label: k.day1 },
    { keys: '+ -', label: k.min15 },
    { keys: 'u .', label: k.undoRepeat },
    { keys: '/', label: k.filters },
    { keys: 'b', label: k.allBooks },
    { keys: 'z', label: k.fullDay },
    { keys: 'q', label: k.close },
    { keys: '?', label: k.keys },
  ];
}

/** The agenda's keys, labelled in the active locale. */
export function agendaKeys(): LegendItem[] {
  const k = t.agendaKeys;
  return [
    { keys: 'j k', label: k.items },
    { keys: 'x', label: k.complete },
    { keys: 'r', label: k.reschedule },
    { keys: 'u .', label: k.undoRepeat },
    { keys: '⏎', label: k.open },
    { keys: 'v', label: k.beside },
    { keys: 'm', label: k.menu },
    { keys: 'z', label: k.fold },
    { keys: 'q', label: k.close },
    { keys: '?', label: k.keys },
  ];
}

export interface CalFilter {
  kinds: Set<string>;
  tag: string;
  person: string;
  /** A book's vault ('' = every book shown). */
  book?: string;
}

/** Items the calendar shows under a filter (daily notes always pass: they draw the dots). */
export function calendarFilter<T extends AgendaItem & { vault?: string }>(items: readonly T[], f: CalFilter): T[] {
  return items.filter(
    (i) =>
      (!f.book || i.vault === f.book) &&
      (i.kind === 'daily' || (f.kinds.has(i.kind) && (!f.tag || !!i.tags?.includes(f.tag)) && (!f.person || !!i.assignees?.includes(f.person)))),
  );
}
