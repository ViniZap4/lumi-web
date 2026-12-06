// Reading the active language inside components. The BFF resolves it per request (cookie, then Accept-Language)
// and the root layout load puts the catalog bundle in the page data, so there is no global mutable locale:
// concurrent server renders in different languages never share state.
import { page } from '$app/state';
import { type Formatters, formatters } from '../format.ts';
import { type Bundle, pt } from './index.ts';
import type { Locale } from './locale.ts';

const cache = new Map<string, Formatters>();

/** Formatters for a locale (memoised: they hold Intl objects). */
export function formattersFor(locale: Locale, t: Bundle): Formatters {
	const key = `${locale}|${t.common.time.never}`;
	let f = cache.get(key);
	if (!f) cache.set(key, (f = formatters(locale, t.common.time)));
	return f;
}

/** `t` (the catalogs), `locale` and `f` (formatters), as getters so they follow the page data. */
export function i18n() {
	return {
		get t(): Bundle {
			return (page.data.t as Bundle | undefined) ?? pt;
		},
		get locale(): Locale {
			return (page.data.locale as Locale | undefined) ?? 'pt-BR';
		},
		get f(): Formatters {
			return formattersFor(this.locale, this.t);
		}
	};
}
