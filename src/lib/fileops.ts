// Explorer file operations, as pure plans (yazi grammar, Apple parity).
//
// The server has no folder objects: a folder exists because a note
// path lives under it, and POST /notes always creates `<slug>.md` at
// the book root (in a folder, `note.create` names the final path). So:
//   - `a name`        → create note "name" in the current folder
//                       (one request, at its final path)
//   - `a a/b/name`    → same, in a/b under the current folder (made on
//                       the fly: the server mkdir -p's)
//   - `a dir/`        → a folder: kept client-side (virtual) until a
//                       note lands in it
//   - `r name`        → rename the title
//   - `r dir/name`    → move (relative to the note's folder; leading
//                       `/` = from the book root, `..` climbs) + retitle
//   - `r dir/`        → move, keep the title
//   - `r file.md`     → set the file name explicitly
//   - `a name.canvas` → create a JSON Canvas (POST kind:"canvas")
//   - "Novo quadro" / `Space n k` → the same prompt in board mode: a
//                       markdown note with `kanban-plugin: board`
//                       frontmatter and three empty lanes
// Canvases have no title of their own (title = file name), so every
// canvas rename is a move that keeps the `.canvas` extension.
// Paths are validated with the server's canonical-form rules (no dot
// segments, no backslashes, bounded) so errors show before a request.

import { baseName, dirOf, normalizePath } from './notetree.ts';
import { newBoardBody, type KanbanFormat } from './kanban/board-text.ts';
import type { FolderStyleEntry } from './kindstyle.ts';
import { fmt } from './i18n/core.svelte.ts';
import t from './i18n/catalog/explorer.ts';

export const MAX_PATH_BYTES = 512;

export type CreatePlan =
  | { kind: 'folder'; path: string }
  | { kind: 'note'; title: string; folder: string; noteKind?: NewNoteKind }
  | { kind: 'error'; message: string };

/** What a create makes besides a plain note. */
export type NewNoteKind = 'canvas' | 'kanban';

export type RenamePlan =
  | { kind: 'note'; title?: string; path?: string }
  | { kind: 'none' }
  | { kind: 'error'; message: string };

export type FolderRenamePlan =
  | { kind: 'folder'; from: string; to: string }
  | { kind: 'none' }
  | { kind: 'error'; message: string };

/**
 * Resolve `input` against `base` (a folder path, '' = root): `/x` is
 * from the root, `..` climbs (clamped at the root), `.`/empty segments
 * vanish. Returns the normalised path (no leading/trailing slash).
 */
export function resolvePath(base: string, input: string): string {
  const abs = input.startsWith('/');
  const parts = abs ? [] : base.split('/').filter(Boolean);
  for (const seg of input.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

/** Server canonical-form check for a folder or note path. */
export function pathError(path: string): string | null {
  if (!path) return t.path.empty;
  if (new TextEncoder().encode(path).length > MAX_PATH_BYTES) return t.path.tooLong;
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return t.path.control;
  for (const seg of path.split('/')) {
    if (seg.startsWith('.')) return fmt(t.path.dot, { seg });
    if (seg.trim() !== seg) return fmt(t.path.spaces, { seg });
  }
  return null;
}

/** File stem used as a note title. */
export function stem(path: string): string {
  return baseName(path).replace(/\.(md|canvas)$/i, '');
}

export function planCreate(dir: string, raw: string, board = false): CreatePlan {
  const input = raw.trim();
  if (!input || input === '/') return { kind: 'error', message: t.path.typeName };
  const isFolder = input.endsWith('/');
  const rel = resolvePath(dir, input);
  if (!rel) return { kind: 'error', message: t.path.isRoot };
  const err = pathError(rel);
  if (err) return { kind: 'error', message: err };
  if (isFolder) return { kind: 'folder', path: rel };
  const title = stem(rel).trim();
  if (!title) return { kind: 'error', message: t.path.noteName };
  if (/\.canvas$/i.test(rel)) {
    if (board) return { kind: 'error', message: t.path.boardCanvas };
    return { kind: 'note', title, folder: dirOf(rel), noteKind: 'canvas' };
  }
  return board ? { kind: 'note', title, folder: dirOf(rel), noteKind: 'kanban' } : { kind: 'note', title, folder: dirOf(rel) };
}

/** Rename/move a note. `notePath` is its current path, `title` its
 *  current title. */
export function planRename(notePath: string, title: string, raw: string): RenamePlan {
  const input = raw.trim();
  if (!input) return { kind: 'error', message: t.path.typeNewName };
  const current = normalizePath(notePath);
  const dir = dirOf(current);
  if (/\.canvas$/i.test(current)) return planCanvasRename(current, input);
  if (!input.includes('/')) {
    if (/\.md$/i.test(input)) {
      const path = dir ? `${dir}/${input}` : input;
      const err = pathError(path);
      if (err) return { kind: 'error', message: err };
      return path === current ? { kind: 'none' } : { kind: 'note', path };
    }
    return input === title ? { kind: 'none' } : { kind: 'note', title: input };
  }
  const isFolder = input.endsWith('/');
  const rel = resolvePath(dir, input);
  const folder = isFolder ? rel : dirOf(rel);
  const last = isFolder ? '' : baseName(rel);
  const file = /\.md$/i.test(last) ? last : baseName(current);
  const path = folder ? `${folder}/${file}` : file;
  const err = pathError(path);
  if (err) return { kind: 'error', message: err };
  const plan: { kind: 'note'; title?: string; path?: string } = { kind: 'note' };
  if (path !== current) plan.path = path;
  if (last && !/\.md$/i.test(last) && last !== title) plan.title = last;
  return plan.path || plan.title ? plan : { kind: 'none' };
}

/** A canvas rename is always a move to `<name>.canvas` (the server
 *  rejects title PATCHes on canvases and kind changes on moves). */
function planCanvasRename(current: string, input: string): RenamePlan {
  if (/\.md$/i.test(input)) return { kind: 'error', message: t.path.canvasExt };
  const dir = dirOf(current);
  const isFolder = input.endsWith('/');
  const rel = input.includes('/') ? resolvePath(dir, input) : dir ? `${dir}/${input}` : input;
  const folder = isFolder ? rel : dirOf(rel);
  const last = isFolder ? '' : baseName(rel);
  const file = !last ? baseName(current) : /\.canvas$/i.test(last) ? last : `${last}.canvas`;
  const path = folder ? `${folder}/${file}` : file;
  const err = pathError(path);
  if (err) return { kind: 'error', message: err };
  return path === current ? { kind: 'none' } : { kind: 'note', path };
}

/** Rename/move a folder (every note under it moves). */
export function planFolderRename(folderPath: string, raw: string): FolderRenamePlan {
  const input = raw.trim().replace(/\/+$/, '');
  if (!input) return { kind: 'error', message: t.path.typeFolderName };
  const parent = dirOf(folderPath);
  const to = input.includes('/') ? resolvePath(parent, input) : parent ? `${parent}/${input}` : input;
  if (!to) return { kind: 'error', message: t.path.isRoot };
  const err = pathError(to);
  if (err) return { kind: 'error', message: err };
  if (to === folderPath) return { kind: 'none' };
  if (to.startsWith(folderPath + '/')) return { kind: 'error', message: t.path.folderInside };
  return { kind: 'folder', from: folderPath, to };
}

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
