// Display names of task statuses in the active language (i18n). The
// registry (lib/ops/status.ts, ported from lumi-spec and vector-tested)
// keeps its pt-BR default names as data; a status whose name is still
// the default one for its symbol is shown translated, a book's own name
// is shown as written.

import { DEFAULT_TASK_STATUSES } from './ops/status.ts';
import t from './i18n/catalog/tasks.ts';

const DEFAULT_NAME = new Map(DEFAULT_TASK_STATUSES.map((s) => [s.symbol, s.name]));

/** The name to show for a registry entry. */
export function statusName(s: { symbol: string; name: string }): string {
  if (DEFAULT_NAME.get(s.symbol) !== s.name) return s.name;
  return (t.statusNames as Record<string, string>)[s.symbol] ?? s.name;
}

/** A modifier's name (`!` `?` `*`); `lower` for inline use ("· importante"). */
export function modifierName(symbol: string, lower = false): string {
  return ((lower ? t.modifiersLower : t.modifiers) as Record<string, string>)[symbol] ?? symbol;
}
