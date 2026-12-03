// Pure helpers of the Tarefas tab (SPEC-PROJECTS §2.1): pt-BR messages
// for the registry validation, and row edits.

import { DEFAULT_TASK_STATUSES, type TaskStatus } from '../../lib/ops/status.ts';
import { validateTaskStatuses } from '../../lib/ops/status-validate.ts';

export const TYPE_LABEL: Record<string, string> = {
  TODO: 'A fazer',
  IN_PROGRESS: 'Em andamento',
  DONE: 'Feito',
  CANCELLED: 'Cancelado',
  NON_TASK: 'Não é tarefa',
};

/** The validation message in pt-BR ('' when valid). */
export function registryError(list: readonly TaskStatus[]): string {
  const e = validateTaskStatuses(list);
  if (!e) return '';
  if (e.startsWith('task_statuses needs')) return 'A lista precisa ter de 1 a 64 marcações.';
  if (e.startsWith('each symbol')) return 'Cada símbolo é um único caractere.';
  if (e.startsWith('invalid symbol')) return `Símbolo inválido: “${e.slice(15)}” (não pode ser quebra de linha, [ ou ]).`;
  if (e.startsWith('duplicate symbol')) return `Símbolo repetido: “${e.slice(17)}”.`;
  if (e.startsWith('unknown type')) return 'Tipo desconhecido.';
  if (e.startsWith('a name')) return 'Cada nome tem de 1 a 40 caracteres.';
  if (e.startsWith('invalid icon')) return 'Ícone inválido.';
  if (e.startsWith('invalid tone')) return 'Cor inválida.';
  if (e.startsWith('next')) return `O “próximo” de uma marcação precisa ser um símbolo da lista (${e.split(' ')[1]}).`;
  if (e.startsWith('the space')) return 'A marcação “espaço” ([ ]) precisa existir e ser do tipo A fazer.';
  if (e.startsWith('the x')) return 'A marcação “x” ([x]) precisa existir e ser do tipo Feito.';
  return e;
}

export function cloneDefaults(): TaskStatus[] {
  return DEFAULT_TASK_STATUSES.map((s) => ({ ...s }));
}

/** A fresh row: the first symbol not in use from a small pool. */
export function newRow(list: readonly TaskStatus[]): TaskStatus {
  const used = new Set(list.map((s) => s.symbol));
  const sym = [...'abdefghjkmnoqrstuvwyz0123456789#%&+=~'].find((c) => !used.has(c)) ?? '@';
  return { symbol: sym, name: 'Nova marcação', type: 'TODO', next: 'x', icon: 'circle', tone: 'muted' };
}

/** Moves row i by d (−1 up, +1 down). */
export function moveRow<T>(list: readonly T[], i: number, d: number): T[] {
  const j = i + d;
  if (j < 0 || j >= list.length) return [...list];
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/** Removing a row re-points `next` values that named it to `x`/space. */
export function removeRow(list: readonly TaskStatus[], i: number): TaskStatus[] {
  const gone = list[i]?.symbol;
  return list.filter((_, k) => k !== i).map((s) => (s.next === gone ? { ...s, next: s.type === 'DONE' || s.type === 'CANCELLED' ? ' ' : 'x' } : s));
}

/** Changing a symbol re-points the `next` values that named the old one. */
export function renameSymbol(list: readonly TaskStatus[], i: number, sym: string): TaskStatus[] {
  const old = list[i].symbol;
  return list.map((s, k) => {
    const r = k === i ? { ...s, symbol: sym } : { ...s };
    if (r.next === old) r.next = sym;
    return r;
  });
}

/** The visible label of a symbol (the space has no glyph). */
export const symLabel = (s: string) => (s === ' ' ? '␠' : s);
