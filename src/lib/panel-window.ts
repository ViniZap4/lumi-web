// The docked panel as a window (SPEC-NAVEGACAO-PROJETOS §3.2, §4): the
// helpers only the panel and the project views use, kept out of the shell
// (they load with those lazy chunks). The keymap side (`spatialMove`)
// stays in lib/nav/nav-keys.ts.

import { panel } from './panel.svelte.ts';

/** A spatial move's direction, as `pane.focus` names it. */
const PANE_DIR = { left: 'h', right: 'l', down: 'j', up: 'k' } as const;
export type PaneLetter = (typeof PANE_DIR)[keyof typeof PANE_DIR];
export const paneLetter = (dir: unknown): PaneLetter | null => (typeof dir === 'string' && dir in PANE_DIR ? PANE_DIR[dir as keyof typeof PANE_DIR] : null);

/** `Ctrl-w` toward the body (§3.2): the keyboard goes back to it. */
export function toBody(): void {
  if (!panel.item) return;
  panel.focused = false;
  panel.source?.focusBack();
}

/** How far a body inside `pane` makes room for the open panel (LUMI-250;
 *  §4): the body keeps at least 320 px beside it, else the panel overlays (0). */
export function insetOf(pane: Element | null | undefined): number {
  const pr = document.querySelector('[data-testid="side-panel"]')?.getBoundingClientRect();
  const me = pane?.getBoundingClientRect();
  if (!pr || !me) return 0;
  const by = Math.max(0, panel.dock === 'left' ? pr.right - me.left + 24 : me.right - pr.left + 24);
  return me.width - by < 320 ? 0 : by;
}
