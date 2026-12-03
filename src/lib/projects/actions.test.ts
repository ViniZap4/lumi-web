// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { itemOf, planVerb, workflowStatuses } from './actions.ts';

const st = { open: 'A fazer', close: 'Feito' };
const ids = (p: string) => ({ 'P/backlog.md': 'b1', 'P/milestones/Beta.md': 'm1' })[p] ?? null;

describe('project vim verbs', () => {
  it('workflow statuses: first / last lane, else the defaults', () => {
    expect(workflowStatuses({ workflow: ['Novo', 'Em curso', 'Pronto'] })).toEqual({ open: 'Novo', close: 'Pronto' });
    expect(workflowStatuses(null)).toEqual(st);
  });

  it('x on an issue closes / reopens through issue.set status', () => {
    expect(planVerb('toggle', { kind: 'issue', path: 'P/notas/APP-1 A.md', done: false, label: 'APP-1' }, st, ids)).toEqual({ op: 'issue.set', args: { issue: 'P/notas/APP-1 A.md', field: 'status', value: 'Feito' } });
    expect(planVerb('toggle', { kind: 'issue', path: 'x.md', done: true, label: 'x' }, st, ids)?.args).toMatchObject({ value: 'A fazer' });
    expect(planVerb('archive', { kind: 'issue', path: 'x.md', done: false, label: 'x' }, st, ids)?.args).toMatchObject({ value: 'arquivado' });
  });

  it('plain cards toggle / archive on their board; milestones get a status', () => {
    const card = { kind: 'card' as const, board: 'P/backlog.md', addr: { id: 'b9' }, done: false, label: 'c' };
    expect(planVerb('toggle', card, st, ids)).toEqual({ op: 'card.toggle', note: 'b1', args: { card: { id: 'b9' }, checked: true } });
    expect(planVerb('archive', card, st, ids)).toEqual({ op: 'card.archive', note: 'b1', args: { card: { id: 'b9' } } });
    expect(planVerb('toggle', { kind: 'milestone', path: 'P/milestones/Beta.md', done: false, label: 'Beta' }, st, ids)).toEqual({ op: 'note.meta.set', note: 'm1', args: { set: { status: 'concluído' } } });
    expect(planVerb('toggle', { ...card, board: 'gone.md' }, st, ids)).toBeNull();
  });

  it('reads the row under the cursor from its data attributes', () => {
    const tr = document.createElement('tr');
    tr.dataset.item = 'card';
    tr.dataset.board = 'P/backlog.md';
    tr.dataset.addr = '{"id":"b9"}';
    tr.dataset.done = 'true';
    const td = document.createElement('td');
    tr.appendChild(td);
    expect(itemOf(td)).toMatchObject({ kind: 'card', board: 'P/backlog.md', addr: { id: 'b9' }, done: true });
    tr.dataset.item = 'nope';
    expect(itemOf(td)).toBeNull();
  });
});
