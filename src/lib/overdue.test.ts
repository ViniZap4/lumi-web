// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { dueOf, isOverdue, localDay, markOverdue } from './overdue.ts';
import { renderMarkdown } from './markdown.ts';
import { computeLivePreview } from './live-preview.ts';
import { cancelSymbol, planCancel } from './task-actions.ts';

const PAST = '2001-01-02';
const FUTURE = '2999-12-31';

describe('overdue (SPEC-QUADRO-VIVO §7)', () => {
  it('reads the first due token; due today is not overdue', () => {
    expect(dueOf('- [ ] a ⏳ 2020-01-01 📅 2021-02-03 📅 2022-01-01')?.date).toBe('2021-02-03');
    expect(dueOf('- [ ] a ⏳ 2020-01-01')).toBeNull();
    expect(isOverdue(localDay(), localDay())).toBe(false);
    expect(isOverdue(PAST)).toBe(true);
  });

  it('Reading: open tasks get a chip, overdue ones warning; done and cancelled never', () => {
    const html = renderMarkdown(`- [ ] late 📅 ${PAST}\n- [ ] soon 📅 ${FUTURE}\n- [x] done 📅 ${PAST}\n- [-] gone 📅 ${PAST}\n`);
    const d = document.createElement('div');
    d.innerHTML = html;
    const chips = [...d.querySelectorAll<HTMLElement>('.md-due')];
    expect(chips.map((c) => c.dataset.due)).toEqual([PAST, FUTURE]);
    expect(chips.map((c) => c.classList.contains('md-overdue'))).toEqual([true, false]);
    // The rollover pass re-marks by the given day.
    markOverdue(d, '2000-01-01');
    expect(d.querySelector('.md-overdue')).toBeNull();
  });

  it('a parent without a due date never borrows its subtask\'s', () => {
    const d = document.createElement('div');
    d.innerHTML = renderMarkdown(`- [ ] parent\n  - [ ] child 📅 ${PAST}\n`);
    expect(d.querySelectorAll('.md-due').length).toBe(1);
  });

  it('Live: a mark on the overdue token of an open task only', () => {
    const doc = `x\n\n- [ ] late 📅 ${PAST}\n- [x] done 📅 ${PAST}\n- [ ] ok 📅 ${FUTURE}\n`;
    const st = EditorState.create({ doc, selection: { anchor: 0 }, extensions: [markdown({ base: markdownLanguage })] });
    ensureSyntaxTree(st, st.doc.length, 5000);
    const marks = computeLivePreview(st).filter((s) => s.type === 'mark' && s.cls.includes('cm-lp-overdue'));
    expect(marks.map((m) => doc.slice((m as { from: number }).from, (m as { to: number }).to))).toEqual([`📅 ${PAST}`]);
  });
});

describe('task cancel (SPEC-QUADRO-VIVO §9.2)', () => {
  it('cancels to the first CANCELLED, reopens a cancelled task to the first TODO', () => {
    expect(cancelSymbol(' ', null)).toBe('-');
    expect(cancelSymbol('/', null)).toBe('-');
    expect(cancelSymbol('-', null)).toBe(' ');
  });
  it('plans a ranged change on the caret\'s task; off a task says so', () => {
    const text = 'intro\n- [ ] a\n';
    const r = planCancel(text, 9, { kind: 'markdown', today: '2026-12-10' });
    expect(typeof r).toBe('object');
    if (typeof r === 'object') {
      const out = r.edits.reduceRight((t, e) => t.slice(0, e.from) + e.insert + t.slice(e.to), text);
      expect(out.startsWith('intro\n- [-] a')).toBe(true);
      expect(r.cancelled).toBe(true);
    }
    expect(planCancel(text, 2, { kind: 'markdown', today: '2026-12-10' })).toBe('not_task');
  });
});
