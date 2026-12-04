// Message formatting: `{name}` interpolation and plurals through
// Intl.PluralRules. Pure; the locale is a parameter.

import type { Locale } from './locale.ts';

/** Plural forms of one message (CLDR categories; `other` is required). */
export interface Plural {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

export type Params = Readonly<Record<string, string | number>>;

/** Replace `{name}` with `params.name`; unknown names stay as written. */
export function interpolate(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, k: string) => (k in params ? String(params[k]) : whole));
}

const rulesCache = new Map<Locale, Intl.PluralRules>();
function rules(locale: Locale): Intl.PluralRules {
  let r = rulesCache.get(locale);
  if (!r) rulesCache.set(locale, (r = new Intl.PluralRules(locale)));
  return r;
}

/** Pick the plural form for `n` and interpolate `{n}` (plus `params`). */
export function pluralize(locale: Locale, forms: Plural, n: number, params?: Params): string {
  // `zero` is a lumi extension (an explicit "no notes" copy), not a CLDR
  // category of pt or en: it wins for exactly 0 when given.
  // CLDR puts pt's 0 in `one` ("0 nota"); lumi's pt-BR copy has always
  // said "0 notas", so 0 reads as `other` there.
  const cat = n === 0 ? (forms.zero != null ? 'zero' : 'other') : rules(locale).select(n);
  const s = forms[cat as keyof Plural] ?? forms.other;
  return interpolate(s, { n, ...params });
}
