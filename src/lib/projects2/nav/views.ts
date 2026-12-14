// The six project views and the cursor each shows (SPEC-NAVEGACAO-PROJETOS
// §2): a port of lumi-spec `go/projnav` views.go, held to
// spec/vectors/projnav/views.json by projnav.vectors.test.ts. Pure.

import { VIEW_IDS, type ViewId } from '../types.ts';

/** The view a digit key `1`–`6` picks (bar order), null for any other. */
export const byDigit = (d: number): ViewId | null => VIEW_IDS[d - 1] ?? null;

/** The view's digit key, 0 for an unknown view. */
export const digitOf = (v: string): number => VIEW_IDS.indexOf(v as ViewId) + 1;

/** `]v` / `[v`: through the bar with wrap; an unknown view steps from the default. */
export function stepView(v: string, by: number): ViewId {
  const n = VIEW_IDS.length;
  const i = Math.max(0, digitOf(v) - 1);
  return VIEW_IDS[(((i + by) % n) + n) % n];
}

/** Nothing remembered: Quadro, and Lista for the overview. */
export const defaultView = (overview: boolean): ViewId => (overview ? 'list' : 'board');

/** A stored preference or a web hash: one of the six ids, or the legacy
 *  `issues` whose `display` names the view (Lista when absent or unknown). */
export function parseView(view: string | null | undefined, display?: string | null): ViewId | null {
  if (view && digitOf(view)) return view as ViewId;
  if (view !== 'issues') return null;
  return display === 'board' || display === 'tree' ? display : 'list';
}

/** A v1 tab id that still reaches the v2 view (`Space P b/s`, saved
 *  layouts): Backlog and Sprint are Ciclo (D1). `home` and the rest: null
 *  (the remembered view). */
export const fromTab = (tab: string | null | undefined): ViewId | null =>
  parseView(tab) ?? (tab === 'backlog' || tab === 'sprint' ? 'cycle' : null);

/** The item a view shows the cursor on: the shared issue when it shows
 *  it; Roadmap its nearest shown ancestor; else the first item; Relatórios
 *  none. The shared issue itself never changes on a view switch. */
export function cursorIn(v: ViewId, shared: string, visible: readonly string[], ancestors: readonly string[] = []): string {
  if (v === 'reports') return '';
  const in_ = new Set(visible);
  if (shared && in_.has(shared)) return shared;
  if (v === 'roadmap') for (const a of ancestors) if (in_.has(a)) return a;
  return visible[0] ?? '';
}
