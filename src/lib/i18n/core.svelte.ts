// The i18n runtime: the active locale ($state), catalog namespaces,
// formatting helpers and the language setting.
//
// Catalogs (src/lib/i18n/catalog/):
//   - `<ns>.ts`     the pt-BR source catalog of one area plus its
//                   accessor (`export default namespace('<ns>', messages)`).
//                   It is statically imported by the code that shows
//                   the strings, so each area's copy lands in the same
//                   chunk as its UI (lazy chunks stay lazy);
//   - `<ns>.en.ts`  the English catalog of that area, typed against the
//                   pt-BR one (`satisfies Catalog<typeof messages>`): a
//                   missing or extra key is a type error.
// All `*.en.ts` files are bundled into ONE lazy chunk (./en.ts), loaded
// only when English is active (before the first mount, in main.ts).
//
// Reading: `t.key` / `t.section.key` on an accessor is reactive (the
// accessor reads the locale $state), so templates and $derived update
// when the language changes. Never cache `t.section` in a module-level
// const: it would freeze the language it was read in.

import { DEFAULT_LOCALE, isLanguagePref, resolveLocale, type LanguagePref, type Locale } from './locale.ts';
import { interpolate, pluralize, type Params, type Plural } from './format.ts';

export type { Locale, LanguagePref } from './locale.ts';
export type { Plural, Params } from './format.ts';

/** The shape another locale must match: same keys, strings for strings, plural objects for plurals. */
export type Catalog<T> = T extends string ? string : T extends { other: string } ? Plural : { [K in keyof T]: Catalog<T[K]> };

type EnBundle = Record<string, unknown>;

const state = $state<{ locale: Locale }>({ locale: DEFAULT_LOCALE });
let en: EnBundle | null = null;
let enLoading: Promise<EnBundle> | null = null;

/** The active locale (reactive). */
export function locale(): Locale {
  return state.locale;
}

function loadEn(): Promise<EnBundle> {
  return (enLoading ??= import('./en.ts').then(
    (m) => (en = m.default as EnBundle),
    (e) => {
      enLoading = null;
      throw e;
    },
  ));
}

function applyDocumentLang(l: Locale): void {
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = l;
}

/** Switch to `l` (loading the English catalog first when needed). */
export async function setLocale(l: Locale): Promise<void> {
  if (l === 'en' && !en) {
    try {
      await loadEn();
    } catch {
      return; // offline before the chunk was cached: stay on pt-BR
    }
  }
  state.locale = l;
  applyDocumentLang(l);
}

/** Apply the Settings value (`auto` follows the browser). */
export function setLanguage(pref: LanguagePref): Promise<void> {
  return setLocale(resolveLocale(pref));
}

/** The language preference saved with the editor settings (read before the app chunk loads). */
export function storedLanguage(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): LanguagePref {
  try {
    const raw = storage?.getItem('lumi.v2.editor');
    const v = raw ? (JSON.parse(raw) as { language?: unknown }).language : undefined;
    return isLanguagePref(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

/** Boot: resolve the saved preference and load its catalog. main.ts awaits this before mounting. */
export function initI18n(): Promise<void> {
  return setLanguage(storedLanguage());
}

/**
 * A catalog namespace: a reactive view of `messages` (pt-BR) that reads
 * the English catalog of the same name when English is active.
 */
export function namespace<T extends object>(name: string, messages: T): T {
  return new Proxy(messages, {
    get(target, key) {
      if (state.locale !== DEFAULT_LOCALE && en) {
        const other = en[name] as Record<PropertyKey, unknown> | undefined;
        const v = other?.[key];
        if (v !== undefined) return v;
      }
      return (target as Record<PropertyKey, unknown>)[key];
    },
  });
}

/** `{name}` interpolation. */
export function fmt(template: string, params?: Params): string {
  return interpolate(template, params);
}

/** The plural form for `n` in the active locale, with `{n}` and `params` filled in. */
export function plural(forms: Plural, n: number, params?: Params): string {
  return pluralize(state.locale, forms, n, params);
}

const dtfCache = new Map<string, Intl.DateTimeFormat>();
/** A cached Intl.DateTimeFormat for the active locale. */
export function dateFormat(opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = state.locale + JSON.stringify(opts);
  let f = dtfCache.get(key);
  if (!f) dtfCache.set(key, (f = new Intl.DateTimeFormat(state.locale, opts)));
  return f;
}

/** Format a date (Date, epoch ms or ISO string) in the active locale. */
export function formatDate(d: Date | number | string, opts: Intl.DateTimeFormatOptions): string {
  const date = d instanceof Date ? d : new Date(d);
  if (!Number.isFinite(date.getTime())) return '';
  return dateFormat(opts).format(date);
}

/** Format a number in the active locale. */
export function formatNumber(n: number, opts?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(state.locale, opts).format(n);
}
