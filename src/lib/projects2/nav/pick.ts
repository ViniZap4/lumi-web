// What a key writes on: the picked issues, or the one the person chose.
// The selection is a set of issues, never two ends: a write or somebody
// else moves rows, and what lies between the ends then is somebody else's.

/** Commands that write: a held key (`KeyboardEvent.repeat`) never runs them. */
export const WRITES: ReadonlySet<string> = new Set([
  'board.card.move', 'project.item.toggle', 'project.item.delete', 'card.advance', 'task.cancel', 'issue.parent',
  'project.date.shift', 'project.filter.save', 'cycle.plan', 'cycle.start', 'cycle.close', 'history.undo', 'history.redo',
]);

const isRow = (id: string): boolean => !id.startsWith('h:');

/** A cursor movement while selecting: the rows from the anchor to the cursor.
 *  An anchor that left hands over to the far end of what is still picked. */
export function pickRange(stops: readonly string[], anchor: string, cur: string, picked: ReadonlySet<string>): { anchor: string; picked: ReadonlySet<string> } | null {
  const b = stops.indexOf(cur);
  if (b < 0) return null;
  let a = stops.indexOf(anchor);
  if (a < 0) {
    const at = stops.flatMap((x, i) => (picked.has(x) ? [i] : []));
    const lo = at[0] ?? b;
    const hi = at[at.length - 1] ?? b;
    a = Math.abs(lo - b) >= Math.abs(hi - b) ? lo : hi;
  }
  return { anchor: stops[a]!, picked: new Set(stops.slice(Math.min(a, b), Math.max(a, b) + 1).filter(isRow)) };
}

/** The issue under the cursor left the view: the row that takes its place
 *  (`next`), or the one before when it was the last (`prev`). */
export function takesPlace(was: readonly string[], cur: string, ids: readonly string[]): { id: string; from: 'next' | 'prev' } | null {
  const at = was.indexOf(cur);
  const here = new Set(ids.filter(isRow));
  for (let i = at + 1; i < was.length; i++) if (here.has(was[i]!)) return { id: was[i]!, from: 'next' };
  for (let i = at - 1; i >= 0; i--) if (here.has(was[i]!)) return { id: was[i]!, from: 'prev' };
  const id = ids.find(isRow);
  return id ? { id, from: 'next' } : null;
}
