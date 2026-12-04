// The project note view's tabs and their keys (projects v2 §1, §3).
// Pure: the view, the legend and the tests share it.

import type { LegendItem } from '../legend.ts';
import tp from '../i18n/catalog/projects.ts';

export type ProjectTab = 'home' | 'backlog' | 'sprint' | 'roadmap' | 'issues' | 'reports';

/** Tab order = the 1–6 keys; `key` = the Space P letter. */
export const PROJECT_TABS: readonly { id: ProjectTab; readonly label: string; key: string }[] = [
  { id: 'home', get label() { return tp.tabs.home; }, key: 'p' },
  { id: 'backlog', get label() { return tp.tabs.backlog; }, key: 'b' },
  { id: 'sprint', get label() { return tp.tabs.sprint; }, key: 's' },
  { id: 'roadmap', get label() { return tp.tabs.roadmap; }, key: 'r' },
  { id: 'issues', get label() { return tp.tabs.issues; }, key: 'i' },
  { id: 'reports', get label() { return tp.tabs.reports; }, key: 'g' },
];

export function tabIndex(t: string | null | undefined): number {
  const i = PROJECT_TABS.findIndex((x) => x.id === t);
  return i < 0 ? 0 : i;
}

function common(): LegendItem[] {
  const k = tp.keys;
  return [
    { keys: 'x', label: k.complete },
    { keys: 'dd', label: k.archive },
    { keys: 'u', label: k.undo },
    { keys: '.', label: k.repeat },
    { keys: '1–6', label: k.tab },
    { keys: '7–9…', label: k.count },
    { keys: ']v [v', label: k.nextPrevTab },
  ];
}

function perTab(t: ProjectTab): LegendItem[] {
  const k = tp.keys;
  switch (t) {
    case 'home':
      return [
        { keys: 'j k', label: k.rows },
        { keys: '⏎', label: k.open },
        { keys: 'v', label: k.beside },
        { keys: 'gg G', label: k.topBottom },
      ];
    case 'backlog':
      return [
        { keys: 'j k', label: k.cards },
        { keys: '⏎', label: k.openIssue },
        { keys: 'V', label: k.select },
        { keys: 'p P', label: k.plan },
        { keys: 'a', label: k.newIssue },
        { keys: '/', label: k.filter },
      ];
    case 'sprint':
      return [
        { keys: 'j k', label: k.cards },
        { keys: '⏎', label: k.openIssue },
        { keys: 'v', label: k.beside },
        { keys: ':sprint close', label: k.close },
      ];
    case 'roadmap':
      return [
        { keys: 'J K', label: k.rows },
        { keys: 'h l', label: k.moveDay },
        { keys: 'H L', label: k.end },
        { keys: '+ -', label: k.zoom },
        { keys: 't', label: k.today },
        { keys: '⏎', label: k.open },
      ];
    case 'issues':
      return [
        { keys: 'h j k l', label: k.cell },
        { keys: 'e ⏎', label: k.edit },
        { keys: 's S', label: k.sort },
        { keys: 'gr', label: k.group },
        { keys: '/', label: k.filter },
        { keys: 'a', label: k.new },
      ];
    case 'reports':
      return [
        { keys: 'h l', label: k.chart },
        { keys: 't', label: k.table },
      ];
  }
}

/** The legend line (and the `?` card) of a tab. */
export function tabKeys(t: ProjectTab): LegendItem[] {
  return [...perTab(t), ...common(), { keys: '?', label: tp.keys.keys }];
}

export type ProjectEx =
  | { kind: 'tab'; tab: ProjectTab; plan?: boolean }
  | { kind: 'issue'; title: string }
  | { kind: 'sprint-new' }
  | { kind: 'sprint-close' }
  | { kind: 'roadmap-zoom'; zoom: 'weeks' | 'months' };

/** `:` commands of the project view; null = not ours (the shell runs it). */
export function parseProjectEx(line: string): ProjectEx | null {
  const s = line.trim().replace(/^:/, '').trim();
  let m: RegExpExecArray | null;
  if ((m = /^issue\s+(?:new|nova)(?:\s+(.*))?$/i.exec(s))) return { kind: 'issue', title: (m[1] ?? '').trim() };
  if (/^sprint\s+(close|fechar)$/i.test(s)) return { kind: 'sprint-close' };
  if (/^sprint\s+(new|novo)$/i.test(s)) return { kind: 'sprint-new' };
  if ((m = /^roadmap\s+(months|meses|weeks|semanas)$/i.exec(s))) return { kind: 'roadmap-zoom', zoom: /^(months|meses)$/i.test(m[1]) ? 'months' : 'weeks' };
  if (/^plan(ejar)?$/i.test(s)) return { kind: 'tab', tab: 'backlog', plan: true };
  return null;
}
