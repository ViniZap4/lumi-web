// Message formatting: `{name}` interpolation and CLDR plurals through Intl.PluralRules. Pure.
import type { Locale } from './locale.ts';

/** Plural forms of one message (`other` is required). */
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
export function fmt(template: string, params?: Params): string {
	if (!params) return template;
	return template.replace(/\{(\w+)\}/g, (whole, k: string) => (k in params ? String(params[k]) : whole));
}

const rulesCache = new Map<Locale, Intl.PluralRules>();

/** The plural form for `n` with `{n}` (and `params`) filled in. pt-BR reads 0 as `other` ("0 notas"). */
export function plural(locale: Locale, forms: Plural, n: number, params?: Params): string {
	let rules = rulesCache.get(locale);
	if (!rules) rulesCache.set(locale, (rules = new Intl.PluralRules(locale)));
	const cat = n === 0 ? (forms.zero != null ? 'zero' : 'other') : rules.select(n);
	return fmt(forms[cat as keyof Plural] ?? forms.other, { n: new Intl.NumberFormat(locale).format(n), ...params });
}
