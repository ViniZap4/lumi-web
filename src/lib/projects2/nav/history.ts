// The pane history a project writes (SPEC-NAVEGACAO-PROJETOS §5, D2): the
// pieces of views/vault/nav.svelte.ts that make a view, lens, filter,
// grouping, cursor or cycle change update the current entry instead of
// pushing. A v2 project's view is state of its entry, not part of its key.
// The vectors (spec/vectors/projnav/history.json) run through these and the
// shell's NavHistory.

import type { NavHistory } from '../../nav/history.ts';
import type { ProjectPaneState } from './pane-state.ts';

/** The entry key of what a pane shows: a v2 project drops its view (tab). */
export function navKey(vault: string, note: string, app: string | null, tab: string | null, v2: boolean): string {
  return `${vault}|${note}|${app ?? ''}|${tab && !v2 ? tab : ''}`;
}

/** The project view state lands on the entry showing `note` (an update,
 *  never a push); false when the pane shows something else by now. */
export function setProjectState<D extends { note: string }>(h: NavHistory<D>, note: string, patch: ProjectPaneState): boolean {
  const cur = h.current;
  if (cur?.data?.note !== note) return false;
  h.remember(cur.scroll ?? null, { ...(cur.cursor as ProjectPaneState | undefined), ...patch });
  return true;
}
