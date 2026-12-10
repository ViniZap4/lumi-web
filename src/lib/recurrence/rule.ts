// The recurrence rule editor's model (docs/SPEC-QUADRO-VIVO.md §9.3): a
// preset choice ⇄ one canonical SPEC-DATES §4 rule. Pure; the next dates
// come from the shared next-occurrence function (ops/dates.ts), never a
// second implementation.

import { nextDate, parseRecurrence } from '../ops/dates.ts';

export type PresetId = 'day' | 'weekday' | 'weekdays' | 'interval' | 'month' | 'monthDay' | 'year' | 'none';
export type Unit = 'day' | 'week' | 'month' | 'year';

/** Preset order (j/k walk it). `weekdays`, `interval` and `monthDay` have options. */
export const presets: readonly PresetId[] = ['day', 'weekday', 'weekdays', 'interval', 'month', 'monthDay', 'year', 'none'];
export const hasOptions = (p: PresetId): boolean => p === 'weekdays' || p === 'interval' || p === 'monthDay';

export interface Choice {
  preset: PresetId;
  /** `every N <unit>` (interval). */
  n: number;
  unit: Unit;
  /** 0 = Sunday … 6 = Saturday (weekdays preset). */
  days: number[];
  /** Day of the month (monthDay preset). */
  monthDay: number;
  whenDone: boolean;
}

export const WEEKDAY_TOKENS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

export function emptyChoice(): Choice {
  return { preset: 'none', n: 2, unit: 'week', days: [], monthDay: 1, whenDone: false };
}

/** The canonical rule of a choice; null = "Não repetir" (clears) or an incomplete choice. */
export function ruleFromChoice(c: Choice): string | null {
  let r: string;
  switch (c.preset) {
    case 'none':
      return null;
    case 'day':
      r = 'every day';
      break;
    case 'weekday':
      r = 'every weekday';
      break;
    case 'weekdays': {
      const ds = [...new Set(c.days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
      if (!ds.length) return null;
      r = 'every ' + ds.map((d) => WEEKDAY_TOKENS[d]).join(', ');
      break;
    }
    case 'interval': {
      const n = Math.trunc(c.n);
      if (!(n >= 1 && n <= 999)) return null;
      r = n === 1 ? `every ${c.unit}` : `every ${n} ${c.unit}s`;
      break;
    }
    case 'month':
    case 'monthDay':
      r = 'every month';
      break;
    case 'year':
      r = 'every year';
      break;
  }
  return c.whenDone ? r + ' when done' : r;
}

/** Preselects the editor from an existing rule (null / unknown → "Não repetir"). */
export function choiceFromRule(rule: string | null | undefined, due?: string | null): Choice {
  const c = emptyChoice();
  const r = rule ? parseRecurrence(rule.trim()) : null;
  if (!r) return c;
  c.whenDone = r.whenDone;
  if (r.weekdays.length) {
    const wk = r.weekdays.join(',') === '1,2,3,4,5';
    if (wk && /weekday\b/i.test(rule ?? '')) c.preset = 'weekday';
    else {
      c.preset = 'weekdays';
      c.days = [...r.weekdays];
    }
    return c;
  }
  const unit = r.unit as Unit;
  if (r.every === 1 && unit === 'day') c.preset = 'day';
  else if (r.every === 1 && unit === 'month') {
    c.preset = 'month';
    if (due) c.monthDay = Number(due.slice(8, 10)) || 1;
  } else if (r.every === 1 && unit === 'year') c.preset = 'year';
  else {
    c.preset = 'interval';
    c.n = r.every;
    c.unit = unit;
  }
  return c;
}

/** The next day `d` of the month on or after `today` (clamped to the month end). */
export function nextMonthDay(d: number, today: string): string {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  const t = Number(today.slice(8, 10));
  const at = (yy: number, mm: number): string => {
    const last = new Date(Date.UTC(yy, mm + 1, 0)).getUTCDate();
    const dt = new Date(Date.UTC(yy, mm, Math.min(Math.max(1, d), last)));
    return dt.toISOString().slice(0, 10);
  };
  const here = at(y, m);
  return Number(here.slice(8, 10)) >= t ? here : at(y, m + 1);
}

/**
 * What the editor writes: the rule, and a due date when one is needed —
 * "Todo mês no dia N" moves the due to the next day N; a task without a
 * due gets today (Tasks needs a reference date, SPEC-DATES §3.4).
 */
export function writeOf(c: Choice, due: string | null, today: string): { recurrence: string | null; due?: string } {
  const recurrence = ruleFromChoice(c);
  if (recurrence == null) return { recurrence: null };
  if (c.preset === 'monthDay') {
    const d = nextMonthDay(c.monthDay, today);
    return d === due ? { recurrence } : { recurrence, due: d };
  }
  return due ? { recurrence } : { recurrence, due: today };
}

/** The next `n` occurrences after the reference date (the due, else today). */
export function previewNext(rule: string | null, due: string | null, today: string, n = 3): string[] {
  if (!rule || !parseRecurrence(rule)) return [];
  const out: string[] = [];
  let from = due || today;
  for (let i = 0; i < n; i++) {
    const d = nextDate(rule, from);
    if (!d || d === from) break;
    out.push(d);
    from = d;
  }
  return out;
}
