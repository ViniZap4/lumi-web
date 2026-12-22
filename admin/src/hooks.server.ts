import type { Handle } from '@sveltejs/kit/hooks';
import { isPublic, sameOrigin } from '#lib/server/guard.ts';
import { cookieName, sessions } from '#lib/server/sessions.ts';
import { LANG_COOKIE, langPrefOf, resolveLocale } from '#lib/i18n/locale.ts';
import { loadBundle } from '#lib/i18n/index.ts';
import { RAIL_COOKIE, railOf } from '#lib/rail.ts';
import { themeCss } from '#lib/server/theme.ts';
import { THEME_COOKIE, themeOf } from '#lib/theme.ts';

const SECURITY_HEADERS: Record<string, string> = {
	'X-Content-Type-Options': 'nosniff',
	'X-Frame-Options': 'DENY',
	// Not no-referrer: with it browsers send `Origin: null` on form posts, and Kit's CSRF check refuses them.
	'Referrer-Policy': 'same-origin',
	'Cross-Origin-Opener-Policy': 'same-origin',
	'Cross-Origin-Resource-Policy': 'same-origin',
	'Permissions-Policy':
		'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), midi=(), display-capture=(), browsing-topics=()',
	// Every page shows server state behind a token: nothing goes to a cache.
	'Cache-Control': 'no-store'
};

function secure(response: Response): Response {
	for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
	return response;
}

// Built here instead of thrown, so the redirect carries no-store and the security headers too.
function seeOther(location: string): Response {
	return secure(new Response(null, { status: 303, headers: { Location: location } }));
}

export const handle: Handle = async ({ event, resolve }) => {
	if (event.url.pathname === '/healthz') {
		return secure(new Response('ok\n', { headers: { 'Content-Type': 'text/plain' } }));
	}
	// The language is per request (cookie, then Accept-Language), never global state: renders may overlap.
	const locale = resolveLocale(langPrefOf(event.cookies.get(LANG_COOKIE)), event.request?.headers.get('accept-language'));
	event.locals.locale = locale;
	event.locals.t = await loadBundle(locale);
	if (event.request && !sameOrigin(event.request, event.url)) {
		return secure(
			new Response(`${event.locals.t.common.feedback.forbiddenOrigin}\n`, { status: 403, headers: { 'Content-Type': 'text/plain' } })
		);
	}
	const cookie = event.cookies.get(cookieName(event.url));
	event.locals.session = sessions.get(cookie);
	if (!event.locals.session && !isPublic(event.url.pathname)) {
		return seeOther(cookie ? '/entrar?motivo=sessao' : '/entrar');
	}
	// The operator's theme and the state of the menu go on the page from the server, so no inline script is needed to avoid a flash.
	const theme = themeOf(event.cookies.get(THEME_COOKIE));
	const rail = railOf(event.cookies.get(RAIL_COOKIE));
	return secure(
		await resolve(event, {
			transformPageChunk: ({ html }) => html.replace('%lumi.theme%', theme).replace('%lumi.colors%', themeCss(theme)).replace('%lumi.lang%', locale).replace('%lumi.rail%', rail)
		})
	);
};
