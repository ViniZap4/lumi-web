// Registry validation (go ValidateTaskStatuses, SPEC-PROJECTS §2.1). Its
// own module so the shared renderer chunk does not carry it: only the
// Tarefas settings tab and the tests import it.

import { STATUS_TYPES, StatusSet, parseCheckbox, type TaskStatus } from './status.ts';

const STATUS_TOKEN = /^[a-z0-9-]{1,32}$/;

/** Validates a registry before it is stored (go ValidateTaskStatuses).
 *  Returns "" when valid, else an English reason. */
export function validateTaskStatuses(list: readonly TaskStatus[]): string {
  if (!list.length || list.length > 64) return 'task_statuses needs 1 to 64 entries';
  const seen = new Set<string>();
  for (const s of list) {
    if ([...s.symbol].length !== 1) return 'each symbol is one character';
    if (!parseCheckbox('[' + s.symbol + ']', 0)) return 'invalid symbol ' + s.symbol;
    if (seen.has(s.symbol)) return 'duplicate symbol ' + s.symbol;
    seen.add(s.symbol);
    if (!(STATUS_TYPES as readonly string[]).includes(s.type)) return 'unknown type ' + s.type;
    const n = [...(s.name ?? '')].length;
    if (n === 0 || n > 40) return 'a name has 1 to 40 characters';
    if (s.icon && !STATUS_TOKEN.test(s.icon)) return 'invalid icon ' + s.icon;
    if (s.tone && !STATUS_TOKEN.test(s.tone)) return 'invalid tone ' + s.tone;
  }
  for (const s of list) if (!seen.has(s.next)) return 'next ' + s.next + ' is not a symbol of the registry';
  const set = new StatusSet(list);
  if (!set.known(' ') || set.of(' ').type !== 'TODO') return 'the space status must exist and be TODO';
  if (!set.known('x') || set.of('x').type !== 'DONE') return 'the x status must exist and be DONE';
  return '';
}

