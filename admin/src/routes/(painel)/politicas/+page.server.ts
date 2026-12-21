import { POLICY_VALUES, type PolicyKey, decodePolicies } from '#lib/enterprise.ts';
import { field, invalid, privileged, read } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Server policies (SPEC-ENTERPRISE §12, §15.1; SPEC-ADMIN §3.9 `server_settings`): GET /policies and
 * PUT /policies/{key}. A server without the routes answers 404: a notice shows instead of failing.
 */
export const load: PageServerLoad = async (event) => {
	const [policies, org] = await Promise.all([
		read(event, (api) => api.optional('/policies', decodePolicies)),
		read(event, (api) => api.org())
	]);
	return { policies, org };
};

const isKey = (k: string): k is PolicyKey => Object.hasOwn(POLICY_VALUES, k);

export const actions: Actions = {
	/** Privilege actions (§15.2): the server decides which change needs a step-up, and keeps the lock-out guards (§12). */
	set: async (event) => {
		const t = event.locals.t.policies;
		const data = await event.request.formData();
		const key = field(data, 'key');
		const value = field(data, 'value');
		if (!isKey(key) || !(POLICY_VALUES[key] as readonly string[]).includes(value)) return invalid(t.invalid);
		return privileged(event, data, t.saved, (api) => api.change('PUT', `/policies/${key}`, { value }), {
			conflict: key === 'password_login' ? t.ssoAdminRequired : undefined
		});
	}
};
