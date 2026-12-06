// Reactive editor-settings store ($state), backed by localStorage via
// editor-settings.ts. Consumers read `editorSettings.value` and write
// through `update()` — every write is sanitised and persisted.

import { mirrorSettings } from './settings/mirror.ts';
import { loadSettings, saveSettings, sanitizeSettings, defaultSettings, type EditorSettings, type KVStorage } from './editor-settings.ts';

export class EditorSettingsStore {
  value = $state<EditorSettings>(defaultSettings());
  private readonly storage: KVStorage | null | undefined;

  constructor(storage?: KVStorage | null) {
    this.storage = storage;
    this.value = storage === undefined ? loadSettings() : loadSettings(storage);
    // Default storage only: migrate the legacy keys into `lumi.v2.settings` (S1).
    if (storage === undefined) mirrorSettings();
  }

  update(patch: Partial<EditorSettings>): void {
    const next = sanitizeSettings({ ...$state.snapshot(this.value), ...patch });
    this.value = next;
    if (this.storage === undefined) {
      saveSettings(next);
      mirrorSettings();
    }
    else saveSettings(next, this.storage);
  }

  reset(): void {
    this.update(defaultSettings());
  }

  toggleEditMode(): void {
    this.update({ editMode: this.value.editMode === 'live' ? 'source' : 'live' });
  }
}

export const editorSettings = new EditorSettingsStore();
