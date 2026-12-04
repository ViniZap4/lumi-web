// Public entry of the i18n layer. See core.svelte.ts for the design.
export { locale, setLocale, setLanguage, initI18n, storedLanguage, namespace, fmt, plural, formatDate, formatNumber, dateFormat, type Catalog, type Plural, type Params } from './core.svelte.ts';
export { resolveLocale, LANGUAGE_PREFS, LOCALES, DEFAULT_LOCALE, isLanguagePref, type Locale, type LanguagePref } from './locale.ts';
export { default as tc } from './catalog/common.ts';
