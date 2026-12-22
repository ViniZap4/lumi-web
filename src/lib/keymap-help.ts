// The full keymap, for the `?` overlay and Settings → Keys. Mirrors the
// Apple client's KeymapHelp sections so both clients document one map.
// Written in macOS glyphs; `keymapFor` renders it per platform.

import { keyLabel, MAC } from './platform.ts';
import t, { messages } from './i18n/catalog/keymap.ts';

export interface KeymapSection {
  /** Stable id (`home`, `panes`, …); `title` is the translated name. */
  id: string;
  title: string;
  rows: ReadonlyArray<readonly [keys: string, label: string]>;
}

/** Section order of the sheet. */
export const KEYMAP_SECTIONS = ['explorer', 'files', 'books', 'home', 'note', 'links', 'editor', 'structured', 'panes', 'preview', 'settings', 'app'] as const satisfies readonly (keyof typeof messages.help)[];

/** The keymap in the active language (catalog `keymap.help`). */
export function keymapSections(): KeymapSection[] {
  return KEYMAP_SECTIONS.map((id) => {
    const sec = t.help[id];
    return { id, title: sec.title, rows: sec.rows.map(([k, label]) => [k, label] as const) };
  });
}

/** Does `first` (an id, or a section title in any language) name section `id`? */
export function isSection(id: string, first: string): boolean {
  const help = messages.help as Record<string, { title: string }>;
  const live = t.help as Record<string, { title: string }>;
  return id === first || help[id]?.title === first || live[id]?.title === first;
}

/** Shortcuts that exist on macOS only (⌃⌘1–9: Ctrl+1–9 is the
 *  browser's tab switcher elsewhere). */
const MAC_ONLY = /\s*⌃⌘1–9/;

/** KEYMAP with platform-correct labels (⌘K vs Ctrl+K). */
export function keymapFor(mac: boolean = MAC): KeymapSection[] {
  return keymapSections().map((sec) => ({
    id: sec.id,
    title: sec.title,
    rows: sec.rows.map(([k, label]) => [keyLabel(mac ? k : k.replace(MAC_ONLY, ''), mac), label] as const),
  }));
}
