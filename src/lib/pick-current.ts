// Where a list of values opens, and what choosing a value changes (A-106):
// the cursor stands on the current value, or on no row when there is none, so
// Enter, Enter never writes something nobody chose.

import type { IssueRegistry } from './ops/projects2-parse.ts';
import type { Row } from './projects2/types.ts';

/** The row the cursor opens on; -1: none. A row with an empty id is "none". */
export function startAt(items: readonly { id: string }[], current: string | null | undefined): number {
  return items.findIndex((x) => x.id === (current ?? ''));
}

/** A pointer that lies still while a list opens under it chooses nothing. */
export const moved = (e: PointerEvent): boolean => e.movementX !== 0 || e.movementY !== 0;

export type PickField = 'status' | 'type' | 'parent' | 'cycle' | 'release';

/** An issue's value as the lists have it ('' when it has none). */
export function pickId(r: Row, field: PickField, reg: Pick<IssueRegistry, 'status' | 'type'>, rows: readonly Row[]): string {
  if (field === 'status' || field === 'type') return reg[field](r[field])?.id ?? '';
  const v = r[field] ?? '';
  if (field !== 'parent' || !v) return v;
  const up = rows.find((x) => x.key === v || x.path === v);
  return up ? up.key || up.path : v;
}

/** The value all these issues have; null when they differ or have none. */
export function commonPick(rs: readonly Row[], field: PickField, reg: Pick<IssueRegistry, 'status' | 'type'>, rows: readonly Row[]): string | null {
  const ids = new Set(rs.map((r) => pickId(r, field, reg, rows)));
  return ids.size === 1 ? [...ids][0]! : null;
}

/** The issues a list was opened for, as they are now: others may have changed
 *  them, and one they took away is not written any more. Never others. */
export function asNow(opened: readonly Row[], rows: readonly Row[]): Row[] {
  return opened.flatMap((r) => rows.find((x) => x.path === r.path) ?? []);
}

/** The issues that choosing `id` changes. */
export function changedBy(rs: readonly Row[], field: PickField, id: string, reg: Pick<IssueRegistry, 'status' | 'type'>, rows: readonly Row[]): Row[] {
  return rs.filter((r) => pickId(r, field, reg, rows) !== id);
}
