// The calendar's and the agenda's keys (legend line, `?` card) and the
// calendar filter (tipo, tag, pessoa). Pure.

import type { LegendItem } from '../legend.ts';
import type { AgendaItem } from '../ops/dates-ops.ts';

export const CAL_KEYS: LegendItem[] = [
  { keys: 'h l', label: 'dia' },
  { keys: 'j k', label: 'semana / hora' },
  { keys: 'H L', label: 'mês / semana' },
  { keys: 't', label: 'hoje' },
  { keys: 'm w d', label: 'mês · semana · dia' },
  { keys: 'Tab', label: 'item' },
  { keys: '⏎', label: 'abrir' },
  { keys: 'o', label: 'ao lado' },
  { keys: 'a', label: 'nova tarefa' },
  { keys: 'x', label: 'concluir' },
  { keys: '> <', label: '±1 dia' },
  { keys: '+ -', label: '±15 min' },
  { keys: 'u .', label: 'desfazer · repetir' },
  { keys: '/', label: 'filtros (tipo, tag, pessoa, livro)' },
  { keys: 'b', label: 'todos os livros' },
  { keys: 'z', label: '24 h' },
  { keys: 'q', label: 'fechar' },
  { keys: '?', label: 'teclas' },
];

export const AGENDA_KEYS: LegendItem[] = [
  { keys: 'j k', label: 'itens' },
  { keys: 'x', label: 'concluir' },
  { keys: 'r', label: 'reagendar' },
  { keys: 'u .', label: 'desfazer · repetir' },
  { keys: '⏎', label: 'abrir' },
  { keys: 'v', label: 'ao lado' },
  { keys: 'm', label: 'menu' },
  { keys: 'z', label: 'dobrar' },
  { keys: 'q', label: 'fechar' },
  { keys: '?', label: 'teclas' },
];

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
