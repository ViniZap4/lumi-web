// What a Kanban card SHOWS (batch 2026-12-02, DESIGN "Kanban"): the
// card's text with its metadata tokens lifted out of the first line and
// turned into chips. The tokens are parsed by the ops planners' own
// scanner (ops/tokens.ts, SPEC-OPS §5.4), so the board and card.setMeta
// never disagree on what a token is; the note text keeps the tokens.
//
// Pure and DOM-free: the view renders `title`/`rest` as markdown and
// `chips` as small elements; the detail panel edits through card ops.

import { parseTokens, metaOf, type CardMeta, type Token } from '../ops/tokens.ts';
import { datesOf, parseDateTokens, parseRecurrence } from '../ops/dates.ts';
import type { DateIconKind } from '../date-icons.ts';
import { fmt, locale } from '../i18n/core.svelte.ts';
import tk from '../i18n/catalog/kanban.ts';
import tc from '../i18n/catalog/common.ts';

export type ChipKind = 'due' | 'priority' | 'tag' | 'assignee' | 'est' | 'remind' | 'recur' | 'scheduled' | 'start';
export type ChipTone = 'overdue' | 'soon' | 'done' | null;

export interface Chip {
  kind: ChipKind;
  /** Display text (pt-BR). */
  label: string;
  /** Raw token value (date, p1, tag, user, number). */
  value: string;
  tone: ChipTone;
  /** Accessible description. */
  title: string;
}

/** The dates icon a chip leads with (lib/date-icons.ts), or null.
 *  The label never carries an emoji: the icon is presentation. */
export function chipIcon(c: Pick<Chip, 'kind' | 'tone'>): DateIconKind | null {
  switch (c.kind) {
    case 'due': return c.tone === 'overdue' ? 'overdue' : 'calendar';
    case 'scheduled': return 'scheduled';
    case 'start': return 'start';
    case 'remind': return 'bell';
    case 'recur': return 'repeat';
    default: return null;
  }
}

/** card.setMeta args from the detail panel (null unsets). */
export interface MetaArgs {
  set?: Partial<Record<'due' | 'time' | 'priority' | 'est', string | number | null>>;
  /** `date.set` fields (SPEC-DATES): reminder and recurrence. */
  dates?: Partial<Record<'remind' | 'recurrence' | 'scheduled' | 'start', string | null>>;
  tags?: { add?: string[]; remove?: string[] };
  assignees?: { add?: string[]; remove?: string[] };
}

export interface CardView {
  /** First line without its tokens (markdown). */
  title: string;
  /** Continuation lines (markdown), '' when none. */
  rest: string;
  chips: Chip[];
  meta: CardMeta;
  /** SPEC-DATES fields of the first line (reminder, recurrence, …). */
  dates: { remind?: string; recurrence?: string; scheduled?: string; start?: string };
  /** The first line's token substrings in order (title edits keep them). */
  tokens: string[];
}

/** Fields shown as chips or kept out of the title. */
const HIDDEN = new Set(['due', 'time', 'priority', 'tag', 'assignee', 'est', 'created', 'done', 'id']);

/** Days from `today` to `date` (both YYYY-MM-DD, calendar days). */
export function dayDiff(today: string, date: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** "hoje", "amanhã", "ontem" or "12 dez" (with the year when it differs); English: "today", …, "Dec 12". */
export function dueLabel(today: string, date: string): string {
  const d = dayDiff(today, date);
  if (d === 0) return tk.chip.today;
  if (d === 1) return tk.chip.tomorrow;
  if (d === -1) return tk.chip.yesterday;
  const month = tc.date.monthsShort[+date.slice(5, 7) - 1] ?? date.slice(5, 7);
  const day = String(+date.slice(8, 10));
  return date.slice(0, 4) === today.slice(0, 4) ? fmt(tc.date.dayMonth, { d: day, month }) : fmt(tc.date.dayMonthYear, { d: day, month, y: date.slice(0, 4) });
}

/** Overdue (red) when past and not done; soon (amber) within 2 days. */
export function dueTone(today: string, date: string, checked: boolean): ChipTone {
  if (checked) return 'done';
  const d = dayDiff(today, date);
  if (d < 0) return 'overdue';
  if (d <= 2) return 'soon';
  return null;
}

/** Up to two initials of a user name (`vinizap` → "VI", `ana.souza` → "AS"). */
export function initials(user: string): string {
  const parts = user.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return user.slice(0, 2).toUpperCase();
}

function pts(n: number): string {
  const s = Number.isInteger(n) ? String(n) : String(n).replace('.', locale() === 'pt-BR' ? ',' : '.');
  return fmt(n === 1 ? tk.chip.points.one : tk.chip.points.other, { n: s });
}

/** A recurrence rule in the active language ("toda semana", "a cada 2 dias", "seg, sex"; "every week", …). */
export function recurLabel(rule: string): string {
  const r = parseRecurrence(rule);
  if (!r) return rule;
  const WD = tc.date.weekdaysShort;
  let s: string;
  if (r.weekdays.length) s = r.weekdays.length === 5 && !r.weekdays.includes(0) && !r.weekdays.includes(6) ? tk.recur.weekdays : r.weekdays.map((w) => WD[w]).join(', ');
  else {
    const unit = r.unit as keyof typeof tk.recur.every;
    s = (r.every === 1 ? tk.recur.every[unit] : tk.recur.everyN[unit] && fmt(tk.recur.everyN[unit], { n: r.every })) ?? rule;
  }
  return r.whenDone ? fmt(tk.recur.whenDone, { rule: s }) : s;
}

/** Removes token ranges from a line, collapsing the blanks they leave. */
function strip(line: string, toks: readonly { start: number; end: number }[]): string {
  let out = '';
  let i = 0;
  for (const t of toks) {
    if (t.end <= i) continue;
    out += line.slice(i, Math.max(i, t.start));
    i = t.end;
  }
  out += line.slice(i);
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

/** Today's date (local) as YYYY-MM-DD. */
export function todayISO(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** The card's display model. `text` is KanbanCard.text (dedented). */
export function cardView(text: string, checked: boolean, today: string): CardView {
  const nl = text.indexOf('\n');
  const first = nl < 0 ? text : text.slice(0, nl);
  const rest = nl < 0 ? '' : text.slice(nl + 1);
  const metaToks: { start: number; end: number; field: string }[] = parseTokens(first).filter((t) => HIDDEN.has(t.field));
  // SPEC-DATES tokens (reminder, recurrence, ⏳/🛫, priority emoji…) leave the title too.
  const dateToks = parseDateTokens(first);
  const toks = [...metaToks, ...dateToks.filter((d) => !metaToks.some((t) => t.start < d.end && d.start < t.end))].sort((a, b) => a.start - b.start);
  const meta = metaOf(first);
  const dl = datesOf(first);
  if (!meta.due && dl.due) meta.due = dl.due;
  if (!meta.priority && dl.priority) meta.priority = dl.priority;
  const dates: CardView['dates'] = {};
  if (dl.remind) dates.remind = dl.remind;
  if (dl.recurrence) dates.recurrence = dl.recurrence;
  if (dl.scheduled) dates.scheduled = dl.scheduled;
  if (dl.start) dates.start = dl.start;
  const chips: Chip[] = [];
  if (meta.due) {
    const when = dueLabel(today, meta.due) + (meta.time ? ` · ${meta.time}` : '');
    chips.push({ kind: 'due', label: when, value: meta.due, tone: dueTone(today, meta.due, checked), title: fmt(tk.chip.due, { date: `${meta.due}${meta.time ? ' ' + meta.time : ''}` }) });
  }
  if (dates.scheduled) chips.push({ kind: 'scheduled', label: dueLabel(today, dates.scheduled), value: dates.scheduled, tone: null, title: fmt(tk.chip.scheduled, { date: dates.scheduled }) });
  if (dates.start) chips.push({ kind: 'start', label: dueLabel(today, dates.start), value: dates.start, tone: null, title: fmt(tk.chip.start, { date: dates.start }) });
  if (dates.remind) {
    const t = dates.remind.length >= 16 ? dates.remind.slice(11) : '09:00';
    const d = dates.remind.slice(0, 10);
    chips.push({ kind: 'remind', label: d === meta.due ? t : `${dueLabel(today, d)} ${t}`, value: dates.remind, tone: null, title: fmt(tk.chip.remind, { date: dates.remind }) });
  }
  if (dates.recurrence) chips.push({ kind: 'recur', label: recurLabel(dates.recurrence), value: dates.recurrence, tone: null, title: fmt(tk.chip.recur, { rule: dates.recurrence }) });
  if (meta.priority) {
    const n = meta.priority.slice(1);
    chips.push({ kind: 'priority', label: `P${n}`, value: meta.priority, tone: null, title: fmt(tk.chip.priority, { n }) });
  }
  for (const t of meta.tags ?? []) chips.push({ kind: 'tag', label: t, value: t, tone: null, title: `#${t}` });
  if (meta.est != null) chips.push({ kind: 'est', label: pts(meta.est), value: String(meta.est), tone: null, title: fmt(tk.chip.estimate, { points: pts(meta.est) }) });
  for (const u of meta.assignees ?? []) chips.push({ kind: 'assignee', label: initials(u), value: u, tone: null, title: `@${u}` });
  return {
    title: strip(first, toks),
    rest,
    chips,
    meta,
    dates,
    tokens: toks.filter((t) => t.field !== 'id').map((t) => first.slice(t.start, t.end)),
  };
}

/** The card text after a title edit: the new title, the first line's
 *  tokens kept in order, the continuation lines unchanged. `card.edit`
 *  keeps a `^id` itself. */
export function withTitle(v: CardView, title: string): string {
  const t = title.replace(/\s*\n\s*/g, ' ').trim();
  const first = [t, ...v.tokens].filter(Boolean).join(' ');
  return v.rest ? `${first}\n${v.rest}` : first;
}

/** The card text with new continuation lines (description, subtasks). */
export function withRest(text: string, rest: string): string {
  const nl = text.indexOf('\n');
  const first = nl < 0 ? text : text.slice(0, nl);
  const r = rest.replace(/\s+$/, '');
  return r ? `${first}\n${r}` : first;
}

export interface Subtask {
  /** Line index inside `rest`. */
  line: number;
  checked: boolean;
  text: string;
}

const SUBTASK = /^([ \t]*[-*+][ \t]+)\[(.)\][ \t]?(.*)$/;

/** `- [ ]` lines of the continuation (the card's checklist). */
export function subtasks(rest: string): Subtask[] {
  if (!rest) return [];
  const out: Subtask[] = [];
  rest.split('\n').forEach((l, i) => {
    const m = SUBTASK.exec(l);
    if (m) out.push({ line: i, checked: m[2] !== ' ', text: m[3] });
  });
  return out;
}

/** `rest` with the subtask on `line` toggled (a one-character change). */
export function toggleSubtask(rest: string, line: number): string {
  const lines = rest.split('\n');
  const m = SUBTASK.exec(lines[line] ?? '');
  if (!m) return rest;
  lines[line] = `${m[1]}[${m[2] === ' ' ? 'x' : ' '}]${lines[line].slice(m[1].length + 3)}`;
  return lines.join('\n');
}

/** `rest` with a new unchecked subtask appended. */
export function addSubtask(rest: string, text: string): string {
  const t = text.trim();
  if (!t) return rest;
  const line = `- [ ] ${t}`;
  return rest.replace(/\s+$/, '') ? `${rest.replace(/\s+$/, '')}\n${line}` : line;
}

/** The card's next task (SPEC-QUADRO-VIVO §6.1, E16): the first continuation
 *  task that is not done, cancelled or a non-task; null when none. */
export function nextSubtask(rest: string, typeOf: (sym: string) => string): { line: number; sym: string } | null {
  if (!rest) return null;
  const lines = rest.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = SUBTASK.exec(lines[i]);
    if (!m) continue;
    const ty = typeOf(m[2]);
    if (ty !== 'DONE' && ty !== 'CANCELLED' && ty !== 'NON_TASK') return { line: i, sym: m[2] };
  }
  return null;
}

/** `rest` with the subtask on `line` set to `sym` (a one-character change). */
export function setSubtaskSymbol(rest: string, line: number, sym: string): string {
  const lines = rest.split('\n');
  const m = SUBTASK.exec(lines[line] ?? '');
  if (!m) return rest;
  lines[line] = `${m[1]}[${sym}]${lines[line].slice(m[1].length + 3)}`;
  return lines.join('\n');
}
