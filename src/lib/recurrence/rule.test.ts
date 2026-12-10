import { describe, expect, it } from 'vitest';
import { choiceFromRule, emptyChoice, nextMonthDay, previewNext, ruleFromChoice, writeOf, type Choice } from './rule.ts';
import { parseRecurrence } from '../ops/dates.ts';

const c = (p: Partial<Choice>): Choice => ({ ...emptyChoice(), ...p });

describe('recurrence rule editor model', () => {
  it('writes canonical SPEC-DATES §4 rules', () => {
    expect(ruleFromChoice(c({ preset: 'day' }))).toBe('every day');
    expect(ruleFromChoice(c({ preset: 'weekday' }))).toBe('every weekday');
    expect(ruleFromChoice(c({ preset: 'weekdays', days: [5, 1] }))).toBe('every monday, friday');
    expect(ruleFromChoice(c({ preset: 'weekdays', days: [0, 6] }))).toBe('every saturday, sunday');
    expect(ruleFromChoice(c({ preset: 'interval', n: 2, unit: 'week' }))).toBe('every 2 weeks');
    expect(ruleFromChoice(c({ preset: 'interval', n: 1, unit: 'month' }))).toBe('every month');
    expect(ruleFromChoice(c({ preset: 'month' }))).toBe('every month');
    expect(ruleFromChoice(c({ preset: 'year', whenDone: true }))).toBe('every year when done');
    expect(ruleFromChoice(c({ preset: 'none' }))).toBeNull();
    expect(ruleFromChoice(c({ preset: 'weekdays', days: [] }))).toBeNull();
    expect(ruleFromChoice(c({ preset: 'interval', n: 0 }))).toBeNull();
  });
  it('every written rule parses with the shared reader', () => {
    for (const p of [c({ preset: 'day' }), c({ preset: 'weekday' }), c({ preset: 'weekdays', days: [2, 4] }), c({ preset: 'interval', n: 3, unit: 'day', whenDone: true })]) {
      expect(parseRecurrence(ruleFromChoice(p)!)).not.toBeNull();
    }
  });
  it('preselects from an existing rule', () => {
    expect(choiceFromRule('every weekday').preset).toBe('weekday');
    expect(choiceFromRule('every monday, friday')).toMatchObject({ preset: 'weekdays', days: [1, 5] });
    expect(choiceFromRule('every 2 weeks when done')).toMatchObject({ preset: 'interval', n: 2, unit: 'week', whenDone: true });
    expect(choiceFromRule('every day').preset).toBe('day');
    expect(choiceFromRule('every month', '2026-12-15')).toMatchObject({ preset: 'month', monthDay: 15 });
    expect(choiceFromRule(null).preset).toBe('none');
    expect(choiceFromRule('whenever').preset).toBe('none');
  });
  it('round-trips presets', () => {
    for (const r of ['every day', 'every weekday', 'every tuesday, thursday', 'every 3 months', 'every year when done']) {
      expect(ruleFromChoice(choiceFromRule(r))).toBe(r);
    }
  });
  it('sets the due: today when missing, the next day N for "todo mês no dia"', () => {
    expect(writeOf(c({ preset: 'day' }), null, '2026-12-10')).toEqual({ recurrence: 'every day', due: '2026-12-10' });
    expect(writeOf(c({ preset: 'day' }), '2026-12-12', '2026-12-10')).toEqual({ recurrence: 'every day' });
    expect(writeOf(c({ preset: 'monthDay', monthDay: 5 }), null, '2026-12-10')).toEqual({ recurrence: 'every month', due: '2027-01-05' });
    expect(writeOf(c({ preset: 'monthDay', monthDay: 20 }), null, '2026-12-10')).toEqual({ recurrence: 'every month', due: '2026-12-20' });
    expect(writeOf(c({ preset: 'none' }), '2026-12-12', '2026-12-10')).toEqual({ recurrence: null });
    expect(nextMonthDay(31, '2027-02-03')).toBe('2027-02-28');
  });
  it('previews the next three dates from the due (else today)', () => {
    expect(previewNext('every 2 days', '2026-12-10', '2026-12-01')).toEqual(['2026-12-12', '2026-12-14', '2026-12-16']);
    expect(previewNext('every monday, friday', null, '2026-12-10')).toEqual(['2026-12-11', '2026-12-14', '2026-12-18']);
    expect(previewNext(null, null, '2026-12-10')).toEqual([]);
    expect(previewNext('nonsense', null, '2026-12-10')).toEqual([]);
  });
});
