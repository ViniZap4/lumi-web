import { panelInfo } from '#lib/server/features.ts';
import { isLocalHost } from '#lib/server/sessions.ts';
import { LANG_COOKIE, langPrefOf } from '#lib/i18n/locale.ts';
import { THEME_COOKIE, themeOf } from '#lib/theme.ts';
import type { LayoutServerLoad } from './$types';

// Only the credential's name, kind, user and expiry reach the page: never the token itself. `features` says which
// newer-wave pages the server answers (a 404 hides them from the rail).
export const load: LayoutServerLoad = async (event) => {
	const { locals, url, cookies } = event;
	const info = await panelInfo(event);
	return {
		locale: locals.locale,
		langPref: langPrefOf(cookies.get(LANG_COOKIE)),
		theme: themeOf(cookies.get(THEME_COOKIE)),
		token: locals.session
			? {
					id: locals.session.meta.userId ?? null,
					name: locals.session.meta.name,
					expiresAt: locals.session.meta.expiresAt,
					kind: locals.session.meta.kind ?? 'token',
					username: locals.session.meta.username ?? null,
					displayName: info.name
				}
			: null,
		insecure: url.protocol === 'http:' && !isLocalHost(url.hostname),
		server: info.server,
		org: info.org,
		features: info.features,
		requests: info.requests
	};
};
