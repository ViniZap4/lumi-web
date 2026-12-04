// Pure helpers of the Tarefas tab (SPEC-PROJECTS §2.1): localized messages
// for the registry validation, and row edits.

import { DEFAULT_TASK_STATUSES, type TaskStatus } from '../../lib/ops/status.ts';
import { validateTaskStatuses } from '../../lib/ops/status-validate.ts';
import tb from '../../lib/i18n/catalog/bookSettings.ts';
import { fmt } from '../../lib/i18n/core.svelte.ts';

/** Status type labels (getters over the catalog: they follow the language). */
export const TYPE_LABEL: Record<string, string> = {
  get TODO() { return tb.tasks.types.TODO; },
  get IN_PROGRESS() { return tb.tasks.types.IN_PROGRESS; },
  get DONE() { return tb.tasks.types.DONE; },
  get CANCELLED() { return tb.tasks.types.CANCELLED; },
  get NON_TASK() { return tb.tasks.types.NON_TASK; },
};

/** The validation message in the UI language ('' when valid). */
export function registryError(list: readonly TaskStatus[]): string {
  const e = validateTaskStatuses(list);
  if (!e) return '';
  const m = tb.tasks.errors;
  if (e.startsWith('task_statuses needs')) return m.count;
  if (e.startsWith('each symbol')) return m.oneChar;
  if (e.startsWith('invalid symbol')) return fmt(m.invalidSymbol, { sym: e.slice(15) });
  if (e.startsWith('duplicate symbol')) return fmt(m.duplicate, { sym: e.slice(17) });
  if (e.startsWith('unknown type')) return m.unknownType;
  if (e.startsWith('a name')) return m.nameLength;
  if (e.startsWith('invalid icon')) return m.invalidIcon;
  if (e.startsWith('invalid tone')) return m.invalidTone;
  if (e.startsWith('next')) return fmt(m.next, { sym: e.split(' ')[1] });
  if (e.startsWith('the space')) return m.space;
  if (e.startsWith('the x')) return m.x;
  return e;
}

export function cloneDefaults(): TaskStatus[] {
  return DEFAULT_TASK_STATUSES.map((s) => ({ ...s }));
}

/** A fresh row: the first symbol not in use from a small pool. */
export function newRow(list: readonly TaskStatus[]): TaskStatus {
  const used = new Set(list.map((s) => s.symbol));
  const sym = [...'abdefghjkmnoqrstuvwyz0123456789#%&+=~'].find((c) => !used.has(c)) ?? '@';
  return { symbol: sym, name: tb.tasks.newName, type: 'TODO', next: 'x', icon: 'circle', tone: 'muted' };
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
