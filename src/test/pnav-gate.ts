// Which project-navigation keymap cases (`change: PNAV`) the web runs
// (SPEC-NAVEGACAO-PROJETOS §10). A PNAV case that lists the web in
// `changes_for` is report-only, except the ids the web's N1 wave satisfies:
// those always run as gating, whatever `changes_for` says (the TUI keeps the
// same kind of allowlist). Test helper only.

const N1 = new Set([
  ...['1', '2', '3', '4', '5', '6', '3.board', '2j', '4j', '7j', '71j', '99999j', 'board.7l', 'R'].map((x) => 'km.projects2.' + x),
  ...['list', 'board', 'tree', 'cycle', 'roadmap', 'reports'].map((x) => 'km.projects2.v.tab' + x),
  ...['_Space_Pb', '_Space_Pc', '_Space_Pg', '_Space_Pob', '_Space_Poc', '_Space_Pog'].map((x) => 'km.projects2.' + x),
  ...['selection', 'selectionPanel', 'panel', 'nothing'].map((x) => 'km.projects2._3cEsc3e_.' + x),
  ...['g42', 'g4_3cEsc3e_j', 'g4j', 'g_3cCR3e_', 'g0', '_5d_', '_3cTab3e_.reports', '_3cSpace3e_vs'].map((x) => 'km.projects2.' + x),
  // `g42⏎` and the sprint ruler parse (they answer "em breve" in place until Ciclo, N3)
  ...['g42_3cCR3e_', 'g42_3cCR3e_.board', 'g1_3cCR3e_', 'ga', 'ga.board'].map((x) => 'km.projects2.' + x),
  ...['_5b_c.cycle', '_5d_c.cycle', '_5b_C.cycle', '_5d_C.cycle', '7_5d_c.cycle', '_5d_c.board'].map((x) => 'km.projects2.' + x),
  ...['h', 'l', 'H', 'L', 'v', '1', '6', '_5d_c', 'ga.comment'].map((x) => 'km.panel.' + x),
  'km.reader._3cSpace3e_Pb.v1',
]);

/** N2, the panel as a window (§3.2, §4): `S-Tab`, `Ctrl-w` / `Ctrl-hjkl` over the docked panel, its editor. */
const N2 = new Set([
  'km.projects2._3cS2dTab3e_.panelFalse', 'km.projects2._3cS2dTab3e_.panelTrue', 'km.panel._3cS2dTab3e_',
  ...['_3cC2dw3e_l.dockRight', '_3cC2dl3e_.dockRight', '_3cC2dw3e_h.dockRight', '_3cC2dw3e_h.dockLeft', '_3cC2dw3e_l.dockLeft', '_3cC2dw3e_j.dockBottom', '_3cC2dw3e_l.panelFalse'].map((x) => 'km.projects2.' + x),
  ...['_3cC2dw3e_h.dockRight', '_3cC2dh3e_.dockRight', '_3cC2dw3e_l.dockRight', '_3cC2dw3e_l.dockLeft', '_3cC2dw3e_k.dockBottom', '_3cC2dw3e_j.dockRight', '_3cC2dw3e_h.zoom', '_3cC2dw3e_l.zoom', '_3cC2dw3e_l.dockRight.twoPanes'].map((x) => 'km.panel.' + x),
  ...['h.inPanel.dockRight', 'l.inPanel.dockRight', 'j.inPanel.dockRight', 'l.inPanel.dockLeft'].map((x) => 'km.editor.normal._3cC2dw3e_' + x),
]);

/** N4 (Roadmap v2 over `roadmap.read`) and N5 (§7: the grouping picker, `s s`, Lista folds). */
const N45 = new Set(['km.projects2.sg', 'km.projects2.ss', 'km.projects2.h.list', 'km.projects2.l.list', 'km.projects2.h.board']);

/** N3 (§6.2, §6.2.1): Ciclo's picker, jumps, `C S X`, planning, the cycle column's hands and Relatórios' charts. */
const N3 = new Set([
  ...['c.cycle', '91c.cycle', '7c.cycle', '4c.cycle', '7c.list', 'C.cycle', 'S.cycle', 'X.cycle', 'L.cycle', '_3e_.cycle', 'H.cycle', '_3c_.cycle', 'J.cycle', 'x.cycle', 't.cycle', '_3e_.tree', '_5d_v.cycle', 't.reports', 'l.reports'].map((x) => 'km.projects2.' + x),
]);

/** The shell's v2 `Space P` cases (`km.<context>._3cSpace3e_P….v2`) and the picker (the `v` picker). */
const N1_RE = /^km\.[a-z.]+\._3cSpace3e_P[a-z]+\.v2$|^km\.picker\./;

export const webSatisfiesPnav = (id: string): boolean => N1.has(id) || N2.has(id) || N3.has(id) || N45.has(id) || N1_RE.test(id);

/** True while the case is report-only for the web. */
export function pnavPending(c: { id: string; change?: string; changes_for?: string[] }): boolean {
  if (c.change !== 'PNAV' || !(c.changes_for ?? []).includes('web')) return false;
  return !webSatisfiesPnav(c.id);
}
