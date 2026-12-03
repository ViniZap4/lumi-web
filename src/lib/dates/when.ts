// Pure date helpers of the agenda, calendar and reminders (SPEC-DATES §0:
// times are floating, read in the device's zone). Dates are YYYY-MM-DD
// strings; arithmetic goes through UTC epoch days so DST never shifts a day.

export const DAY_MS = 86_400_000;

const p2 = (n: number) => String(n).padStart(2, '0');

/** Today in the device's zone. */
export function todayLocal(now: Date = new Date()): string {
  return `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}`;
}

export function dayNum(d: string): number {
  return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
}

export function fromDayNum(t: number): string {
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

export function addDays(d: string, n: number): string {
  return fromDayNum(dayNum(d) + n * DAY_MS);
}

export function diffDays(from: string, to: string): number {
  return Math.round((dayNum(to) - dayNum(from)) / DAY_MS);
}

/** 0 = Sunday. */
export function weekday(d: string): number {
  return new Date(dayNum(d)).getUTCDay();
}

/** Monday of d's week (pt-BR weeks start on Monday in the calendar). */
export function weekStart(d: string): string {
  return addDays(d, -((weekday(d) + 6) % 7));
}

export function monthStart(d: string): string {
  return d.slice(0, 8) + '01';
}

export function addMonths(d: string, n: number): string {
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7) - 1 + n;
  const t = new Date(Date.UTC(y, m, 1));
  return fromDayNum(t.getTime());
}

/** The 6×7 (or 5×7) grid of a month view, Monday first. */
export function monthGrid(d: string): string[] {
  const first = weekStart(monthStart(d));
  const next = addMonths(monthStart(d), 1);
  const out: string[] = [];
  for (let i = 0; i < 42; i++) {
    const day = addDays(first, i);
    if (i % 7 === 0 && i >= 35 && day >= next) break;
    out.push(day);
  }
  return out;
}

export const MONTHS_PT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const WEEKDAYS_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
/** Monday-first header of the calendar. */
export const WEEK_HEADER = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];

/** "hoje", "amanhã", "ontem", "qua, 9 dez" or "9 dez 2027". */
export function dayLabel(today: string, d: string): string {
  const n = diffDays(today, d);
  if (n === 0) return 'hoje';
  if (n === 1) return 'amanhã';
  if (n === -1) return 'ontem';
  const base = `${+d.slice(8, 10)} ${MONTHS_SHORT[+d.slice(5, 7) - 1]}`;
  if (d.slice(0, 4) !== today.slice(0, 4)) return `${base} ${d.slice(0, 4)}`;
  if (n > 0 && n < 7) return `${WEEKDAYS_SHORT[weekday(d)]}, ${base}`;
  return base;
}

export function monthTitle(d: string): string {
  return `${MONTHS_PT[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
}

// ---- agenda sections -------------------------------------------------------------

export type SectionId = 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | 'undated';

export const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'overdue', label: 'Atrasadas' },
  { id: 'today', label: 'Hoje' },
  { id: 'tomorrow', label: 'Amanhã' },
  { id: 'week', label: 'Próximos 7 dias' },
  { id: 'later', label: 'Mais tarde' },
  { id: 'undated', label: 'Sem data' },
];

/** The section an item files under (SPEC-DATES / CONTRACT §3). */
export function sectionOf(it: { date?: string; overdue?: boolean; done?: boolean }, today: string): SectionId {
  if (!it.date) return 'undated';
  if (it.overdue || (it.date < today && !it.done)) return 'overdue';
  const n = diffDays(today, it.date);
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n <= 7) return 'week';
  return 'later';
}

/** The date a drop onto a section means (null: no date / not a target). */
export function sectionDate(id: SectionId, today: string): string | null {
  switch (id) {
    case 'today':
      return today;
    case 'tomorrow':
      return addDays(today, 1);
    case 'week':
      return addDays(today, 2);
    case 'later':
      return addDays(today, 8);
    default:
      return null;
  }
}

/** Quick reschedule targets (hoje / amanhã / próxima semana). */
export function quickDates(today: string): { label: string; date: string }[] {
  return [
    { label: 'Hoje', date: today },
    { label: 'Amanhã', date: addDays(today, 1) },
    { label: 'Próxima semana', date: addDays(weekStart(today), 7) },
  ];
}

// ---- reminders --------------------------------------------------------------------------

/** Reminders without a time fire at 09:00 local (SPEC-DATES §2). */
export const DEFAULT_REMIND_TIME = '09:00';

/** The epoch ms of a floating `YYYY-MM-DD[ HH:MM]` in the device's zone. */
export function remindAt(remind: string): number {
  const d = remind.slice(0, 10);
  const t = remind.length >= 16 ? remind.slice(11, 16) : DEFAULT_REMIND_TIME;
  return new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10), +t.slice(0, 2), +t.slice(3, 5)).getTime();
}

/** `YYYY-MM-DD HH:MM` (local) of an epoch ms. */
export function localStamp(ms: number): string {
  const d = new Date(ms);
  return `${todayLocal(d)} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

/** ISO 8601 week number of a date (weeks start on Monday). */
export function isoWeek(d: string): number {
  const t = dayNum(d);
  const wd = (weekday(d) + 6) % 7; // 0 = Monday
  const thursday = t + (3 - wd) * DAY_MS;
  const y = new Date(thursday).getUTCFullYear();
  const jan1 = Date.UTC(y, 0, 1);
  return 1 + Math.floor((thursday - jan1) / DAY_MS / 7);
}
