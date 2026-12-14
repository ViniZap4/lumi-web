// What `Space P …` opens from every shell context, by the book's
// `projects.model` (SPEC-NAVEGACAO-PROJETOS §2). The palette's leader
// entries call `openProject(tab, o)` (views/vault/palette-commands.ts); the
// workspace routes it through here (p2open.routeProject). Model 1 keeps the
// v1 sheet's tabs; model 2 reads them as the six views (`Space P b` is
// Ciclo, D1) and `Space P p` as the project picker. Pure; the shell's
// `Space P` keymap cases run the palette entries through it.

import { fromTab } from './views.ts';

export interface ProjectOpen {
  view?: string;
  scope?: 'all';
  pick?: true;
  plan?: true;
  split?: 'vertical';
}

export function projectOpen(view: string, o: { plan?: boolean; split?: boolean; scope?: 'all' }, model: 1 | 2): ProjectOpen {
  const split: ProjectOpen = o.split ? { split: 'vertical' } : {};
  if (o.scope === 'all') return { view: 'list', scope: 'all', ...split };
  if (model === 1) return { view, ...(o.plan ? { plan: true } : {}), ...split };
  // v2: "planejar" is the Lista; the project home is the picker.
  if (o.plan) return { view: 'list', ...split };
  if (view === 'home') return { pick: true, ...split };
  return { view: fromTab(view) ?? view, ...split };
}
