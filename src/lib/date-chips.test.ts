// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { chipDatesHTML, chipOf, refreshDateChips, shortDayLabel } from './date-chips.ts';
import { renderMarkdown } from './markdown.ts';

const T = '2026-12-10';

describe('date chips (SPEC-DATES)', () => {
  it('labels near days relatively and others short', () => {
    expect(shortDayLabel('2026-12-10', T)).toBe('hoje');
    expect(shortDayLabel('2026-12-11', T)).toBe('amanhã');
    expect(shortDayLabel('2026-12-15', T)).toBe('15 dez');
    expect(shortDayLabel('2027-01-04', T)).toBe('4 jan 2027');
  });

  it('tones by state', () => {
    expect(chipOf({ field: 'due', value: '2026-12-01' }, true, T)).toMatchObject({ state: 'overdue', kind: 'overdue' });
    expect(chipOf({ field: 'due', value: T }, true, T)?.state).toBe('today');
    expect(chipOf({ field: 'done', value: '2026-12-08' }, true, T)?.state).toBe('done');
    expect(chipOf({ field: 'due', value: '2026-12-01' }, false, T)?.state).toBe('done');
    expect(chipOf({ field: 'remind', value: '2026-12-03 18:00' }, true, T)?.label).toBe('3 dez 18:00');
    expect(chipOf({ field: 'recurrence', value: 'every week' }, true, T)?.label).toBe('toda semana');
    expect(chipOf({ field: 'recurrence', value: 'every 2 days when done' }, true, T)?.label).toBe('a cada 2 dias após concluir');
    expect(chipOf({ field: 'recurrence', value: 'every monday, friday' }, true, T)?.label).toBe('seg, sex');
    expect(chipOf({ field: 'priority', value: 'p1' }, true, T)).toBeNull();
  });

  it('wraps tokens in text, never in code or links; keeps entities', () => {
    const h = chipDatesHTML('a &amp; b 📅 2026-12-15 <code>📅 2026-12-15</code> ✅ 2026-12-08', true, true, T);
    expect(h).toContain('a &amp; b <span class="md-date md-date-k-calendar md-date-s-plain md-due"');
    expect(h).toContain('<code>📅 2026-12-15</code>');
    expect(h).toContain('md-date-k-done md-date-s-done');
  });

  it('renders chips in tasks and paragraphs; done tasks muted; rollover relabels', () => {
    const d = document.createElement('div');
    d.innerHTML = renderMarkdown('- [ ] a 🛫 2026-11-30 📅 2999-12-11\n- [x] b 📅 2001-01-01 ✅ 2001-01-01\n\nReunião (@2026-12-03 18:00)\n');
    const chips = [...d.querySelectorAll<HTMLElement>('.md-date')];
    expect(chips.map((c) => c.dataset.field)).toEqual(['start', 'due', 'due', 'done', 'remind']);
    expect(chips[2].classList.contains('md-date-s-done')).toBe(true);
    expect(chips[1].dataset.raw).toBe('📅 2999-12-11');
    refreshDateChips(d, '2999-12-11');
    expect(chips[1].textContent).toBe('hoje');
  });
});
