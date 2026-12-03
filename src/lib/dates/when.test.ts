import { describe, expect, it } from 'vitest';
import { addDays, dayLabel, monthGrid, quickDates, remindAt, sectionDate, sectionOf, weekStart } from './when.ts';
import { inlineTitle } from './inline.ts';

describe('dates/when', () => {
  const today = '2026-12-02'; // a Wednesday
  it('files items into agenda sections', () => {
    expect(sectionOf({ date: '2026-11-30', overdue: true }, today)).toBe('overdue');
    expect(sectionOf({ date: today }, today)).toBe('today');
    expect(sectionOf({ date: '2026-12-03' }, today)).toBe('tomorrow');
    expect(sectionOf({ date: '2026-12-09' }, today)).toBe('week');
    expect(sectionOf({ date: '2026-12-10' }, today)).toBe('later');
    expect(sectionOf({}, today)).toBe('undated');
    // a done item in the past is not overdue
    expect(sectionOf({ date: '2026-11-30', done: true }, today)).toBe('today');
  });
  it('maps a section drop to a date', () => {
    expect(sectionDate('today', today)).toBe(today);
    expect(sectionDate('tomorrow', today)).toBe('2026-12-03');
    expect(sectionDate('overdue', today)).toBeNull();
  });
  it('builds Monday-first weeks and month grids', () => {
    expect(weekStart(today)).toBe('2026-11-30');
    const g = monthGrid(today);
    expect(g[0]).toBe('2026-11-30');
    expect(g.length % 7).toBe(0);
    expect(g).toContain('2026-12-31');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('labels days in pt-BR', () => {
    expect(dayLabel(today, today)).toBe('hoje');
    expect(dayLabel(today, '2026-12-03')).toBe('amanhã');
    expect(dayLabel(today, '2026-12-05')).toBe('sáb, 5 dez');
    expect(dayLabel(today, '2027-01-20')).toBe('20 jan 2027');
    expect(quickDates(today).map((q) => q.date)).toEqual(['2026-12-02', '2026-12-03', '2026-12-07']);
  });
  it('reads reminder times as local time, 09:00 by default', () => {
    expect(new Date(remindAt('2026-12-02 14:30')).getHours()).toBe(14);
    expect(new Date(remindAt('2026-12-02')).getHours()).toBe(9);
  });
  it('renders inline titles without raw HTML', () => {
    expect(inlineTitle('<b>x</b> **y** [[A/B|c]]')).toBe('&lt;b&gt;x&lt;/b&gt; <strong>y</strong> <span class="dl">c</span>');
  });
});
