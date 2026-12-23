// "Organizar por data" on a canvas: which blocks may move, and how to take
// it back (SPEC-DATES §3.5 lays them out; `canvas.layout` timeline).
import { nodeDates, primaryDate } from '../ops/dates.ts';
import type { CanvasNode, TextNode } from './canvas.ts';
import { contains } from './canvas-view.ts';

export interface Move {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
}

/** The blocks with a date, among `among` or all: `ids` may move; `held` are
 *  in a group and stay in it. A block without a date is in neither. */
export function datedNodes(nodes: readonly CanvasNode[], among: readonly string[] = []): { ids: string[]; held: number } {
  const groups = nodes.filter((n) => n.type === 'group');
  const only = among.length ? new Set(among) : null;
  const ids: string[] = [];
  let held = 0;
  for (const n of nodes) {
    if (n.type !== 'text' || (only && !only.has(n.id)) || !primaryDate(nodeDates((n as TextNode).text))) continue;
    if (groups.some((g) => contains(g, n))) held++;
    else ids.push(n.id);
  }
  return { ids, held };
}

type Placed = { id: string; x: number; y: number };

export function movesOf(before: readonly Placed[], after: readonly Placed[]): Move[] {
  const now = new Map(after.map((n) => [n.id, n]));
  return before.flatMap((b) => {
    const a = now.get(b.id);
    return a && (a.x !== b.x || a.y !== b.y) ? [{ id: b.id, from: { x: b.x, y: b.y }, to: { x: a.x, y: a.y } }] : [];
  });
}

/** What puts the blocks back: only those still where the arranging put them.
 *  `kept`: somebody moved them since, or deleted them. */
export function takeBack(moves: readonly Move[], nodes: readonly Placed[]): { patch: Record<string, { x: number; y: number }>; kept: number } {
  const now = new Map(nodes.map((n) => [n.id, n]));
  const back = moves.filter((m) => now.get(m.id)?.x === m.to.x && now.get(m.id)?.y === m.to.y);
  return { patch: Object.fromEntries(back.map((m) => [m.id, m.from])), kept: moves.length - back.length };
}
