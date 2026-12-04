// @vitest-environment jsdom
// English rendering of the dates and projects surfaces (i18n): the
// agenda's day labels and sections, the calendar keys, the date picker,
// the project tabs, legends and computed labels. pt-BR stays the default.
import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { setLocale } from '../../lib/i18n/core.svelte.ts';
import { dayLabel, monthTitle, quickDates, sections, weekHeader } from '../../lib/dates/when.ts';
import { calKeys } from '../../lib/dates/calendar-keys.ts';
import { PROJECT_TABS, tabKeys } from '../../lib/projects/tabs.ts';
import { healthLabel, stateLabel, shortDate } from '../../lib/projects/charts.ts';
import { ISSUE_FIELDS } from '../../lib/projects/issue-fields.ts';
import { validate } from '../../lib/projects/forms.ts';
import DatePicker from './DatePicker.svelte';

let cmp: ReturnType<typeof mount> | null = null;

afterEach(async () => {
  if (cmp) unmount(cmp);
  cmp = null;
  document.body.innerHTML = '';
  await setLocale('pt-BR');
});

const today = '2026-12-02';

describe('dates in English', () => {
  it('day labels, sections, month titles and the week header', async () => {
    expect(dayLabel(today, '2026-12-05')).toBe('sáb, 5 dez');
    await setLocale('en');
    expect(dayLabel(today, today)).toBe('today');
    expect(dayLabel(today, '2026-12-03')).toBe('tomorrow');
    expect(dayLabel(today, '2026-12-05')).toBe('Sat, Dec 5');
    expect(dayLabel(today, '2027-01-20')).toBe('Jan 20, 2027');
    expect(monthTitle('2026-12-01')).toBe('December 2026');
    expect(sections().map((s) => s.label)).toEqual(['Overdue', 'Today', 'Tomorrow', 'Next 7 days', 'Later', 'No date']);
    expect(weekHeader()[0]).toBe('Mon');
    expect(quickDates(today).map((q) => q.label)).toEqual(['Today', 'Tomorrow', 'Next week']);
    expect(calKeys().find((k) => k.keys === 'x')?.label).toBe('complete');
  });

  it('the date picker renders its copy in English', async () => {
    await setLocale('en');
    const target = document.createElement('div');
    document.body.appendChild(target);
    cmp = mount(DatePicker, { target, props: { value: null, today, onpick: () => {}, onclose: () => {} } });
    flushSync();
    const text = target.textContent ?? '';
    expect(text).toContain('Reschedule');
    expect(text).toContain('Next week');
    expect(text).toContain('No date');
    expect(text).toContain('Apply');
    expect(text).toContain('Cancel');
  });
});

describe('projects in English', () => {
  it('tabs, legends, states and fields', async () => {
    expect(PROJECT_TABS[0].label).toBe('Projeto');
    await setLocale('en');
    expect(PROJECT_TABS.map((t) => t.label)).toEqual(['Project', 'Backlog', 'Sprint', 'Roadmap', 'Issues', 'Reports']);
    expect(tabKeys('backlog').find((k) => k.keys === 'a')?.label).toBe('new issue');
    expect(healthLabel('at_risk')).toBe('At risk');
    expect(stateLabel('atrasado')).toBe('Late');
    expect(shortDate('2026-12-03')).toBe('12/03');
    expect(ISSUE_FIELDS.find((f) => f.id === 'assignee')?.label).toBe('Assignee');
    expect(validate('issue', {}).title).toBe('Give the issue a title.');
  });
});
