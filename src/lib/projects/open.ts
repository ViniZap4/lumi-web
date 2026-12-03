// Which project `Space P …` opens (projects v2, owner 2026-12-03: a
// project opens like a normal file). The project of the note in the
// active pane wins; else the only project of the book; else the one used
// last on this device; else the caller shows a quick picker.
//
// Lazy chunk: the shell imports it on the first Space P.

import { listProjects, ProjectOpError, type ProjectSummary } from './api.ts';
import { projectOfNote } from './store.svelte.ts';

export type ProjectPick =
  | { path: string }
  | { choices: { path: string; title: string; key?: string }[] }
  | { error: string };

const LAST = 'lumi.project.last:';

export function lastProject(vaultID: string): string | null {
  try {
    return localStorage.getItem(LAST + vaultID);
  } catch {
    return null;
  }
}

/** Pure choice over a known project list (unit-tested). */
export function choose(projects: readonly ProjectSummary[], want: string | null, notePath: string, last: string | null): ProjectPick {
  if (!projects.length) return { error: 'Nenhum projeto neste livro (Space n p cria um).' };
  const has = (p: string | null | undefined): p is string => !!p && projects.some((x) => x.path === p);
  if (has(want)) return { path: want };
  // A project note itself, or a note inside a project folder.
  const own = /(^|\/)project\.md$/.test(notePath) && has(notePath) ? notePath : projectOfNote(projects, notePath);
  if (has(own)) return { path: own };
  if (projects.length === 1) return { path: projects[0].path };
  const choices = projects.map((p) => ({ path: p.path, title: p.title ?? p.path.replace(/\/?project\.md$/, ''), key: p.key }));
  // The last used one first in the picker.
  if (has(last)) choices.sort((a, b) => (a.path === last ? -1 : b.path === last ? 1 : 0));
  return { choices };
}

export async function pickProject(vaultID: string, want: string | null, notePath: string, _list?: unknown): Promise<ProjectPick> {
  try {
    const projects = await listProjects(vaultID);
    return choose(projects, want, notePath, lastProject(vaultID));
  } catch (e) {
    return { error: e instanceof ProjectOpError ? e.message : 'Não foi possível ler os projetos.' };
  }
}
