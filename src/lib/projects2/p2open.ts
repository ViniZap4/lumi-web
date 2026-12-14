// `Space P v` and the overview toggle (SPEC-PROJECTS-V2 §3.2): which note is
// the book's overview (`lumi: project` with `scope: all`), and turning it on
// (`projects.overview`, book settings, `vault.manage`). Lazy chunk only.

import { books } from '../books.svelte.ts';
import { patchBookSettings } from '../dates/settings-api.ts';
import { loadBookModel } from './p2book.ts';
import { projectOpen } from './nav/leader.ts';
import { P2Error, readProjects } from './p2api.ts';
import type { ProjectNote } from './types.ts';
import t from '../i18n/catalog/projects2.ts';

export type OverviewPick = { path: string } | { error: string };

/** The overview note of the book, when it is enabled. */
export async function findOverview(vaultID: string): Promise<OverviewPick> {
  try {
    const m = await loadBookModel(vaultID);
    if (m.model !== 2) return { error: t.overview.notV2 };
    const ov = (await readProjects(vaultID)).find((p) => p.overview);
    return ov ? { path: ov.path } : { error: t.overview.off };
  } catch (e) {
    return { error: e instanceof P2Error ? e.message : t.err.failed };
  }
}

/** Turns the overview on; the note path once the server created it. */
export async function enableOverview(vaultID: string): Promise<{ path: string } | { error: string }> {
  const client = books.clientForVault(vaultID);
  if (!client) return { error: t.err.offline };
  try {
    await patchBookSettings(client, vaultID, { projects: { overview: true } } as never);
    await loadBookModel(vaultID, true);
    const ov = (await readProjects(vaultID)).find((p: ProjectNote) => p.overview);
    return ov ? { path: ov.path } : { error: t.overview.failed };
  } catch {
    return { error: t.overview.failed };
  }
}

/** `Space P …` routing by the book's model (nav/leader.ts): the tab to open,
 *  v1's plan mode, the overview note for `Space P v`. */
export async function routeProject(vaultID: string, view: string, o: { plan?: boolean; split?: boolean; scope?: 'all' }): Promise<{ view: string; plan?: boolean; path?: string } | { error: string }> {
  const m = await loadBookModel(vaultID);
  const a = projectOpen(view, o, m.model);
  if (a.scope) {
    const ov = await findOverview(vaultID);
    return 'error' in ov ? { error: ov.error } : { view: a.view ?? view, path: ov.path };
  }
  return { view: a.view ?? view, plan: a.plan };
}
