// Entry-side hook of the settings palette entries (SPEC-SETTINGS §7.9):
// the entries themselves need the registry and labels, so they live in the
// lazy ./palette.ts, loaded the first time a palette opens.

import type { PaletteCommand } from '../palette.ts';

let mod = $state.raw<typeof import('./palette.ts') | null>(null);
let loading = false;

export function loadSettingsPalette(): void {
  if (mod || loading) return;
  loading = true;
  import('./palette.ts').then(
    (m) => (mod = m),
    () => (loading = false),
  );
}

/** "Ajustes: <label> · <value>" for every setting; [] until the chunk is in. */
export function settingsPaletteCommands(): PaletteCommand[] {
  return mod ? mod.settingsCommands() : [];
}
