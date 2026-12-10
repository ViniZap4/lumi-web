import { describe, it, expect } from 'vitest';
import { cardView, chipIcon, dueLabel, dueTone, initials, withTitle, withRest, subtasks, toggleSubtask, addSubtask } from './card-view.ts';
import { runOp } from '../ops/run.ts';
import { liveCardAddr } from '../ops/board.ts';
import { kanbanOpCall } from './kanban-edits.ts';

const TODAY = '2026-12-02';

describe('card view (chips from the planner tokens)', () => {
  it('lifts every token of the owner board out of the title', () => {
    const v = cardView('Desenhar a tela de login @{2026-12-10} #p1 #design @vinizap [est:: 3]', false, TODAY);
    expect(v.title).toBe('Desenhar a tela de login');
    expect(v.chips.map((c) => [c.kind, c.label])).toEqual([
      ['due', '10 dez'],
      ['priority', 'P1'],
      ['tag', 'design'],
      ['est', '3 pts'],
      ['assignee', 'VI'],
    ]);
    expect(v.tokens).toEqual(['@{2026-12-10}', '#p1', '#design', '@vinizap', '[est:: 3]']);
  });

  it('joins the time to the due chip and hides created/done stamps', () => {
    const v = cardView('Pesquisa com usuários @{2026-12-03} @@{14:00} #p2\nEntrevistar 5 pessoas', false, TODAY);
    expect(v.title).toBe('Pesquisa com usuários');
    expect(v.rest).toBe('Entrevistar 5 pessoas');
    expect(v.chips[0]).toMatchObject({ kind: 'due', label: 'amanhã · 14:00', tone: 'soon' });
    const d = cardView('Corrigir o bug do split #bug #p2 ➕ 2026-11-28', false, TODAY);
    expect(d.title).toBe('Corrigir o bug do split');
    expect(d.meta.created).toBe('2026-11-28');
    expect(d.chips.some((c) => c.label.includes('2026'))).toBe(false);
    expect(cardView('Configurar o servidor ✅ 2026-11-30', true, TODAY).title).toBe('Configurar o servidor');
  });

  it('keeps links and code spans intact', () => {
    expect(cardView('Doc #docs [[Texto e citações#Tabelas]]', false, TODAY).title).toBe('Doc [[Texto e citações#Tabelas]]');
    expect(cardView('Use `#notatag` here', false, TODAY).title).toBe('Use `#notatag` here');
    expect(cardView('Mail a@b.com', false, TODAY).chips).toEqual([]);
  });

  it('hides a ^id and keeps it out of the title tokens', () => {
    const v = cardView('Card #x ^abc-1', false, TODAY);
    expect(v.title).toBe('Card');
    expect(v.tokens).toEqual(['#x']);
  });

  it('due labels and tones', () => {
    expect(dueLabel(TODAY, TODAY)).toBe('hoje');
    expect(dueLabel(TODAY, '2026-12-03')).toBe('amanhã');
    expect(dueLabel(TODAY, '2026-12-01')).toBe('ontem');
    expect(dueLabel(TODAY, '2027-01-05')).toBe('5 jan 2027');
    expect(dueTone(TODAY, '2026-11-30', false)).toBe('overdue');
    expect(dueTone(TODAY, '2026-11-30', true)).toBe('done');
    expect(dueTone(TODAY, '2026-12-04', false)).toBe('soon');
    expect(dueTone(TODAY, '2026-12-05', false)).toBe(null);
    expect(initials('ana.souza')).toBe('AS');
  });

  it('a title edit keeps the tokens; the planner writes a minimal edit', () => {
    const text = '## A\n\n- [ ] Velho título @{2026-12-10} #p1\n\tdetalhe\n';
    const v = cardView('Velho título @{2026-12-10} #p1\ndetalhe', false, TODAY);
    const next = withTitle(v, 'Novo título');
    expect(next).toBe('Novo título @{2026-12-10} #p1\ndetalhe');
    const r = runOp('card.edit', text, { card: liveCardAddr(text, 0, 0), text: next }, { kind: 'board' });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.out.edits).toHaveLength(1);
  });

  it('subtasks toggle one character and append', () => {
    const rest = 'Entrevistar 5 pessoas\n- [ ] montar roteiro\n- [x] agendar';
    expect(subtasks(rest)).toEqual([
      { line: 1, checked: false, text: 'montar roteiro' },
      { line: 2, checked: true, text: 'agendar' },
    ]);
    expect(toggleSubtask(rest, 1)).toBe('Entrevistar 5 pessoas\n- [x] montar roteiro\n- [x] agendar');
    expect(addSubtask('', 'nova')).toBe('- [ ] nova');
    expect(withRest('Título\nvelho', '')).toBe('Título');
    expect(withRest('Título', 'a\nb')).toBe('Título\na\nb');
  });
});

describe('detail panel ops (kanban-edits adapter)', () => {
  it('setMeta and archive plan through card.setMeta / card.archive', async () => {
    const { planKanban } = await import('./kanban-edits.ts');
    const { parseKanban } = await import('./kanban.ts');
    const { applyTextEdits } = await import('../text-diff.ts');
    const text = '## A\n\n- [ ] Tarefa #p2\n- [ ] Outra\n\n## B\n\n';
    const b = parseKanban(text);
    const e1 = planKanban(b, { type: 'setMeta', lane: 0, card: 0, set: { due: '2026-12-10', priority: 'p1' }, tags: { add: ['ui'] } });
    expect(applyTextEdits(text, e1)).toBe('## A\n\n- [ ] Tarefa #p1 @{2026-12-10} #ui\n- [ ] Outra\n\n## B\n\n');
    const e2 = planKanban(b, { type: 'setMeta', lane: 0, card: 0, set: { priority: null } });
    expect(applyTextEdits(text, e2)).toBe('## A\n\n- [ ] Tarefa\n- [ ] Outra\n\n## B\n\n');
    const e3 = planKanban(b, { type: 'archiveCard', lane: 0, card: 1 });
    expect(applyTextEdits(text, e3)).toContain('## Archive\n\n- [ ] Outra\n');
  });
});

describe('card view: SPEC-DATES tokens', () => {
  it('lifts reminders, recurrence and scheduled dates into chips', () => {
    const v = cardView('Backup @{2026-12-04} (@2026-12-04 08:30) 🔁 every week ⏳ 2026-12-03 🔼', false, '2026-12-02');
    expect(v.title).toBe('Backup');
    const kinds = v.chips.map((c) => c.kind);
    expect(kinds).toEqual(['due', 'scheduled', 'remind', 'recur', 'priority']);
    expect(v.chips.find((c) => c.kind === 'remind')!.label).toBe('08:30');
    expect(v.chips.find((c) => c.kind === 'recur')!.label).toBe('toda semana');
    expect(v.dates.recurrence).toBe('every week');
    expect(v.chips.map((c) => chipIcon(c))).toEqual(['calendar', 'scheduled', 'bell', 'repeat', null]);
    expect(v.chips.every((c) => !/\p{Extended_Pictographic}/u.test(c.label))).toBe(true);
    // a title edit keeps every token
    expect(withTitle(v, 'Backup do NAS')).toBe('Backup do NAS @{2026-12-04} (@2026-12-04 08:30) 🔁 every week ⏳ 2026-12-03 🔼');
  });
  it('plans date.set through the board adapter', () => {
    const text = '## A\n\n- [ ] x @{2026-12-04}\n';
    const call = kanbanOpCall(text, { type: 'setDate', lane: 0, card: 0, field: 'recurrence', value: 'every day' });
    expect(call?.op).toBe('date.set');
    const r = runOp('date.set', text, call!.args, { kind: 'board' });
    expect(r.ok && r.out.edits[0].insert).toBe(' 🔁 every day');
  });
});

describe('card next task (E16)', () => {
  const ty = (s: string) => (s === 'x' ? 'DONE' : s === '-' ? 'CANCELLED' : s === '/' ? 'IN_PROGRESS' : 'TODO');
  it('finds the first open task and sets one character', async () => {
    const { nextSubtask, setSubtaskSymbol } = await import('./card-view.ts');
    const rest = '\t- [x] a\n\t- [-] b\n\t- [ ] c\n\t- [ ] d';
    expect(nextSubtask(rest, ty)).toEqual({ line: 2, sym: ' ' });
    expect(setSubtaskSymbol(rest, 2, '/')).toBe('\t- [x] a\n\t- [-] b\n\t- [/] c\n\t- [ ] d');
    expect(nextSubtask('\t- [x] a', ty)).toBeNull();
    expect(nextSubtask('', ty)).toBeNull();
  });
});
