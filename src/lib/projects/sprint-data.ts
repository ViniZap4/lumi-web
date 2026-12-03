// One sprint's data for the views: `sprint.status` (burndown, lanes),
// its frontmatter (`capacity`, `goal`, `name`) and its cards
// (`board.read` joined with `issue.list`). Lazy chunk only.

import { getNoteContent } from '../api.ts';
import { readBoard, sprintStatus, type Issue, type SprintStatus } from './api.ts';
import { planCards, type PlanCard } from './plan.ts';
import { noteIDOf } from './store.svelte.ts';

export interface SprintData {
  path: string;
  noteID: string;
  name: string;
  status: SprintStatus;
  capacity: number | null;
  goal?: string;
  cards: PlanCard[];
}

export function sprintName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
}

export async function loadSprint(vaultID: string, path: string, issues: readonly Issue[], signal?: AbortSignal): Promise<SprintData | null> {
  const id = noteIDOf(path);
  if (!id) return null;
  const [status, content, board] = await Promise.all([
    sprintStatus(vaultID, id, signal),
    getNoteContent(vaultID, id, signal).catch(() => null),
    readBoard(vaultID, id, signal).catch(() => null),
  ]);
  const fm = (content as { frontmatter?: Record<string, unknown> } | null)?.frontmatter ?? {};
  const cap = Number(fm.capacity);
  return {
    path,
    noteID: id,
    name: typeof fm.name === 'string' ? fm.name : sprintName(path),
    status,
    capacity: Number.isFinite(cap) && cap > 0 ? cap : null,
    goal: typeof status.goal === 'string' ? status.goal : typeof fm.goal === 'string' ? fm.goal : undefined,
    cards: board ? planCards(board, path, issues) : [],
  };
}
