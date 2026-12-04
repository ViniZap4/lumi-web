// Locale resolution (i18n glossary, owner 2026-12-04). Pure.
//
// The apps ship pt-BR and English. "Automático" follows the browser:
// any `pt*` locale gets pt-BR, everything else gets English (Spanish
// speakers get English in the apps for now).

export type Locale = 'pt-BR' | 'en';
/** The Settings value: `auto` follows the browser. */
export type LanguagePref = 'auto' | Locale;

export const LOCALES: readonly Locale[] = ['pt-BR', 'en'];
export const LANGUAGE_PREFS: readonly LanguagePref[] = ['auto', 'pt-BR', 'en'];
/** The source catalog: always bundled, the fallback for everything. */
export const DEFAULT_LOCALE: Locale = 'pt-BR';

export function isLanguagePref(v: unknown): v is LanguagePref {
  return typeof v === 'string' && (LANGUAGE_PREFS as readonly string[]).includes(v);
}

/** The browser's preferred languages, most preferred first. */
export function browserLanguages(): readonly string[] {
  const n = typeof navigator !== 'undefined' ? navigator : null;
  if (!n) return [];
  if (Array.isArray(n.languages) && n.languages.length) return n.languages;
  return n.language ? [n.language] : [];
}

/** `auto` → pt-BR for `pt*` (the first preferred language decides), English otherwise. */
export function resolveLocale(pref: LanguagePref, langs: readonly string[] = browserLanguages()): Locale {
  if (pref === 'pt-BR' || pref === 'en') return pref;
  const first = (langs[0] ?? '').toLowerCase();
  return first === 'pt' || first.startsWith('pt-') ? 'pt-BR' : 'en';
}
