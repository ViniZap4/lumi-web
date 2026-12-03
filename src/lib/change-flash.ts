// Live updates flash gently (motion v2, "collaborator changes flash"):
// which rows of a re-read list changed since the last read. Pure; the
// views mark those rows for one soft pulse (off under Reduce Motion).

/** Keys whose signature changed or appeared (never on the first read). */
export function changedKeys(prev: ReadonlyMap<string, string> | null, next: ReadonlyMap<string, string>): Set<string> {
  const out = new Set<string>();
  if (!prev) return out;
  for (const [k, sig] of next) if (prev.get(k) !== sig) out.add(k);
  return out;
}

/** A tracker: feed it each read, get the keys to flash. */
export class ChangeFlash {
  private prev: Map<string, string> | null = null;

  next<T>(items: readonly T[], key: (t: T) => string, sig: (t: T) => string): Set<string> {
    const m = new Map(items.map((t) => [key(t), sig(t)]));
    const out = changedKeys(this.prev, m);
    this.prev = m;
    return out;
  }
}
