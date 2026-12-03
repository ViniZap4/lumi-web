// The project note view's tabs and their keys (projects v2 §1, §3).
// Pure: the view, the legend and the tests share it.

import type { LegendItem } from '../legend.ts';

export type ProjectTab = 'home' | 'backlog' | 'sprint' | 'roadmap' | 'issues' | 'reports';

/** Tab order = the 1–6 keys; `key` = the Space P letter. */
export const PROJECT_TABS: readonly { id: ProjectTab; label: string; key: string }[] = [
  { id: 'home', label: 'Projeto', key: 'p' },
  { id: 'backlog', label: 'Backlog', key: 'b' },
  { id: 'sprint', label: 'Sprint', key: 's' },
  { id: 'roadmap', label: 'Roadmap', key: 'r' },
  { id: 'issues', label: 'Issues', key: 'i' },
  { id: 'reports', label: 'Relatórios', key: 'g' },
];

export function tabIndex(t: string | null | undefined): number {
  const i = PROJECT_TABS.findIndex((x) => x.id === t);
  return i < 0 ? 0 : i;
}

const COMMON: LegendItem[] = [
  { keys: 'x', label: 'concluir' },
  { keys: 'dd', label: 'arquivar' },
  { keys: 'u', label: 'desfazer' },
  { keys: '.', label: 'repetir' },
  { keys: '1–6', label: 'aba' },
  { keys: '7–9…', label: 'contagem' },
  { keys: ']v [v', label: 'próx/ant aba' },
];

const PER_TAB: Record<ProjectTab, LegendItem[]> = {
  home: [
    { keys: 'j k', label: 'linhas' },
    { keys: '⏎', label: 'abrir' },
    { keys: 'v', label: 'ao lado' },
    { keys: 'gg G', label: 'início/fim' },
  ],
  backlog: [
    { keys: 'j k', label: 'cartões' },
    { keys: '⏎', label: 'abrir issue' },
    { keys: 'V', label: 'selecionar' },
    { keys: 'p P', label: 'planejar (atual/próximo)' },
    { keys: 'a', label: 'nova issue' },
    { keys: '/', label: 'filtrar' },
  ],
  sprint: [
    { keys: 'j k', label: 'cartões' },
    { keys: '⏎', label: 'abrir issue' },
    { keys: 'v', label: 'ao lado' },
    { keys: ':sprint close', label: 'fechar' },
  ],
  roadmap: [
    { keys: 'J K', label: 'linhas' },
    { keys: 'h l', label: 'mover (dia)' },
    { keys: 'H L', label: 'fim' },
    { keys: '+ -', label: 'zoom' },
    { keys: 't', label: 'hoje' },
    { keys: '⏎', label: 'abrir' },
  ],
  issues: [
    { keys: 'h j k l', label: 'célula' },
    { keys: 'e ⏎', label: 'editar' },
    { keys: 's S', label: 'ordenar' },
    { keys: 'gr', label: 'agrupar' },
    { keys: '/', label: 'filtrar' },
    { keys: 'a', label: 'nova' },
  ],
  reports: [
    { keys: 'h l', label: 'gráfico' },
    { keys: 't', label: 'tabela' },
  ],
};

/** The legend line (and the `?` card) of a tab. */
export function tabKeys(t: ProjectTab): LegendItem[] {
  return [...PER_TAB[t], ...COMMON, { keys: '?', label: 'teclas' }];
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
