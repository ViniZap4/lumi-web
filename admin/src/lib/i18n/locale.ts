// Locale resolution for the panel. Pure, so the server (hooks) and the browser share it.
// The choice lives in a cookie read by the BFF (never localStorage); "auto" follows Accept-Language:
// any `pt*` gets pt-BR, everything else English (same rule as the apps).

export type Locale = 'pt-BR' | 'en';
/** The picker value: `auto` follows the browser. */
export type LanguagePref = 'auto' | Locale;

export const LOCALES: readonly Locale[] = ['pt-BR', 'en'];
export const LANGUAGE_PREFS: readonly LanguagePref[] = ['auto', 'pt-BR', 'en'];
/** The source catalog: always bundled, the fallback for everything. */
export const DEFAULT_LOCALE: Locale = 'pt-BR';
export const LANG_COOKIE = 'lumi_admin_lang';

/** Only the three known values count: the cookie is attacker-settable on a shared host. */
export function langPrefOf(raw: string | null | undefined): LanguagePref {
	return raw === 'pt-BR' || raw === 'en' ? raw : 'auto';
}

/** The first language of an Accept-Language header decides (`pt`, `pt-BR`, `pt-PT` mean Portuguese). */
export function resolveLocale(pref: LanguagePref, acceptLanguage: string | null | undefined = null): Locale {
	if (pref === 'pt-BR' || pref === 'en') return pref;
	const first = (acceptLanguage ?? '').split(',')[0]?.split(';')[0]?.trim().toLowerCase() ?? '';
	if (first === '') return DEFAULT_LOCALE;
	return first === 'pt' || first.startsWith('pt-') ? 'pt-BR' : 'en';
}
