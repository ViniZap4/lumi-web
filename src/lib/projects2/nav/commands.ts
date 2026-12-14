// The project view's palette entries (SPEC-NAVEGACAO-PROJETOS §8): the bar
// keeps only the views and + Nova; Regras, Nota (source) and Adotar live
// here and on `:regras`, `Space v s` / `:nota`, `:adotar`.

import type { PaletteCommand } from '../../palette.ts';
import t from '../../i18n/catalog/projects2.ts';

export function projectCommands(o: { rules?: () => void; note?: () => void; adopt?: () => void }): PaletteCommand[] {
  const out: PaletteCommand[] = [];
  if (o.rules) out.push({ id: 'project.rules', title: t.cmd.rules, keys: ':regras', group: 'regras rules fluxo flow wip projeto', run: o.rules });
  if (o.note) out.push({ id: 'project.note', title: t.cmd.note, keys: '␣vs :nota', leader: 'vs', group: 'nota note fonte source markdown projeto', run: o.note });
  if (o.adopt) out.push({ id: 'project.adopt', title: t.cmd.adopt, keys: ':adotar', group: 'adotar adopt nota issue existente', run: o.adopt });
  return out;
}
