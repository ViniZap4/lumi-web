// The dates family (lumi-spec vectors/dates/cases.json, SPEC-DATES §1, §4,
// §5) against the TS reader. Skips without spec/ (CI checks out
// web-client alone).

import { describe, expect, it } from 'vitest';
import {
  compactDates,
  dailyDate,
  dailyPath,
  datesOf,
  formatISODateSafe,
  frontmatterDates,
  nextOccurrenceLines,
  parseDateTokens,
  parseRecurrence,
  renderDailyTemplate,
  ruleNext,
  ruleRRule,
  type DailyConfig,
} from './dates.ts';
import { parseISODate } from './core.ts';

interface Cases {
  tokens: { name: string; line: string; tokens: { field: string; form: string; value: string; start: number; end: number }[]; dates: Record<string, string> }[];
  frontmatter: { name: string; meta: Record<string, unknown>; dates: Record<string, string> }[];
  recurrence: { rule: string; ok: boolean; rrule?: string | null; next?: [string, string][] }[];
  occurrence: { name: string; line: string; today: string; expect: string | null }[];
  daily: { name: string; config: DailyConfig; date?: string | null; path?: string; parse?: string }[];
  template: { name: string; template: string; date: string; format: string; title: string; expect: string }[];
}

const fromSubmodule = import.meta.glob('/spec/vectors/dates/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const fromUmbrella = import.meta.glob('../../../../spec/vectors/dates/cases.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const file = (Object.values(fromSubmodule)[0] ?? Object.values(fromUmbrella)[0]) as Cases | undefined;

describe.skipIf(!file)('dates vectors (lumi-spec vectors/dates)', () => {
  const c = file!;
  for (const t of c?.tokens ?? []) {
    it(`tokens/${t.name}`, () => {
      const got = parseDateTokens(t.line).map((x) => ({ field: x.field, form: x.form, value: x.value, start: x.start, end: x.end }));
      expect(got).toEqual(t.tokens);
      expect(compactDates(datesOf(t.line))).toEqual(t.dates);
    });
  }
  for (const f of c?.frontmatter ?? []) {
    it(`frontmatter/${f.name}`, () => expect(compactDates(frontmatterDates(f.meta))).toEqual(f.dates));
  }
  for (const r of c?.recurrence ?? []) {
    it(`recurrence/${r.rule}`, () => {
      const rule = parseRecurrence(r.rule);
      expect(!!rule).toBe(r.ok);
      if (!rule) return;
      if (r.rrule != null) expect(ruleRRule(rule)).toBe(r.rrule);
      for (const [from, next] of r.next ?? []) expect(formatISODateSafe(ruleNext(rule, parseISODate(from)!))).toBe(next);
    });
  }
  for (const o of c?.occurrence ?? []) {
    it(`occurrence/${o.name}`, () => {
      const got = nextOccurrenceLines([o.line], o.today);
      expect(got ? got[0] : null).toBe(o.expect);
    });
  }
  for (const d of c?.daily ?? []) {
    it(`daily/${d.name}`, () => {
      if (d.path) {
        expect(dailyPath(d.date!, d.config)).toBe(d.path);
        expect(dailyDate(d.path, d.config)).toBe(d.date);
      }
      if (d.parse) expect(dailyDate(d.parse, d.config)).toBe(d.date ?? null);
    });
  }
  for (const t of c?.template ?? []) {
    it(`template/${t.name}`, () => expect(renderDailyTemplate(t.template, t.date, t.format, t.title)).toBe(t.expect));
  }
});
