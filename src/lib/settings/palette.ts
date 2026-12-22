// Palette entries for every setting (SPEC-SETTINGS §7.9): "Ajustes: <label>"
// with the current value. Enter toggles a switch and cycles an enum in
// place; a number, a list or a book setting opens the screen on its row;
// an action is its own command. Lazy chunk (registry + labels).

import { fmt, locale } from '../i18n/core.svelte.ts';
import t from '../i18n/catalog/settings.ts';
import { uiState } from '../uistate.svelte.ts';
import type { PaletteCommand } from '../palette.ts';
import { bridgeOf, cycle, kindOf, runAction, valueLabel, WEB_ROWS } from './screen-model.ts';

export function settingsCommands(): PaletteCommand[] {
  const lang = locale() === 'en' ? 'en' : 'pt-BR';
  const other = lang === 'en' ? 'pt-BR' : 'en';
  return WEB_ROWS.map((r): PaletteCommand => {
    const kind = kindOf(r);
    const label = r.label[lang];
    const b = bridgeOf(r);
    const group = `${r.id} ${r.label[other]} ajustes settings`;
    if (kind === 'action') {
      return { id: `setting:${r.id}`, title: label, group, run: () => runAction(r.id, () => true, () => uiState.openSettingsArg(r.id)) };
    }
    const shown = kind === 'bool' || kind === 'enum' ? valueLabel(r, b?.get()) : '';
    const title = fmt(t.screen.palette.prefix, { label: shown ? fmt(t.screen.palette.withValue, { label, value: shown }) : label });
    return {
      id: `setting:${r.id}`,
      title,
      group,
      run: () => {
        if (b && kind === 'bool') b.set(!b.get());
        else if (b && kind === 'enum') b.set(cycle(r, b.get()));
        else uiState.openSettingsArg(r.id);
      },
    };
  });
}
