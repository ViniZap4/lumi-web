import { error, fail, redirect } from '@sveltejs/kit';
import { type AdminVault, isSessionId, isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import type { Bundle } from '#lib/i18n/index.ts';
import { act, field, invalid, read, readOptional, signOut } from '#lib/server/api.ts';
import { generatePassword } from '#lib/server/password.ts';
import { confirmed, passwordProblem } from '#lib/rules.ts';
import type { Actions, PageServerLoad } from './$types';

type VaultRef = Pick<AdminVault, 'id' | 'slug' | 'name'>;

function userId(raw: string, t: Bundle): string {
	const id = raw.toLowerCase();
	if (!isUUID(id)) error(404, t.users.detail.notFound);
	return id;
}

export const load: PageServerLoad = async (event) => {
	const id = userId(event.params.id, event.locals.t);
	const [[user, sessions, vaults], activity] = await Promise.all([
		read(event, (api) =>
			Promise.all([api.user(id), api.sessions({ user: id, limit: 200 }), api.vaults({ user: id, limit: 200 })])
		),
		readOptional(event, (api) => api.audit({ user: id, limit: 12 }))
	]);
	return {
		user,
		sessions: sessions.items,
		sessionsMore: sessions.more,
		vaults: vaults.items,
		vaultsMore: vaults.more,
		activity: activity?.entries ?? null
	};
};

export const actions: Actions = {
	/** With "gerar", the panel picks a temporary password and returns it once, in this answer only (no-store). */
	password: async (event) => {
		const id = userId(event.params.id, event.locals.t);
		const data = await event.request.formData();
		const generate = field(data, 'mode') === 'gerar';
		const password = generate ? generatePassword() : field(data, 'password');
		const t = event.locals.t;
		const problem = passwordProblem(password, t);
		if (problem) return invalid(problem);
		if (!generate && password !== field(data, 'password_repeat')) return invalid(t.errors.rules.mismatch);
		const result = await act(event, t.users.detail.password.message, (api) =>
			api.setPassword(id, password)
		);
		return 'ok' in result && result.ok ? { ...result, generated: generate ? password : null } : result;
	},
	/** Force logout: every session of the user, on every device. */
	logoutAll: async (event) => {
		const id = userId(event.params.id, event.locals.t);
		let n = 0;
		const result = await act(event, '', async (api) => {
			n = await api.revokeUserSessions(id);
		});
		if ('ok' in result && result.ok) {
			return { ok: true, message: event.locals.t.users.detail.logout.message[n === 1 ? 'one' : 'other'].replace('{n}', String(n)) };
		}
		return result;
	},
	disable: (event) =>
		act(event, event.locals.t.users.detail.disableDialog.message, (api) =>
			api.disableUser(userId(event.params.id, event.locals.t))
		),
	enable: (event) => act(event, event.locals.t.users.detail.enabledMessage, (api) => api.enableUser(userId(event.params.id, event.locals.t))),
	/**
	 * The server_admin flag (SPEC-PARTE2 §10): lets the account sign in to this panel with its password. The API
	 * refuses to clear the last active server admin (409), whoever asks.
	 */
	serverAdmin: async (event) => {
		const id = userId(event.params.id, event.locals.t);
		const raw = field(await event.request.formData(), 'enabled');
		const t = event.locals.t.users.detail;
		if (raw !== 'true' && raw !== 'false') return invalid(t.admin.invalidValue);
		const enabled = raw === 'true';
		const result = await act(
			event,
			enabled ? t.admin.madeMessage : t.admin.removedMessage,
			(api) => api.setServerAdmin(id, enabled)
		);
		// Losing the flag ends this panel's own session too when it was that account's (the API revoked it).
		const self = event.locals.session;
		if (!enabled && 'ok' in result && result.ok && self?.meta.kind === 'session' && self.meta.userId === id) {
			signOut(event, self);
		}
		return result;
	},
	unlock: (event) =>
		act(event, event.locals.t.users.detail.unlockedMessage, (api) => api.unlockUser(userId(event.params.id, event.locals.t))),
	revokeSession: async (event) => {
		const session = field(await event.request.formData(), 'session');
		const t = event.locals.t.users.detail.revoke;
		if (!isSessionId(session)) return invalid(t.invalid);
		return act(event, t.message, (api) => api.revokeSession(session));
	},
	/**
	 * LGPD erasure (ADMIN.md). The typed username is checked here too, not only in the dialog. An owner of vaults is
	 * refused by the API with 409 sole_admin_vaults unless the second, explicit acknowledgement came along.
	 */
	delete: async (event) => {
		const id = userId(event.params.id, event.locals.t);
		const data = await event.request.formData();
		const t = event.locals.t.users.detail.delete;
		const user = await read(event, (api) => api.user(id));
		if (!confirmed(field(data, 'confirm'), user.username)) {
			return invalid(t.typeError);
		}
		const withVaults = field(data, 'delete_owned_vaults') === 'true';
		const result = await act(
			event,
			fmt(t.message, { name: user.username }),
			(api) => api.deleteUser(id, withVaults),
			{},
			async (err) => {
				if (err.kind !== 'soleAdminVaults') return undefined;
				const ids = (err.details.vaultIds ?? []).slice(0, 50);
				const vaults: VaultRef[] = await read(event, (api) =>
					Promise.all(
						ids.map((v) =>
							api.vault(v).then(
								(x) => ({ id: x.id, slug: x.slug, name: x.name }),
								() => ({ id: v, slug: v, name: '' })
							)
						)
					)
				);
				return fail(409, {
					ok: false,
					message: fmt(t.refused, {
						name: user.username,
						vaults: event.locals.t.users.detail.delete.vaults[vaults.length === 1 ? 'one' : 'other'].replace('{n}', String(vaults.length))
					}),
					soleAdminVaults: vaults
				});
			}
		);
		if ('ok' in result && result.ok) redirect(303, `/usuarios?apagado=${encodeURIComponent(user.username)}`);
		return result;
	}
};
