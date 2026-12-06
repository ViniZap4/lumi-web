import { redirect } from '@sveltejs/kit';
import { LANG_COOKIE, langPrefOf } from '#lib/i18n/locale.ts';
import { isLocalHost } from '#lib/server/sessions.ts';
import { backTo } from '#lib/theme.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/');

/** The language picker (Automático / pt-BR / en): a cookie the BFF reads, never localStorage. Works without JavaScript. */
export const actions: Actions = {
	default: async ({ request, cookies, url }) => {
		const data = await request.formData();
		const raw = data.get('idioma');
		const pref = langPrefOf(typeof raw === 'string' ? raw : null);
		cookies.set(LANG_COOKIE, pref, {
			path: '/',
			httpOnly: true,
			sameSite: 'strict',
			secure: !isLocalHost(url.hostname),
			maxAge: 365 * 24 * 3600
		});
		const back = data.get('voltar');
		redirect(303, backTo(typeof back === 'string' ? back : null));
	}
};
