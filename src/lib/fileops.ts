// Explorer file operations the shell needs: where a moved note lands and what a
// new note is made of. What the prompt's text means: fileops-plan.ts (lazy).

import { normalizePath } from './notetree.ts';
import { newBoardBody, type KanbanFormat } from './kanban/board-text.ts';
import type { FolderStyleEntry } from './kindstyle.ts';
import t from './i18n/catalog/explorer.ts';

/** What a create makes besides a plain note. */
export type NewNoteKind = 'canvas' | 'kanban';

/** New path of a note when folder `from` becomes `to`. */
export function movedPath(notePath: string, from: string, to: string): string | null {
  const p = normalizePath(notePath);
  if (!p.startsWith(from + '/')) return null;
  return to + p.slice(from.length);
}

/** Whether a folder move / delete of `from` touches any `explorer.folders`
 *  entry (SPEC-CORES-TIPOS §7.4). The rewrite itself lives in
 *  folder-styles.ts (lazy): the shell only asks this. */
export function folderStylesTouched(list: readonly FolderStyleEntry[], from: string): boolean {
  const f = normalizePath(from);
  return !!f && list.some((e) => e.path === f || e.path.startsWith(f + '/'));
}

/** Title for a pasted copy that does not collide with `taken` titles. */
export function copyTitle(title: string, taken: ReadonlySet<string>): string {
  const base = `${title} ${t.copySuffix}`;
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const name = `${base} ${i}`;
    if (!taken.has(name)) return name;
  }
  return `${base} ${Date.now()}`;
}

/**
 * Body of POST /notes for a new note. A canvas with no template sends NO
 * body, so the server's empty canvas applies (EMPTY_CANVAS, the same
 * multi-line layout everywhere); a blank template is never sent as ''.
 * A board is a markdown note: the server writes `kanban-plugin: board`
 * into the frontmatter (the body never carries a frontmatter block) and
 * the body starts with the default lanes.
 */
export function noteCreateInput(
  title: string,
  body: string,
  kind?: NewNoteKind,
  format: KanbanFormat = 'board',
): { title: string; body?: string; kind?: 'canvas'; frontmatter?: { 'kanban-plugin': KanbanFormat } } {
  if (kind === 'canvas') return body.trim() ? { title, body, kind } : { title, kind };
  if (kind === 'kanban') return { title, body: body.trim() ? body : newBoardBody(), frontmatter: { 'kanban-plugin': format } };
  return { title, body };
}
