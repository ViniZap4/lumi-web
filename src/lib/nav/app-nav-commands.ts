// Palette commands of the app-level history and windows (SPEC-NAVEGACAO
// §1.4, §5): `Space [`, `Space ]`, `Space w N` on Início.
import type { PaletteCommand } from '../palette.ts';
import tn from '../i18n/catalog/nav.ts';

export function appNavCommands(h: { move(dir: 1 | -1): unknown; newWindow(): void }): PaletteCommand[] {
  return [
    { id: 'nav-back', title: tn.cmd.back, keys: '⌃o ␣[ ⌥←', leader: '[', group: 'history back navigate voltar histórico anterior', run: () => h.move(-1) },
    { id: 'nav-forward', title: tn.cmd.forward, keys: '⌃i ␣] ⌥→', leader: ']', group: 'history forward navigate avançar histórico próximo', run: () => h.move(1) },
    { id: 'window-new', title: tn.cmd.newWindow, keys: '␣wN', leader: 'wN', group: 'window new tab janela nova aba', run: () => h.newWindow() },
  ];
}
