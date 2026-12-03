// Date tokens (docs/SPEC-DATES.md §1): the one shared reader of every
// common date syntax, recurrence rules, the next occurrence of a
// recurring line, and daily-note paths. Port of lumi-spec go/ops
// dates.go (+ the daily helpers of datesops.go), held to
// spec/vectors/dates. Offsets are UTF-16 code units.
//
//	syntax                         field(s)
//	📅 / 📆 / 🗓 YYYY-MM-DD          due          (Obsidian Tasks)
//	⏳ / ⌛ YYYY-MM-DD               scheduled
//	🛫 YYYY-MM-DD                   start
//	➕ / ✅ / ❌ YYYY-MM-DD          created / done / cancelled
//	🔁 every …                      recurrence
//	🔺 ⏫ 🔼 🔽 ⏬                    priority p1 p1 p2 p3 p3
//	[due:: …] (due:: …)            Dataview
//	due:: … at the end of a line   Dataview
//	@{YYYY-MM-DD} / @@{HH:MM}      Obsidian Kanban due / time
//	(@YYYY-MM-DD[ HH:MM])          obsidian-reminder

import { renderTemplate } from './template-render.ts';
import { DAY_MS, fields, formatISODate, pad2, parseISODate, trimRight } from './core.ts';
import { apply, mergeTouching, type Edit } from './edits.ts';
import { maskCode, parseTokens, reTokID, tokenRemoval } from './tokens.ts';

/** One recognised date token on a line. */
export interface DateToken {
  field: string; // due|scheduled|start|created|done|cancelled|recurrence|priority|remind|time
  form: string; // emoji|dataview|dataview-eol|kanban|reminder
  /** Normalised: dates YYYY-MM-DD, times HH:MM, remind "date[ HH:MM]", priority p1..p3, rule text. */
  value: string;
  start: number;
  end: number;
  vStart: number;
  vEnd: number;
  /** Time part of a reminder or Dataview datetime (-1 when absent). */
  tStart: number;
  tEnd: number;
}

/** The typed view of a line's (or note's) dates. "" = absent. */
export interface Dates {
  due: string;
  scheduled: string;
  start: string;
  end: string;
  date: string;
  time: string;
  remind: string;
  recurrence: string;
  created: string;
  done: string;
  cancelled: string;
  priority: string;
}

export const DATE_KEYS = ['due', 'scheduled', 'start', 'end', 'date', 'time', 'remind', 'recurrence', 'created', 'done', 'cancelled', 'priority'] as const;

export function emptyDates(): Dates {
  return { due: '', scheduled: '', start: '', end: '', date: '', time: '', remind: '', recurrence: '', created: '', done: '', cancelled: '', priority: '' };
}

/** Dates as Go marshals them (omitempty). */
export function compactDates(d: Dates): Partial<Dates> {
  const o: Partial<Dates> = {};
  for (const k of DATE_KEYS) if (d[k]) o[k] = d[k];
  return o;
}

const D = '(\\d{4}-\\d{2}-\\d{2})';
const reDEmoji = new RegExp('(📅|📆|🗓|⏳|⌛|🛫|➕|✅|❌)\\u{FE0F}?[ \\t]*' + D, 'gdu');
const reDRecur = /🔁\u{FE0F}?[ \t]*([^📅📆🗓⏳⌛🛫➕✅❌🔁🔺⏫🔼🔽⏬^(\[]+)/gdu;
const reDPrio = /(🔺|⏫|🔼|🔽|⏬)\u{FE0F}?/gdu;
const reDDV = new RegExp('[\\[(](due|scheduled|start|remind|created|done|completion|cancelled)::[ \\t]*' + D + '(?:[ T](\\d{1,2}:\\d{2}))?[ \\t]*[\\])]', 'gdu');
const reDDVEol = new RegExp('(due|scheduled|start|remind)::[ \\t]*' + D + '(?:[ T](\\d{1,2}:\\d{2}))?[ \\t]*$', 'du');
const reDKDue = new RegExp('@\\{' + D + '\\}', 'gdu');
const reDKTime = /@@\{(\d{1,2}:\d{2})\}/gdu;
const reDRemind = new RegExp('\\(@' + D + '(?:[ \\t]+(\\d{1,2}:\\d{2}))?\\)', 'gdu');

const emojiField: Record<string, string> = {
  '📅': 'due', '📆': 'due', '🗓': 'due', '⏳': 'scheduled', '⌛': 'scheduled', '🛫': 'start',
  '➕': 'created', '✅': 'done', '❌': 'cancelled',
};
const prioOf: Record<string, string> = { '🔺': 'p1', '⏫': 'p1', '🔼': 'p2', '🔽': 'p3', '⏬': 'p3' };

/** A real YYYY-MM-DD calendar day. */
export function validDate(s: string): boolean {
  return s.length === 10 && parseISODate(s) != null;
}

/** HH:MM for a valid H:MM / HH:MM time, or null. */
export function normTime(s: string): string | null {
  const i = s.indexOf(':');
  if (i < 1 || i > 2 || s.length - i !== 3) return null;
  const hs = s.slice(0, i);
  const ms = s.slice(i + 1);
  if (!/^[+-]?\d+$/.test(hs) || !/^[+-]?\d+$/.test(ms)) return null;
  const h = Number(hs);
  const m = Number(ms);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return pad2(h) + ':' + pad2(m);
}

function tokBoundary(line: string, i: number): boolean {
  return i === 0 || line[i - 1] === ' ' || line[i - 1] === '\t';
}

type Groups = [number, number][];

function matches(re: RegExp, s: string): { s: number; e: number; g: Groups }[] {
  re.lastIndex = 0;
  const out: { s: number; e: number; g: Groups }[] = [];
  for (const m of s.matchAll(re)) out.push(toMatch(m));
  return out;
}

function toMatch(m: RegExpExecArray | RegExpMatchArray): { s: number; e: number; g: Groups } {
  const g: Groups = (m.indices as unknown as ([number, number] | undefined)[]).map((x) => (x ? [x[0], x[1]] : [-1, -1]));
  return { s: m.index!, e: m.index! + m[0].length, g };
}

/** Scans one line (fenced code and frontmatter are the caller's concern). */
export function parseDateTokens(line: string): DateToken[] {
  const masked = maskCode(line);
  const taken: boolean[] = new Array(line.length + 1).fill(false);
  const out: DateToken[] = [];
  const free = (s: number, e: number) => {
    for (let k = s; k < e; k++) if (taken[k]) return false;
    return true;
  };
  const claim = (t: DateToken) => {
    for (let k = t.start; k < t.end; k++) taken[k] = true;
    out.push(t);
  };
  const tok = (field: string, form: string, value: string, s: number, e: number, vs: number, ve: number): DateToken => ({
    field, form, value, start: s, end: e, vStart: vs, vEnd: ve, tStart: -1, tEnd: -1,
  });

  for (const m of matches(reDRemind, masked)) {
    if (!tokBoundary(line, m.s) || !free(m.s, m.e)) continue;
    const [ds, de] = m.g[1];
    if (!validDate(line.slice(ds, de))) continue;
    const t = tok('remind', 'reminder', line.slice(ds, de), m.s, m.e, ds, de);
    const [ts, te] = m.g[2];
    if (ts >= 0) {
      const hm = normTime(line.slice(ts, te));
      if (hm == null) continue;
      t.tStart = ts;
      t.tEnd = te;
      t.value += ' ' + hm;
    }
    claim(t);
  }
  for (const m of matches(reDKTime, masked)) {
    if (!tokBoundary(line, m.s) || !free(m.s, m.e)) continue;
    const [vs, ve] = m.g[1];
    const hm = normTime(line.slice(vs, ve));
    if (hm == null) continue;
    claim(tok('time', 'kanban', hm, m.s, m.e, vs, ve));
  }
  for (const m of matches(reDKDue, masked)) {
    if (!tokBoundary(line, m.s) || !free(m.s, m.e)) continue;
    const [vs, ve] = m.g[1];
    if (!validDate(line.slice(vs, ve))) continue;
    claim(tok('due', 'kanban', line.slice(vs, ve), m.s, m.e, vs, ve));
  }
  for (const m of matches(reDDV, masked)) {
    if (!tokBoundary(line, m.s) || !free(m.s, m.e)) continue;
    if ((line[m.s] === '[') !== (line[m.e - 1] === ']')) continue;
    const [fs, fe] = m.g[1];
    const [vs, ve] = m.g[2];
    if (!validDate(line.slice(vs, ve))) continue;
    let f = line.slice(fs, fe);
    if (f === 'completion') f = 'done';
    const t = tok(f, 'dataview', line.slice(vs, ve), m.s, m.e, vs, ve);
    const [ts, te] = m.g[3];
    if (ts >= 0) {
      const hm = normTime(line.slice(ts, te));
      if (hm == null) continue;
      t.tStart = ts;
      t.tEnd = te;
      if (f === 'remind') t.value += ' ' + hm;
    }
    claim(t);
  }
  for (const m of matches(reDEmoji, masked)) {
    if (!tokBoundary(line, m.s) || !free(m.s, m.e)) continue;
    const [es, ee] = m.g[1];
    const [vs, ve] = m.g[2];
    if (!validDate(line.slice(vs, ve))) continue;
    if (ve < line.length && line[ve] >= '0' && line[ve] <= '9') continue;
    claim(tok(emojiField[line.slice(es, ee)], 'emoji', line.slice(vs, ve), m.s, m.e, vs, ve));
  }
  for (const m of matches(reDRecur, masked)) {
    if (!tokBoundary(line, m.s)) continue;
    const [vs] = m.g[1];
    let raw = line.slice(vs, m.g[1][1]);
    let k = raw.indexOf(' #');
    if (k >= 0) raw = raw.slice(0, k);
    k = raw.indexOf(' @');
    if (k >= 0) raw = raw.slice(0, k);
    const trimmed = trimRight(raw, ' \t');
    if (!parseRecurrence(trimmed)) continue;
    const ve = vs + trimmed.length;
    if (!free(m.s, ve)) continue;
    claim(tok('recurrence', 'emoji', trimmed, m.s, ve, vs, ve));
  }
  for (const m of matches(reDPrio, masked)) {
    if (!tokBoundary(line, m.s) || !free(m.s, m.e)) continue;
    if (m.e < line.length && line[m.e] !== ' ' && line[m.e] !== '\t') continue;
    const [ps, pe] = m.g[1];
    claim(tok('priority', 'emoji', prioOf[line.slice(ps, pe)], m.s, m.e, m.s, m.e));
  }
  reDDVEol.lastIndex = 0;
  const em = reDDVEol.exec(masked);
  if (em) {
    const m = toMatch(em);
    if (tokBoundary(line, m.s) && free(m.s, m.e)) {
      const [fs, fe] = m.g[1];
      const [vs, ve] = m.g[2];
      if (validDate(line.slice(vs, ve))) {
        const t = tok(line.slice(fs, fe), 'dataview-eol', line.slice(vs, ve), m.s, trimRight(line, ' \t').length, vs, ve);
        let ok = true;
        const [ts, te] = m.g[3];
        if (ts >= 0) {
          const hm = normTime(line.slice(ts, te));
          ok = hm != null;
          t.tStart = ts;
          t.tEnd = te;
          if (t.field === 'remind') t.value += ' ' + hm;
        }
        if (ok) claim(t);
      }
    }
  }
  // stable sort by start
  return out.map((t, i) => [t, i] as const).sort((a, b) => a[0].start - b[0].start || a[1] - b[1]).map(([t]) => t);
}

/** A line's typed dates (+ `#p1..#p3`). A Dataview due with a time also sets time. */
export function datesOf(line: string): Dates {
  const d = emptyDates();
  const set = (k: keyof Dates, v: string) => {
    if (d[k] === '') d[k] = v;
  };
  for (const t of parseDateTokens(line)) {
    switch (t.field) {
      case 'due':
        set('due', t.value);
        if (t.tStart >= 0) set('time', normTime(line.slice(t.tStart, t.tEnd)) ?? '');
        break;
      case 'scheduled':
      case 'start':
      case 'created':
      case 'done':
      case 'cancelled':
      case 'recurrence':
      case 'priority':
      case 'remind':
      case 'time':
        set(t.field, t.value);
        break;
    }
  }
  if (d.priority === '') {
    for (const t of parseTokens(line)) {
      if (t.field === 'priority') {
        d.priority = t.value;
        break;
      }
    }
  }
  return d;
}

/** Fills d's empty fields from o (multi-line cards and nodes). */
export function mergeDates(d: Dates, o: Dates): void {
  for (const k of ['due', 'scheduled', 'start', 'time', 'remind', 'recurrence', 'created', 'done', 'cancelled', 'priority'] as const) {
    if (d[k] === '') d[k] = o[k];
  }
}

/** No date field set (priority and created do not date an item). */
export function datesZero(d: Dates): boolean {
  return !d.due && !d.scheduled && !d.start && !d.end && !d.date && !d.remind;
}

/** The date an item files under: due, scheduled, start, date, remind. */
export function primaryDate(d: Dates): string {
  for (const v of [d.due, d.scheduled, d.start, d.date, d.remind]) if (v) return v.slice(0, 10);
  return '';
}

const reISODT = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

/** Splits an ISO date or datetime into [date, HH:MM]. */
export function parseISODateTime(s: string): [string, string] {
  const m = reISODT.exec(s);
  if (!m || !validDate(m[1])) return ['', ''];
  if (!m[2]) return [m[1], ''];
  const hm = normTime(m[2]);
  if (hm == null) return ['', ''];
  return [m[1], hm];
}

/** A note's frontmatter dates. */
export function frontmatterDates(meta: Record<string, unknown> | null | undefined): Dates {
  const d = emptyDates();
  const get = (k: string): [string, string] => {
    const v = meta?.[k];
    if (typeof v !== 'string') return ['', ''];
    return parseISODateTime(v.trim());
  };
  let t: string;
  [d.due, t] = get('due');
  d.time = t;
  [d.scheduled] = get('scheduled');
  [d.start, t] = get('start');
  if (!d.time) d.time = t;
  [d.end] = get('end');
  [d.date, t] = get('date');
  if (!d.time) d.time = t;
  const [r, rt] = get('remind');
  if (r) d.remind = rt ? r + ' ' + rt : r;
  const rec = meta?.recurrence;
  if (typeof rec === 'string' && parseRecurrence(rec.trim())) d.recurrence = rec.trim();
  return d;
}

// ---- recurrence --------------------------------------------------------------------

export interface Rule {
  every: number;
  unit: string; // day|week|month|year|""
  weekdays: number[]; // 0 = Sunday (sorted)
  whenDone: boolean;
}

const weekdayNames: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 };

/** Parses an Obsidian Tasks recurrence rule (subset, SPEC-DATES §4). */
export function parseRecurrence(s: string): Rule | null {
  let f = fields(s.replaceAll(',', ' , ').toLowerCase());
  const r: Rule = { every: 1, unit: '', weekdays: [], whenDone: false };
  if (f.length >= 2 && f[f.length - 2] === 'when' && f[f.length - 1] === 'done') {
    r.whenDone = true;
    f = f.slice(0, -2);
  }
  if (f.length < 2 || f[0] !== 'every') return null;
  f = f.slice(1);
  if (/^[+-]?\d+$/.test(f[0])) {
    const n = Number(f[0]);
    if (n < 1 || n > 999 || f.length !== 2) return null;
    r.every = n;
    const u = f[1].endsWith('s') ? f[1].slice(0, -1) : f[1];
    if (u !== 'day' && u !== 'week' && u !== 'month' && u !== 'year') return null;
    r.unit = u;
    return r;
  }
  if (f.length === 1) {
    switch (f[0]) {
      case 'day':
      case 'week':
      case 'month':
      case 'year':
        r.unit = f[0];
        return r;
      case 'weekday':
        r.weekdays = [1, 2, 3, 4, 5];
        return r;
    }
  }
  for (let i = 0; i < f.length; i++) {
    const w = f[i];
    if (w === ',' || w === 'and') {
      if (i === 0 || i === f.length - 1) return null;
      continue;
    }
    const d = weekdayNames[w];
    if (d === undefined) return null;
    if (!r.weekdays.includes(d)) r.weekdays.push(d);
  }
  if (!r.weekdays.length) return null;
  r.weekdays.sort((a, b) => a - b);
  return r;
}

/** Adds n months to an epoch day (ms), clamped to the month end. */
function addMonthsClamped(t: number, n: number): number {
  const d = new Date(t);
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d.getUTCDate(), last));
}

/** The occurrence after ref (epoch-day ms). */
export function ruleNext(r: Rule, ref: number): number {
  if (r.weekdays.length) {
    for (let i = 1; i <= 7; i++) {
      const d = ref + i * DAY_MS;
      if (r.weekdays.includes(new Date(d).getUTCDay())) return d;
    }
  }
  switch (r.unit) {
    case 'day':
      return ref + r.every * DAY_MS;
    case 'week':
      return ref + 7 * r.every * DAY_MS;
    case 'month':
      return addMonthsClamped(ref, r.every);
    case 'year':
      return addMonthsClamped(ref, 12 * r.every);
  }
  return ref;
}

/** The next occurrence date (YYYY-MM-DD) of a rule after a date. */
export function nextDate(rule: string, from: string): string {
  const r = parseRecurrence(rule);
  const t = parseISODate(from);
  if (!r || t == null) return '';
  return formatISODate(ruleNext(r, t));
}

const rruleDay = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** RFC 5545 RRULE value ("" for `when done`). */
export function ruleRRule(r: Rule): string {
  if (r.whenDone) return '';
  if (r.weekdays.length) return 'FREQ=WEEKLY;BYDAY=' + r.weekdays.map((w) => rruleDay[w]).join(',');
  const freq = ({ day: 'DAILY', week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' } as Record<string, string>)[r.unit];
  return r.every > 1 ? `FREQ=${freq};INTERVAL=${r.every}` : 'FREQ=' + freq;
}

/** The next occurrence of a recurring item's lines, or null (no rule or
 *  no reference date). Checkbox handling is the caller's. */
export function nextOccurrenceLines(lines: string[], today: string): string[] | null {
  const d = emptyDates();
  for (const l of lines) mergeDates(d, datesOf(l));
  const rule = parseRecurrence(d.recurrence);
  if (!rule) return null;
  const refS = d.due || d.scheduled || d.start;
  const ref = parseISODate(refS);
  if (ref == null) return null;
  let base = ref;
  if (rule.whenDone) {
    const t = parseISODate(today);
    if (t == null) return null;
    base = t;
  }
  const delta = Math.round((ruleNext(rule, base) - ref) / DAY_MS);
  return lines.map((l) => shiftLineDates(l, delta, today));
}

function shiftLineDates(line: string, delta: number, today: string): string {
  const es: Edit[] = [];
  for (const t of parseDateTokens(line)) {
    switch (t.field) {
      case 'due':
      case 'scheduled':
      case 'start':
      case 'remind': {
        const d = parseISODate(line.slice(t.vStart, t.vEnd));
        if (d != null) es.push({ from: t.vStart, to: t.vEnd, insert: formatISODate(d + delta * DAY_MS) });
        break;
      }
      case 'done':
      case 'cancelled': {
        const [s, e] = tokenRemoval(line, { start: t.start, end: t.end });
        es.push({ from: s, to: e, insert: '' });
        break;
      }
      case 'created':
        es.push({ from: t.vStart, to: t.vEnd, insert: today });
        break;
    }
  }
  reTokID.lastIndex = 0;
  const m = reTokID.exec(maskCode(line));
  if (m) es.push({ from: m.index, to: m.index + m[0].length, insert: '' });
  return apply(line, mergeTouching(es));
}

// ---- daily notes ---------------------------------------------------------------------

/** A book's daily-note setting (SPEC-DATES §5). */
export interface DailyConfig {
  folder: string;
  format?: string;
  template?: string;
}

export const DEFAULT_DAILY: DailyConfig = { folder: 'Diário', format: 'YYYY-MM-DD' };

const reDailyTok = /\[[^\]]*\]|YYYY|YY|MM|M|DD|D/g;

/** Renders a date with a daily format (YYYY YY MM M DD D [literal]). */
export function formatDaily(date: string, format: string): string {
  const t = parseISODate(date);
  if (t == null || date.length !== 10) return '';
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return format.replace(reDailyTok, (tok) => {
    switch (tok) {
      case 'YYYY':
        return String(y);
      case 'YY':
        return pad2(y % 100);
      case 'MM':
        return pad2(mo);
      case 'M':
        return String(mo);
      case 'DD':
        return pad2(day);
      case 'D':
        return String(day);
    }
    return tok.slice(1, -1);
  });
}

function trimSlashes(s: string): string {
  return s.replace(/^\/+|\/+$/g, '');
}

/** The book-relative path of the daily note for date. */
export function dailyPath(date: string, cfg: DailyConfig): string {
  const format = cfg.format || DEFAULT_DAILY.format!;
  let p = formatDaily(date, format) + '.md';
  const f = trimSlashes(cfg.folder ?? '');
  if (f) p = f + '/' + p;
  return p;
}

function quoteMeta(s: string): string {
  return s.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');
}

/** The date of the daily note at p, or null. */
export function dailyDate(p: string, cfg: DailyConfig): string | null {
  const format = cfg.format || DEFAULT_DAILY.format!;
  const folder = trimSlashes(cfg.folder ?? '');
  if (folder) {
    if (!p.startsWith(folder + '/')) return null;
    p = p.slice(folder.length + 1);
  }
  if (!p.endsWith('.md')) return null;
  p = p.slice(0, -3);
  let re = '^';
  const groups: string[] = [];
  let last = 0;
  reDailyTok.lastIndex = 0;
  for (const m of format.matchAll(reDailyTok)) {
    re += quoteMeta(format.slice(last, m.index));
    const tok = m[0];
    switch (tok) {
      case 'YYYY':
        re += '(\\d{4})';
        break;
      case 'YY':
      case 'MM':
      case 'DD':
        re += '(\\d{2})';
        break;
      case 'M':
      case 'D':
        re += '(\\d{1,2})';
        break;
      default:
        re += quoteMeta(tok.slice(1, -1));
        last = m.index! + tok.length;
        continue;
    }
    groups.push(tok);
    last = m.index! + tok.length;
  }
  re += quoteMeta(format.slice(last)) + '$';
  const m = new RegExp(re).exec(p);
  if (!m) return null;
  let y = -1;
  let mo = -1;
  let d = -1;
  groups.forEach((g, i) => {
    const n = Number(m[i + 1]);
    if (g === 'YYYY') y = n;
    else if (g === 'YY') y = 2000 + n;
    else if (g === 'MM' || g === 'M') mo = n;
    else d = n;
  });
  if (y < 0 || mo < 0 || d < 0) return null;
  const s = `${y}-${pad2(mo)}-${pad2(d)}`;
  if (s.length !== 10 || !validDate(s)) return null;
  if (formatDaily(s, format) !== p) return null;
  return s;
}

/** Substitutes {{date}} (in the daily format), {{date:FORMAT}} and
 *  {{title}} through the shared renderer (no clock: {{time}} is left as
 *  written; {{cursor}} is removed). */
export function renderDailyTemplate(s: string, date: string, format: string, title: string): string {
  return renderTemplate(s, { title, date, date_format: format }).text;
}

/** A canvas text node's merged dates (every line, first wins). */
export function nodeDates(text: string): Dates {
  const d = emptyDates();
  for (const l of text.split('\n')) mergeDates(d, datesOf(l.endsWith('\r') ? l.slice(0, -1) : l));
  return d;
}

/** formatISODate for an epoch day (re-exported for callers of ruleNext). */
export function formatISODateSafe(t: number): string {
  return formatISODate(t);
}
