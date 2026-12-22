// The live bridge of the settings screen: registry id <-> the stores that
// still own the legacy keys (editorSettings, theme, zen; S1 mirrors them
// into `lumi.v2.settings`). Writes go through those stores, so every
// consumer applies instantly (SPEC-SETTINGS §3.3) and sanitising stays in
// one place. Rows with no live store and no legacy key (`keyboard.profile`)
// live in `lumi.v2.settings` only. Lazy: part of the settings chunk.

import { editorSettings } from '../editor-settings.svelte.ts';
import type { EditorSettings } from '../editor-settings.ts';
import { theme } from '../theme.svelte.ts';
import type { ThemeMode } from '../types.ts';
import { zen } from '../zen.svelte.ts';
import { equalValues, hasScope, validValue } from './core.ts';
import { getSetting, setSetting } from './store.ts';
import type { SettingRow } from './types.ts';

export interface Bridge {
  get(): unknown;
  set(v: unknown): void;
  /** Rows whose reset is "never chose", not a stored default: `get` is then undefined. */
  clear?(): void;
}

const BOOK_OPEN: Record<string, string> = { last_folder: 'last-folder', last_note: 'last-note' };
const BOOK_OPEN_BACK: Record<string, string> = { 'last-folder': 'last_folder', 'last-note': 'last_note' };

function toRegistry(row: SettingRow, legacy: unknown): unknown {
  if (row.id === 'general.on-book-open' && typeof legacy === 'string') return BOOK_OPEN[legacy] ?? legacy;
  if (row.webMap && (typeof legacy === 'string' || typeof legacy === 'number' || typeof legacy === 'boolean')) {
    const k = String(legacy);
    if (Object.prototype.hasOwnProperty.call(row.webMap, k)) return row.webMap[k];
  }
  return legacy;
}

function toLegacy(row: SettingRow, v: unknown): unknown {
  if (row.id === 'general.on-book-open' && typeof v === 'string') return BOOK_OPEN_BACK[v] ?? v;
  if (row.webMap) for (const [k, to] of Object.entries(row.webMap)) if (to === v) return k;
  return v;
}

/** The live store behind a scalar row, or null (lists, long strings, actions, book-only rows). */
export function bridgeFor(row: SettingRow): Bridge | null {
  if (!hasScope(row, 'device') || row.type === 'action' || row.type === 'list') return null;
  const web = row.web;
  if (!web) {
    if (row.type === 'string') return null;
    return { get: () => getSetting(row.id), set: (v) => void setSetting(row.id, v) };
  }
  if (web.startsWith('lumi.v2.editor#')) {
    if (row.type === 'string') return null; // the .vimrc has its own editor
    const field = web.slice('lumi.v2.editor#'.length) as keyof EditorSettings;
    if (row.id === 'appearance.reduce-motion') {
      return { get: () => editorSettings.value.motion === 'reduced', set: (v) => editorSettings.update({ motion: v ? 'reduced' : 'full' }) };
    }
    return {
      get: () => toRegistry(row, editorSettings.value[field]),
      set: (v) => editorSettings.update({ [field]: toLegacy(row, v) } as Partial<EditorSettings>),
    };
  }
  if (web === 'lumi.v2.theme#mode') {
    return { get: () => theme.settings.mode, set: (v) => theme.setMode(v as ThemeMode) };
  }
  if (web === 'lumi.v2.theme#darkName' || web === 'lumi.v2.theme#lightName') {
    const slot = web.endsWith('darkName') ? 'dark' : 'light';
    return { get: () => theme.choice(slot), set: (v) => theme.restore(slot, v as string), clear: () => theme.restore(slot, undefined) };
  }
  if (web === 'lumi.v2.zen') return { get: () => zen.on, set: (v) => zen.set(v === true) };
  return null;
}

/** What `set` actually stored (the legacy sanitiser may clamp). */
export function writeValue(row: SettingRow, b: Bridge, v: unknown): unknown {
  if (v === undefined && b.clear) {
    b.clear();
    return b.get();
  }
  if (!validValue(row, v)) return b.get();
  b.set(v);
  return b.get();
}

export function isDefault(row: SettingRow, v: unknown): boolean {
  return equalValues(v, row.default);
}

export { validValue };
