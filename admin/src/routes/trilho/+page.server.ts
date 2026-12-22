import { redirect } from '@sveltejs/kit';
import { RAIL_COOKIE, railOf } from '#lib/rail.ts';
import { isLocalHost } from '#lib/server/sessions.ts';
import { backTo } from '#lib/theme.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => redirect(303, '/');

export const actions: Actions = {
	/** Remembers whether the menu is open or compact. */
	default: async ({ request, cookies, url }) => {
		const data = await request.formData();
		const raw = data.get('trilho');
		const state = railOf(typeof raw === 'string' ? raw : null);
		if (state !== 'auto') {
			cookies.set(RAIL_COOKIE, state, {
				path: '/',
				httpOnly: true,
				sameSite: 'strict',
				secure: !isLocalHost(url.hostname),
				maxAge: 365 * 24 * 3600
			});
		}
		const back = data.get('voltar');
		redirect(303, backTo(typeof back === 'string' ? back : null));
	}
};
