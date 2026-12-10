// A frontmatter patch accumulated against a note's current values (port
// of go/ops projects2_ops.go `patch`): a key whose new value equals the
// current one is not written (idempotent).

import { goCompare, isRecord } from './core.ts';
import type { MetaPatch } from './meta.ts';

/** Go's json.Marshal equality (map keys sorted). */
export function sameMetaValue(a: unknown, b: unknown): boolean {
  return stableJSON(a) === stableJSON(b);
}

function stableJSON(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stableJSON).join(',') + ']';
  if (isRecord(v)) {
    return '{' + Object.keys(v).sort(goCompare).map((k) => JSON.stringify(k) + ':' + stableJSON(v[k])).join(',') + '}';
  }
  return JSON.stringify(v ?? null);
}

export class Patch {
  readonly set: Record<string, unknown> = {};
  readonly unset = new Set<string>();
  constructor(readonly cur: Record<string, unknown>) {}

  /** Writes k (null removes it). */
  put(k: string, v: unknown): void {
    delete this.set[k];
    this.unset.delete(k);
    const has = Object.prototype.hasOwnProperty.call(this.cur, k);
    if (v == null) {
      if (has) this.unset.add(k);
      return;
    }
    if (has && sameMetaValue(this.cur[k], v)) return;
    this.set[k] = v;
  }

  /** The value k will have after the patch. */
  get(k: string): { v: unknown; ok: boolean } {
    if (Object.prototype.hasOwnProperty.call(this.set, k)) return { v: this.set[k], ok: true };
    if (this.unset.has(k)) return { v: null, ok: false };
    return { v: this.cur[k], ok: Object.prototype.hasOwnProperty.call(this.cur, k) };
  }

  empty(): boolean {
    return Object.keys(this.set).length === 0 && this.unset.size === 0;
  }

  meta(): MetaPatch {
    const m: MetaPatch = {};
    if (Object.keys(this.set).length) m.set = { ...this.set };
    if (this.unset.size) m.unset = [...this.unset].sort(goCompare);
    return m;
  }
}

/** closed_at follows the category: stamped on entering a closed one. */
export function closedAtPatch(pt: Patch, cat: string, today: string): void {
  if (cat === 'done' || cat === 'canceled') {
    const g = pt.get('closed_at');
    if (!g.ok || typeof g.v !== 'string' || g.v === '') pt.put('closed_at', today);
    return;
  }
  pt.put('closed_at', null);
}
