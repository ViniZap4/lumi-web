// The dates line-icon set (SPEC-DATES chips, DESIGN-LANGUAGE §5): one
// small family for every surface that shows a date, a time, a
// recurrence or a reminder — Kanban card chips, the agenda, the
// calendar, canvas node chips, the card detail and Início's Hoje — plus
// the globe that stands in for a site icon before external links.
// 16-unit grid, drawn for 12–14 px, stroked in currentColor with a
// non-scaling 1.25 px stroke and round caps, so they sit at the same
// weight as the text they label at any size. Presentation only: the
// note text keeps its tokens (📅 🔁 🔔 …). Mac maps the same names to
// SF Symbols (DATE_ICON_SF).

export type DateIconKind =
  | 'calendar'
  | 'overdue'
  | 'clock'
  | 'repeat'
  | 'bell'
  | 'scheduled'
  | 'start'
  | 'done'
  | 'created'
  | 'cancelled'
  | 'globe';

const RING = 'M13.25 8A5.25 5.25 0 1 1 2.75 8a5.25 5.25 0 0 1 10.5 0z';
const PAGE = 'M2.75 4.75a1.5 1.5 0 0 1 1.5-1.5h7.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7.5a1.5 1.5 0 0 1-1.5-1.5z M5.5 1.75v2.5 M10.5 1.75v2.5';

/** Stroke paths on the 16-unit grid (fill none, round caps/joins). */
export const DATE_ICON_PATH: Record<DateIconKind, string> = {
  // A calendar page: two rings and the header rule.
  calendar: `${PAGE} M2.75 6.5h10.5`,
  // The page with an exclamation instead of the rule (past due).
  overdue: `${PAGE} M8 6.25v3.25 M8 11.4v.1`,
  clock: `${RING} M8 5v3.25l2.1 1.3`,
  // Two arrows chasing each other round a rounded loop.
  repeat: 'M2.75 7.5v-.75a2 2 0 0 1 2-2h8 M10.75 2.75l2 2-2 2 M13.25 8.5v.75a2 2 0 0 1-2 2h-8 M5.25 13.25l-2-2 2-2',
  bell: 'M4.25 10.75V7.25a3.75 3.75 0 0 1 7.5 0v3.5l1 1.5h-9.5z M6.6 13.75a1.5 1.5 0 0 0 2.8 0',
  // Hourglass (⏳ scheduled).
  scheduled: 'M4.25 2.25h7.5 M4.25 13.75h7.5 M5.25 2.25v1.5c0 1.5 2.75 2.75 2.75 4.25S5.25 10.75 5.25 12.25v1.5 M10.75 2.25v1.5c0 1.5-2.75 2.75-2.75 4.25s2.75 2.75 2.75 4.25v1.5',
  // A pennant on a pole (🛫 start).
  start: 'M4 14V2.5 M4 3h8l-1.75 2.75L12 8.5H4',
  done: `${RING} M5.5 8.2l1.75 1.8 3.25-3.75`,
  created: `${RING} M8 5.4v5.2 M5.4 8h5.2`,
  cancelled: `${RING} M6.1 6.1l3.8 3.8 M9.9 6.1l-3.8 3.8`,
  globe: `${RING} M2.75 8h10.5 M8 2.75c-1.5 1.45-2.3 3.2-2.3 5.25s.8 3.8 2.3 5.25 M8 2.75c1.5 1.45 2.3 3.2 2.3 5.25s-.8 3.8-2.3 5.25`,
};

/** The same names as SF Symbols (Apple client, DESIGN-LANGUAGE §5). */
export const DATE_ICON_SF: Record<DateIconKind, string> = {
  calendar: 'calendar',
  overdue: 'calendar.badge.exclamationmark',
  clock: 'clock',
  repeat: 'arrow.triangle.2.circlepath',
  bell: 'bell',
  scheduled: 'hourglass',
  start: 'flag',
  done: 'checkmark.circle',
  created: 'plus.circle',
  cancelled: 'xmark.circle',
  globe: 'globe',
};

/** The icon as markup, for strings that end up in {@html} or the DOM. */
export function dateIconSVG(kind: DateIconKind, size = 12, cls = 'd-ic'): string {
  return `<svg class="${cls}" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" focusable="false"><path d="${DATE_ICON_PATH[kind]}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
