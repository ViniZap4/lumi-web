import { fail, redirect } from '@sveltejs/kit';
import { AdminError, adminErrorMessage } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import { addressOf, clientFor, field, invalid, signOut } from '#lib/server/api.ts';
import { generatePassword } from '#lib/server/password.ts';
import { displayNameProblem, normalizeUsername, passwordProblem, usernameProblem } from '#lib/rules.ts';
import type { Actions, PageServerLoad } from './$types';

/** The list itself is the layout's: it stays beside the person it opens. */
export const load: PageServerLoad = ({ url }) => {
	const deleted = url.searchParams.get('apagado');
	return {
		create: url.searchParams.has('nova'),
		deleted: deleted && /^[a-z0-9_-]{1,32}$/.test(deleted) ? deleted : null
	};
};

export const actions: Actions = {
	/**
	 * With "gerar" the panel picks a temporary password and hands it back once, in this answer only (no-store): the
	 * operator passes it on and the person changes it after signing in.
	 */
	create: async (event) => {
		const data = await event.request.formData();
		const username = normalizeUsername(field(data, 'username'));
		const displayName = field(data, 'display_name').trim();
		const generate = field(data, 'mode') === 'gerar';
		const password = generate ? generatePassword() : field(data, 'password');
		const t = event.locals.t;
		const keep = { username, display_name: displayName };
		const problem = usernameProblem(username, t) ?? displayNameProblem(displayName, t) ?? passwordProblem(password, t);
		if (problem) return invalid(problem, keep);
		if (!generate && password !== field(data, 'password_repeat')) return invalid(t.errors.rules.mismatch, keep);
		const session = event.locals.session;
		if (!session) redirect(303, '/entrar?motivo=sessao');
		try {
			const user = await clientFor(session.token, addressOf(event)).createUser(username, password, displayName);
			return {
				ok: true,
				message: fmt(t.users.create.message, { name: user.username }),
				created: { id: user.id, username: user.username },
				generated: generate ? password : null
			};
		} catch (error) {
			if (!(error instanceof AdminError)) throw error;
			if (error.kind === 'unauthorized') signOut(event, session);
			return fail(error.status && error.status < 600 ? error.status : 502, {
				ok: false,
				message: adminErrorMessage(error, {}, t),
				...keep
			});
		}
	}
};
