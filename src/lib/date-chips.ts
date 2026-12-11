// Date tokens as chips (SPEC-DATES §1 shared reader, DESIGN-LANGUAGE §5):
// `📅 2026-12-15`, `✅ 2026-12-08`, `⏳`, `🛫`, `(@2026-12-03 18:00)`,
// `[due:: …]`, `@{…}`, `🔁 every week` read as a small chip — a line icon
// of the dates set in a theme tone, then a localized short date ("15 dez"
// / "Dec 15", hoje / amanhã / ontem when near). Presentation only: the
// note text keeps its tokens, the chip carries the raw token (`data-raw`,
// tooltip) and the LFM render tree maps it back to that text (SPEC-LFM
// §5, no node kind of its own). Shared by Reading, the split preview,
// Live Preview widgets and canvas text nodes.

import { parseDateTokens, parseRecurrence, type DateToken } from './ops/dates.ts';
import { localDay, onDayChange } from './overdue.ts';
import { fmt } from './i18n/core.svelte.ts';
import tc from './i18n/catalog/common.ts';
import type { DateIconKind } from './date-icons.ts';

export type ChipState = 'overdue' | 'today' | 'done' | 'plain';

/** The fields a chip is drawn for (priority keeps its emoji). */
const ICON: Record<string, DateIconKind> = {
  due: 'calendar',
  scheduled: 'scheduled',
  start: 'start',
  created: 'created',
  done: 'done',
  cancelled: 'cancelled',
  remind: 'bell',
  time: 'clock',
  recurrence: 'repeat',
};

/** Fields whose date is a record, never a deadline (always muted). */
const RECORD = new Set(['created', 'done', 'cancelled']);

function dayNum(d: string): number {
  return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
}

/** "hoje" / "amanhã" / "ontem", else "15 dez" ("4 jan 2027" another year). */
export function shortDayLabel(date: string, today: string = localDay()): string {
  const diff = Math.round((dayNum(date) - dayNum(today)) / 86_400_000);
  if (diff === 0) return tc.date.today;
  if (diff === 1) return tc.date.tomorrow;
  if (diff === -1) return tc.date.yesterday;
  const month = tc.date.monthsShort[+date.slice(5, 7) - 1] ?? date.slice(5, 7);
  const d = String(+date.slice(8, 10));
  return date.slice(0, 4) === today.slice(0, 4) ? fmt(tc.date.dayMonth, { d, month }) : fmt(tc.date.dayMonthYear, { d, month, y: date.slice(0, 4) });
}

/** A recurrence rule in the UI language ("every week" → "toda semana");
 *  the rule text when it does not parse. */
export function ruleLabel(rule: string): string {
  const r = parseRecurrence(rule);
  if (!r) return rule;
  const w = tc.date.repeat;
  let s: string;
  if (r.weekdays.length) {
    const wk = r.weekdays.join(',');
    s = wk === '1,2,3,4,5' ? w.weekday : r.weekdays.map((d) => tc.date.weekdaysShort[d]).join(', ');
  } else if (r.unit && r.every === 1) s = w[r.unit as 'day' | 'week' | 'month' | 'year'];
  else if (r.unit) s = fmt(w.every, { n: r.every, unit: w.units[r.unit as 'day' | 'week' | 'month' | 'year'] });
  else return rule;
  return r.whenDone ? fmt(w.whenDone, { rule: s }) : s;
}

export interface ChipInfo {
  kind: DateIconKind;
  state: ChipState;
  label: string;
  /** YYYY-MM-DD ("" for times and rules). */
  date: string;
}

/** What a token draws as. `open`: the line is an open task (or not a
 *  task); only a task's past due reads overdue (`task`). */
export function chipOf(t: Pick<DateToken, 'field' | 'value'>, open: boolean, today: string = localDay(), task = true): ChipInfo | null {
  let kind = ICON[t.field];
  if (!kind) return null;
  if (t.field === 'recurrence') return { kind, state: open ? 'plain' : 'done', label: ruleLabel(t.value), date: '' };
  if (t.field === 'time') return { kind, state: open ? 'plain' : 'done', label: t.value, date: '' };
  const date = t.value.slice(0, 10);
  const time = t.value.length > 10 ? t.value.slice(11) : '';
  let state: ChipState = 'plain';
  if (!open || RECORD.has(t.field)) state = 'done';
  else if (date === today) state = 'today';
  else if (task && t.field === 'due' && date < today) {
    state = 'overdue';
    kind = 'overdue';
  }
  return { kind, state, label: shortDayLabel(date, today) + (time ? ' ' + time : ''), date };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function unesc(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

/** The chip's markup (classes and data attributes only; sanitizer-safe). */
export function chipHTML(raw: string, t: Pick<DateToken, 'field' | 'value'>, open: boolean, dueMark = false, today: string = localDay()): string | null {
  const c = chipOf(t, open, today, dueMark);
  if (!c) return null;
  const due = dueMark && t.field === 'due' && open;
  const cls = `md-date md-date-k-${c.kind} md-date-s-${c.state}${due ? ' md-due' : ''}${due && c.state === 'overdue' ? ' md-overdue' : ''}`;
  const data = `data-field="${t.field}" data-value="${esc(t.value)}"${c.date ? ` data-date="${c.date}"` : ''}${due ? ` data-due="${c.date}"` : ''}${open ? '' : ' data-closed=""'}${dueMark ? ' data-task=""' : ''}`;
  return `<span class="${cls}" ${data} data-raw="${esc(raw)}" title="${esc(raw)}">${esc(c.label)}</span>`;
}

const SKIP = /^<(code|pre|a|kbd|svg)\b/i;

/**
 * Wraps the date tokens of rendered inline HTML in chips. Text inside
 * `<code>`, `<pre>`, `<a>`, `<kbd>` stays as written. `open`: the text
 * belongs to an open task or to no task. `dueMark`: the first due chip of
 * an open task also carries `md-due` (overdue rollover, panel rows).
 */
export function chipDatesHTML(html: string, open: boolean, dueMark = false, today: string = localDay()): string {
  if (!/[📅📆🗓⏳⌛🛫➕✅❌🔁@:]/u.test(html)) return html;
  const parts = html.split(/(<[^>]+>)/);
  let skip = 0;
  let skipTag = '';
  let marked = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (p[0] === '<') {
      if (skip) {
        if (new RegExp(`^<${skipTag}\\b`, 'i').test(p)) skip++;
        else if (new RegExp(`^</${skipTag}\\s*>`, 'i').test(p)) skip--;
      } else {
        const m = SKIP.exec(p);
        if (m && !p.endsWith('/>')) {
          skip = 1;
          skipTag = m[1];
        }
      }
      continue;
    }
    if (skip) continue;
    // Escaped text as is: tokens never contain `& < > "`, and entities
    // (`&nbsp;`, `&#39;`) stay untouched outside the chips.
    const toks = parseDateTokens(p);
    if (!toks.length) continue;
    let out = '';
    let at = 0;
    for (const t of toks) {
      const raw = unesc(p.slice(t.start, t.end));
      const chip = chipHTML(raw, t, open, dueMark && !marked, today);
      if (!chip) continue;
      if (dueMark && t.field === 'due' && open) marked = true;
      out += p.slice(at, t.start) + chip;
      at = t.end;
    }
    if (!at) continue;
    parts[i] = out + p.slice(at);
  }
  return parts.join('');
}

/** Re-labels and re-tones the chips under `root` for `today` (a cached
 *  render from yesterday, the midnight rollover). */
export function refreshDateChips(root: ParentNode, today: string = localDay()): void {
  root.querySelectorAll<HTMLElement>('.md-date[data-field]').forEach((el) => {
    const c = chipOf({ field: el.dataset.field ?? '', value: el.dataset.value ?? '' }, !('closed' in el.dataset), today, 'task' in el.dataset);
    if (!c) return;
    el.className = el.className.replace(/\bmd-date-[ks]-[a-z]+/g, '').replace(/\s+/g, ' ').trim() + ` md-date-k-${c.kind} md-date-s-${c.state}`;
    if (el.classList.contains('md-due')) el.classList.toggle('md-overdue', c.state === 'overdue');
    if (!el.dataset.pd) el.textContent = c.label;
  });
}

let docWatch: (() => void) | null = null;
/** Keeps every rendered chip in the document current across midnight. */
export function watchDocumentChips(): void {
  if (docWatch || typeof document === 'undefined') return;
  docWatch = onDayChange((d) => refreshDateChips(document, d));
}
