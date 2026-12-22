// The built-in themes, for the picker and for a start on a theme that is not
// kept on this device yet. Lazy: 73 themes do not belong in the first load.
import { locale } from '../i18n/core.svelte.ts';
import type { PackedTheme, ThemeSlot } from '../themes.ts';
import { BUILTINS, FAMILIES } from './catalogue.gen.ts';

interface Text {
  'pt-BR': string;
  en: string;
}
export interface Family {
  id: string;
  name: Text;
}
export interface Builtin extends PackedTheme {
  dark: boolean;
  name: Text;
  description?: Text;
  family: string;
  /** Its light or dark counterpart. */
  pair?: string;
  /** Ids it had before: they keep working. */
  aliases?: readonly string[];
  search?: readonly string[];
  /** A pride flag's own colours, for the swatch only. */
  flag?: readonly string[];
}
export { BUILTINS };

/** By id, else by an id it had before. */
export function findBuiltin(id: string): Builtin | null {
  return BUILTINS.find((t) => t.id === id) ?? BUILTINS.find((t) => t.aliases?.includes(id)) ?? null;
}

export const textOf = (t: Text): string => t[locale() === 'en' ? 'en' : 'pt-BR'];

const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** The themes of one appearance by family, in the picker's order. A query
 *  matches both names, the id, the search words and the family, ignoring
 *  case and accents (§8.0). */
export function themeFamilies(slot: ThemeSlot, query = ''): { id: string; label: string; themes: Builtin[] }[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return FAMILIES.map((f) => ({
    id: f.id,
    label: textOf(f.name),
    themes: BUILTINS.filter((t) => {
      if (t.family !== f.id || t.dark !== (slot === 'dark')) return false;
      if (!words.length) return true;
      const text = fold([t.id, t.name['pt-BR'], t.name.en, f.name['pt-BR'], f.name.en, ...(t.search ?? [])].join(' '));
      return words.every((w) => text.includes(w));
    }),
  })).filter((g) => g.themes.length);
}

/** The colours that say most about a theme: the flag, or a sample of slots. */
export function swatchOf(t: Builtin): string[] {
  const at = (i: number): string => '#' + t.colors.slice(i * 6, i * 6 + 6);
  return t.flag ? [...t.flag] : [at(8), at(9), at(10), at(0), at(3)];
}
