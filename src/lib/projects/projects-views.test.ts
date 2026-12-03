import { describe, expect, it } from 'vitest';
import { actualUpTo, burnUp, capacityState, columnPath, daysBetween, addDaysISO, idealLine, niceTicks, todayIndex, velocityAverage, healthLabel, fmtEst } from './charts.ts';
import { cardTitle, issueOfCard, planCards, plannableSprints, sprintPlanArgs, sumEst, type BoardRead } from './plan.ts';
import { argsOf, suggestKey, validate } from './forms.ts';
import { dailyBlock, doneBlock, fillMarker, formatDate, renderCeremony, defaultTemplates } from './ceremonies.ts';
import type { Issue } from './api.ts';

const pts = [
  { date: '2026-11-30', remaining: 8 },
  { date: '2026-12-01', remaining: 8 },
  { date: '2026-12-02', remaining: 6 },
  { date: '2026-12-03', remaining: 5 },
  { date: '2026-12-04', remaining: 5 },
];

describe('charts', () => {
  it('ideal line runs from the first scope to 0', () => {
    expect(idealLine(pts)).toEqual([8, 6, 4, 2, 0]);
    expect(idealLine([])).toEqual([]);
    expect(idealLine([pts[0]])).toEqual([8]);
  });
  it('actuals stop at today; today index', () => {
    expect(actualUpTo(pts, '2026-12-02').map((p) => p.remaining)).toEqual([8, 8, 6]);
    expect(todayIndex(pts, '2026-12-03')).toBe(3);
    expect(todayIndex(pts, '2026-11-01')).toBe(-1);
    expect(todayIndex(pts, '2027-01-01')).toBe(5);
  });
  it('burn-up: scope from ➕, done = scope − remaining', () => {
    const up = burnUp(pts, [{ est: 5 }, { est: 3 }, { est: 2, created: '2026-12-02' }]);
    expect(up[0]).toEqual({ date: '2026-11-30', scope: 8, done: 0 });
    expect(up[2]).toEqual({ date: '2026-12-02', scope: 10, done: 4 });
  });
  it('velocity average and capacity', () => {
    expect(velocityAverage([5, 8, 6])).toBe(6.33);
    expect(velocityAverage([])).toBe(0);
    expect(capacityState(9, 10).state).toBe('near');
    expect(capacityState(11, 10).state).toBe('over');
    expect(capacityState(4, 10)).toEqual({ state: 'ok', ratio: 0.4 });
    expect(capacityState(4, null).state).toBe('none');
  });
  it('ticks, dates, paths, labels', () => {
    expect(niceTicks(8)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(daysBetween('2026-11-30', '2026-12-06')).toBe(6);
    expect(addDaysISO('2026-12-31', 1)).toBe('2027-01-01');
    expect(columnPath(0, 0, 10, 0)).toBe('');
    expect(columnPath(0, 10, 10, 20)).toMatch(/^M0 30 L0 14 Q0 10 4 10/);
    expect(healthLabel('at_risk')).toBe('Em risco');
    expect(fmtEst(2.5)).toBe('2,5');
  });
});

const issues: Issue[] = [
  { path: 'P/notas/APP-9 Exportar PDF.md', key: 'APP-9', title: 'Exportar PDF', done: false, est: 5 },
  { path: 'P/notas/APP-3 Perfil.md', key: 'APP-3', title: 'Perfil', done: false, est: 3, assignee: 'ana' },
];
const board: BoardRead = {
  lanes: [
    {
      title: 'Ideias',
      cards: [
        { addr: { h: 'a1', i: 0, lane: 'Ideias' }, text: '[APP-9 Exportar PDF](<notas/APP-9 Exportar PDF.md>) ^b9' },
        { addr: { h: 'a2', i: 1, lane: 'Ideias' }, text: 'Tema escuro [est:: 2]', meta: { est: 2 } },
        { addr: { h: 'a3', i: 2, lane: 'Ideias' }, text: 'Sem estimativa' },
      ],
    },
    { title: 'Pronto', cards: [{ addr: { h: 'b1', i: 0, lane: 'Pronto' }, text: '[[APP-3 Perfil]]', checked: true }] },
  ],
};

describe('plan mode', () => {
  it('joins cards with issues and estimates', () => {
    const cs = planCards(board, 'P/backlog.md', issues);
    expect(cs.map((c) => [c.title, c.est, c.estKnown])).toEqual([
      ['APP-9 Exportar PDF', 5, true],
      ['Tema escuro', 2, true],
      ['Sem estimativa', 1, false],
      ['APP-3 Perfil', 3, true],
    ]);
    expect(cs[3].done).toBe(true);
    expect(sumEst(cs)).toBe(11);
  });
  it('issue links resolve relative to the board (sprints folder)', () => {
    expect(issueOfCard('[x](<../notas/APP-3 Perfil.md>)', 'P/sprints/S1.md', issues)?.key).toBe('APP-3');
    expect(issueOfCard('[x](https://e.com) [[APP-9 Exportar PDF]]', 'P/backlog.md', issues)?.key).toBe('APP-9');
    expect(issueOfCard('nada', 'P/backlog.md', issues)).toBeNull();
  });
  it('selection → sprint.plan args in board order', () => {
    const cs = planCards(board, 'P/backlog.md', issues);
    const sel = new Set([cs[2].key, cs[0].key]);
    expect(sprintPlanArgs(cs, sel, 'P/sprints/S2.md', 'P/backlog.md')).toEqual({
      sprint: 'P/sprints/S2.md',
      backlog: 'P/backlog.md',
      cards: [{ h: 'a1', i: 0, lane: 'Ideias' }, { h: 'a3', i: 2, lane: 'Ideias' }],
    });
  });
  it('plannable sprints: current first, closed never', () => {
    const s = plannableSprints(
      [
        { path: 'a', status: 'closed', start: '2026-11-01' },
        { path: 'c', status: 'active', start: '2026-12-14' },
        { path: 'b', status: 'active', start: '2026-11-30' },
      ],
      'b',
      '2026-12-03',
    );
    expect(s.map((x) => x.path)).toEqual(['b', 'c']);
  });
  it('card titles drop links and tokens', () => {
    expect(cardTitle('[A](<x.md>) faz [est:: 2] ✅ 2026-12-01 ^id9')).toBe('A faz');
  });
});

describe('create forms', () => {
  it('validates with the planners rules', () => {
    expect(validate('project', { name: 'X', key: 'lv3', path: 'p' }).key).toBeTruthy();
    expect(validate('project', { name: 'X', key: 'LV3', path: '../p' }).path).toBeTruthy();
    expect(validate('project', { name: 'X', key: 'LV3', path: 'p', cadence: '2w' })).toEqual({});
    expect(validate('sprint', { start: '2026-12-10', end: '2026-12-01' }).end).toBeTruthy();
    expect(validate('sprint', { capacity: 'x' }).capacity).toBeTruthy();
    expect(validate('issue', {}).title).toBeTruthy();
    expect(validate('issue', { title: 'a', est: '2,5', due: '03/12' }).due).toBeTruthy();
    expect(validate('epic', { name: 'E', start: '2026-12-10', target: '2026-12-01' }).target).toBeTruthy();
    expect(validate('epic', { name: 'E', color: 'red; x' }).color).toBeTruthy();
  });
  it('builds op args without empty fields', () => {
    expect(argsOf('issue', { title: ' Exportar ', est: '2,5', labels: '#ui, sync,', assignee: '@ana' }, 'P')).toEqual({ project: 'P', title: 'Exportar', est: 2.5, assignee: 'ana', labels: ['ui', 'sync'] });
    expect(argsOf('project', { name: 'Lumi App', key: 'LA', path: '/Projetos/Lumi App/', cadence: '2w' }, '')).toEqual({ path: 'Projetos/Lumi App', key: 'LA', name: 'Lumi App', cadence: '2w' });
    expect(argsOf('sprint', { capacity: '18' }, 'P')).toEqual({ project: 'P', capacity: 18 });
  });
  it('suggests keys', () => {
    expect(suggestKey('Lumi App')).toBe('LA');
    expect(suggestKey('Site')).toBe('SITE');
    expect(suggestKey('ação')).toBe('ACAO');
    expect(suggestKey('2026 plano')).toBe('P2P');
  });
});

describe('ceremonies', () => {
  it('renders the placeholders it fills, once', () => {
    expect(renderCeremony('{{date:DD/MM/YYYY}} {{project}} {{sprint}} {{title}} {{nope}} {{date}}', { date: '2026-12-03', project: 'App', sprint: 'S2', title: '{{date}}' })).toBe('03/12/2026 App S2 {{date}} {{nope}} 2026-12-03');
    expect(formatDate('2026-12-03', 'D [de] MMMM')).toBe('3 de dezembro');
  });
  it('daily groups by responsável with ontem/hoje/bloqueios', () => {
    const xs: Issue[] = [
      { path: 'P/notas/APP-1 A.md', key: 'APP-1', title: 'A', done: true, est: 1, assignee: 'ana' },
      { path: 'P/notas/APP-2 B.md', key: 'APP-2', title: 'B', done: false, est: 2, assignee: 'ana', due: '2026-12-01', lane: 'Fazendo' },
      { path: 'P/notas/APP-3 C.md', key: 'APP-3', title: 'C', done: false, est: 2 },
    ];
    const b = dailyBlock('P/Daily/2026-12-03.md', xs, '2026-12-03');
    expect(b).toContain('## @ana\n\n### Ontem\n\n- [x] [APP-1 A](<../notas/APP-1 A.md>)');
    expect(b).toContain('- [ ] [APP-2 B](<../notas/APP-2 B.md>) · Fazendo');
    expect(b).toContain('- [!] [APP-2 B](<../notas/APP-2 B.md>) · prazo 2026-12-01');
    expect(b.indexOf('Sem responsável')).toBeGreaterThan(b.indexOf('@ana'));
    expect(dailyBlock('x.md', xs, '2026-12-03', new Set(), 'wiki')).toContain('[[APP-1 A]]');
  });
  it('review lists done issues and fills its marker', () => {
    const t = fillMarker(defaultTemplates()['Modelos/Projeto/Revisão.md'], 'lumi:sprint-done', doneBlock('P/Revisões/S2 Revisão.md', [{ path: 'P/notas/APP-1 A.md', key: 'APP-1', title: 'A', done: true, est: 3 }]));
    expect(t).toContain('- [x] [APP-1 A](<../notas/APP-1 A.md>) · 3\n\nTotal entregue: 3');
    expect(t).toContain('## O que foi bem');
    expect(fillMarker('x', 'm', 'B')).toBe('x\n\nB\n');
  });
});
