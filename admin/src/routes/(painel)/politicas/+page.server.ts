import { MFA_POLICY, PASSWORD_LOGIN, decodePolicies } from '#lib/enterprise.ts';
import { field, invalid, privileged, read } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Server policies (SPEC-ENTERPRISE §12, §13.2, §15.1; SPEC-ADMIN §3.9 `server_settings`). The settings routes arrive
 * with later server waves: a 404 shows a notice instead of failing.
 */
export const load: PageServerLoad = async (event) => {
	const [settings, org] = await Promise.all([
		read(event, (api) => api.optional('/settings', decodePolicies)),
		read(event, (api) => api.org())
	]);
	return { available: settings !== null, settings: settings ?? {}, org };
};

export const actions: Actions = {
	/** password_login and mfa changes are privilege actions (§15.2); the lock-out guards stay on the server (§12). */
	set: async (event) => {
		const t = event.locals.t.policies;
		const data = await event.request.formData();
		const key = field(data, 'key');
		const value = field(data, 'value');
		const ok =
			(key === 'password_login' && (PASSWORD_LOGIN as readonly string[]).includes(value)) ||
			(key === 'mfa' && (MFA_POLICY as readonly string[]).includes(value));
		if (!ok) return invalid(t.invalid);
		return privileged(event, data, t.saved, (api) => api.change('PATCH', '/settings', { [key]: value }), {
			conflict: key === 'password_login' ? t.ssoAdminRequired : undefined
		});
	}
};
