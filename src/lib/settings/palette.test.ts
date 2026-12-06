// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { editorSettings } from '../editor-settings.svelte.ts';
import { settingsCommands } from './palette.ts';
import { WEB_ROWS } from './screen-model.ts';

describe('settings palette entries (SPEC-SETTINGS §7.9)', () => {
  it('has one entry per web setting, titled "Ajustes: <label> · <value>"', () => {
    const cmds = settingsCommands();
    expect(cmds.length).toBe(WEB_ROWS.length);
    const legend = cmds.find((c) => c.id === 'setting:keyboard.legend')!;
    expect(legend.title).toBe('Ajustes: Legenda de comandos · ligado');
  });

  it('Enter toggles a switch in place and cycles an enum', () => {
    editorSettings.reset();
    settingsCommands().find((c) => c.id === 'setting:keyboard.legend')!.run();
    expect(editorSettings.value.legend).toBe(false);
    settingsCommands().find((c) => c.id === 'setting:appearance.density')!.run();
    expect(editorSettings.value.density).toBe('compact');
    editorSettings.reset();
  });
});
