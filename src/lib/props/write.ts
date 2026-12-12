// The write of one typed property (SPEC-PROPRIEDADES §4): one edit, one
// op, one undo unit. Pure: `planPropWrite` / `planPropRemove` say which op
// runs with which args (the route comes from `propRoute`, held to
// lumi-spec vectors/props `route`); the issue panel only runs the plan.

import { labelsDelta } from '../projects2/labels.ts';
import { asList, propCoerce, propRoute, propWriteValue, type PropDesc } from './types.ts';

/** The property a write is about (a row of the panel, or a key just added). */
export interface PropField {
  id: string;
  desc: PropDesc;
  /** The current value (null / undefined: the key is absent). */
  value: unknown;
  empty: boolean;
  /** The note is an issue and this is one of its built-in rows. */
  builtin: boolean;
}

/** Built-in fields `issue.set` cannot unset (`d d` refuses, §9). */
export const KEEP_FIELDS: ReadonlySet<string> = new Set(['type', 'status', 'projects']);

/** What one property write does. */
export type PropWrite =
  /** Nothing changes (same value, or clearing what is already empty). */
  | { kind: 'none' }
  /** `projects` cannot be emptied. */
  | { kind: 'need-one' }
  /** `d d` on a key that cannot be removed here. */
  | { kind: 'read-only' }
  | { kind: 'keep' }
  | { kind: 'issue.set'; field: string; value: unknown }
  | { kind: 'note.meta.set'; args: { set: Record<string, unknown> } | { unset: string[] } };

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The field goes through `issue.set` (a built-in field it takes). */
export function viaIssueSet(f: Pick<PropField, 'id' | 'builtin'>): boolean {
  return propRoute(f.id, f.builtin) === 'issue.set';
}

/** The inline text written to a key with no value and no type yet, typed
 *  as inference reads it (§9, `propCoerce`). */
export function typeNewValue(f: Pick<PropField, 'desc' | 'empty'>, raw: unknown): unknown {
  return f.empty && f.desc.source === 'default' && typeof raw === 'string' ? propCoerce(raw) : raw;
}

/** One editor result → the op that writes it. */
export function planPropWrite(f: PropField, raw: unknown): PropWrite {
  const viaIssue = viaIssueSet(f);
  const v = propWriteValue(f.desc, typeNewValue(f, raw), viaIssue);
  if (viaIssue) {
    if (f.id === 'labels' || f.id === 'projects') {
      const next = asList(v);
      if (f.id === 'projects' && !next.length) return { kind: 'need-one' };
      const d = labelsDelta(asList(f.value), next);
      if (!d.add.length && !d.remove.length) return { kind: 'none' };
      return { kind: 'issue.set', field: f.id, value: d };
    }
    if ((v == null && KEEP_FIELDS.has(f.id)) || same(v, f.value)) return { kind: 'none' };
    return { kind: 'issue.set', field: f.id, value: v };
  }
  if (same(v, f.value) || (v == null && f.empty)) return { kind: 'none' };
  return { kind: 'note.meta.set', args: v == null ? { unset: [f.id] } : { set: { [f.id]: v } } };
}

/** `d d` → the op that removes the property (unset). */
export function planPropRemove(f: PropField): PropWrite {
  if (f.desc.readonly) return { kind: 'read-only' };
  if (f.builtin && KEEP_FIELDS.has(f.id)) return { kind: 'keep' };
  if (f.empty && f.builtin) return { kind: 'none' };
  if (viaIssueSet(f)) return { kind: 'issue.set', field: f.id, value: null };
  return { kind: 'note.meta.set', args: { unset: [f.id] } };
}
