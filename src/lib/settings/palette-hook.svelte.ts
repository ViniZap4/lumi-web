// Entry-side hook of the settings palette entries (SPEC-SETTINGS §7.9):
// the entries themselves need the registry and labels, so they live in the
// lazy ./palette.ts, loaded the first time a palette opens.

import type { PaletteCommand } from '../palette.ts';

let mod = $state.raw<typeof import('./palette.ts') | null>(null);
let loading: Promise<void> | null = null;

/** Settles when they are in, or could not be loaded (the next palette retries). */
export function loadSettingsPalette(): Promise<void> {
  return (loading ??= import('./palette.ts').then(
    (m) => void (mod = m),
    () => void (loading = null),
  ));
}

/** "Ajustes: <label> · <value>" for every setting; [] until the chunk is in. */
export function settingsPaletteCommands(): PaletteCommand[] {
  return mod ? mod.settingsCommands() : [];
}
