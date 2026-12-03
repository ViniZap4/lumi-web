import { describe, expect, it } from 'vitest';
import type { Issue } from './api.ts';
import { issueOfCard, resolveRel, withIssueTokens, nonIssueCards, issueKey } from './board-issues.ts';
import { fieldText, parseFieldInput, ISSUE_FIELDS, issueKeyOf, projectOfIssue, projectOfBoard } from './issue-fields.ts';
import { PROJECT_TABS, parseProjectEx, tabIndex, tabKeys } from './tabs.ts';
import { choose } from './open.ts';

const P = 'Projetos/Lumi App';
const iss = (n: number, title: string, x: Partial<Issue> = {}): Issue => ({ path: `${P}/notas/APP-${n} ${title}.md`, key: `APP-${n}`, title, done: false, est: 1, ...x });
const issues = new Map([iss(5, 'Notificações', { due: '2026-12-09', assignee: 'bruno', est: 3 }), iss(7, 'Busca por tags', { labels: ['busca'], priority: 'p2' })].map((i) => [i.path, i]));

describe('project boards: cards are issues', () => {
  it('resolves relative links from the board', () => {
    expect(resolveRel(`${P}/sprints/S2.md`, '<../notas/APP-5 Notificações.md>')).toBe(`${P}/notas/APP-5 Notificações.md`);
    expect(resolveRel(`${P}/backlog.md`, 'notas/APP-7%20Busca%20por%20tags.md')).toBe(`${P}/notas/APP-7 Busca por tags.md`);
    expect(resolveRel('a.md', 'https://x.y')).toBe('');
  });

  it('finds the issue of a card by markdown link or wikilink', () => {
    expect(issueOfCard('[APP-5 Notificações](<../notas/APP-5 Notificações.md>) ^s5', `${P}/sprints/S2.md`, issues)?.key).toBe('APP-5');
    expect(issueOfCard('[[APP-7 Busca por tags]] #x', `${P}/backlog.md`, issues)?.key).toBe('APP-7');
    expect(issueOfCard('Tema de alto contraste [est:: 2]', `${P}/backlog.md`, issues)).toBeNull();
  });

  it('card chips: the issue fills what the card lacks, inline tokens win, ^id stays last', () => {
    const i5 = issues.get(`${P}/notas/APP-5 Notificações.md`)!;
    expect(withIssueTokens('[APP-5](<x.md>) ^s5', i5)).toBe('[APP-5](<x.md>) @{2026-12-09} @bruno [est:: 3] ^s5');
    expect(withIssueTokens('[APP-5](<x.md>) @{2026-12-01} [est:: 8]', i5)).toBe('[APP-5](<x.md>) @{2026-12-01} [est:: 8] @bruno');
    expect(withIssueTokens('x\nmore', null)).toBe('x\nmore');
    const i7 = issues.get(`${P}/notas/APP-7 Busca por tags.md`)!;
    expect(withIssueTokens('[[APP-7 Busca por tags]]', i7)).toBe('[[APP-7 Busca por tags]] #p2 #busca');
    expect(issueKey({ path: `${P}/notas/APP-9 X.md`, title: 'X', done: false, est: 1 })).toBe('APP-9');
  });

  it('legacy cards are the ones to convert', () => {
    const cards = [{ text: '[APP-5](<../notas/APP-5 Notificações.md>)' }, { text: 'Tema escuro' }];
    expect(nonIssueCards(cards, `${P}/sprints/S2.md`, issues)).toEqual([{ text: 'Tema escuro' }]);
  });

  it('knows project boards and issue projects', () => {
    const list = [{ path: `${P}/project.md` }];
    expect(projectOfBoard(`${P}/backlog.md`, list)).toEqual({ project: `${P}/project.md`, kind: 'backlog' });
    expect(projectOfBoard(`${P}/sprints/S2.md`, list)).toEqual({ project: `${P}/project.md`, kind: 'sprint' });
    expect(projectOfBoard('Outro/backlog.md', list)).toBeNull();
    expect(projectOfIssue(`${P}/notas/APP-5 x.md`, list)).toBe(`${P}/project.md`);
    expect(issueKeyOf(`${P}/notas/APP-5 Notificações.md`)).toBe('APP-5');
  });
});

describe('issue properties header', () => {
  const f = (id: string) => ISSUE_FIELDS.find((x) => x.id === id)!;
  it('parses edits into issue.set values', () => {
    expect(parseFieldInput(f('est'), '2,5')).toEqual({ value: 2.5 });
    expect(parseFieldInput(f('est'), 'x')).toHaveProperty('error');
    expect(parseFieldInput(f('due'), '2026-12-09')).toEqual({ value: '2026-12-09' });
    expect(parseFieldInput(f('due'), '9/12')).toHaveProperty('error');
    expect(parseFieldInput(f('labels'), '#ui, sync,')).toEqual({ value: ['ui', 'sync'] });
    expect(parseFieldInput(f('assignee'), '@ana')).toEqual({ value: 'ana' });
    expect(parseFieldInput(f('status'), '  ')).toEqual({ value: null });
    expect(fieldText(f('labels'), ['a', 'b'])).toBe('a, b');
  });
});

describe('project view tabs', () => {
  it('six tabs in key order, ex commands', () => {
    expect(PROJECT_TABS.map((t) => t.key).join('')).toBe('pbsrig');
    expect(tabIndex('roadmap')).toBe(3);
    expect(tabIndex('nope')).toBe(0);
    expect(tabKeys('issues').some((k) => k.keys === 's S')).toBe(true);
    expect(parseProjectEx(':sprint close')).toEqual({ kind: 'sprint-close' });
    expect(parseProjectEx('issue new Login social')).toEqual({ kind: 'issue', title: 'Login social' });
    expect(parseProjectEx('roadmap meses')).toEqual({ kind: 'roadmap-zoom', zoom: 'months' });
    expect(parseProjectEx('plan')).toEqual({ kind: 'tab', tab: 'backlog', plan: true });
    expect(parseProjectEx('zen')).toBeNull();
  });

  it('Space P picks the project of the pane, the only one, else a picker (last first)', () => {
    const a = { path: 'A/project.md', title: 'A', key: 'A' };
    const b = { path: 'B/project.md', title: 'B' };
    expect(choose([], null, '', null)).toHaveProperty('error');
    expect(choose([a], null, 'x.md', null)).toEqual({ path: 'A/project.md' });
    expect(choose([a, b], null, 'B/notas/B-1.md', null)).toEqual({ path: 'B/project.md' });
    expect(choose([a, b], 'A/project.md', 'B/x.md', null)).toEqual({ path: 'A/project.md' });
    const r = choose([a, b], null, 'x.md', 'B/project.md');
    expect('choices' in r && r.choices.map((c) => c.path)).toEqual(['B/project.md', 'A/project.md']);
  });
});
