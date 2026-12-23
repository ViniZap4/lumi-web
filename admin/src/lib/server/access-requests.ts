import { type ActionFailure, fail } from '@sveltejs/kit';
import { type AdminClient, AdminError, isUUID } from '../admin.ts';
import { fmt } from '../i18n/format.ts';
import { type Context, type Failure, field, invalid, privileged } from './api.ts';
import { forgetFeatures } from './features.ts';

/** The codes about a field of the form → its name. */
const FIELD_OF: Readonly<Record<string, string>> = {
	username_taken: 'username', username_reserved: 'username', username_exhausted: 'username', username_invalid: 'username',
	server_admin_links_itself: 'user', user_has_identity: 'user', user_disabled: 'user', unknown_user: 'user', unknown_group: 'group'
};

/** A refused decision, in words; the server's own text is never repeated. The rest (offline, password, rate) keeps the shared copy. */
function requestFailure(event: Context) {
	return (error: AdminError): ActionFailure<Failure> | undefined => {
		const t = event.locals.t.requests.errors;
		if (error.kind === 'notFound') return fail(404, { ok: false, message: t.gone });
		if (error.kind !== 'conflict' && error.kind !== 'unprocessable' && error.kind !== 'invalid') return undefined;
		const said = error.details.code ?? '';
		const code = said === 'invalid' && /username/.test(error.details.detail ?? '') ? 'username_invalid' : said;
		const status = error.status ?? 502;
		if (code !== 'gone' && code !== 'conflict' && code !== 'invalid' && Object.hasOwn(t, code)) {
			const about = FIELD_OF[code];
			return fail(status, { ok: false, message: t[code as keyof typeof t], ...(about ? { field: about } : {}) });
		}
		return fail(status, { ok: false, message: error.kind === 'conflict' ? t.conflict : t.invalid });
	};
}

/** Every decision asks for a step-up. The count in the menu is read again afterwards, also when someone else was faster. */
async function decide(event: Context, data: FormData, message: string, run: (api: AdminClient, path: string) => Promise<unknown>) {
	const id = field(data, 'request').toLowerCase();
	if (!isUUID(id)) return invalid(event.locals.t.requests.errors.gone);
	try {
		return await privileged(event, data, message, (api) => run(api, `/sso/requests/${id}`), {}, requestFailure(event));
	} finally {
		forgetFeatures(event.locals.session?.id ?? '');
	}
}

const username = (raw: unknown): string => {
	const u = (raw as { user?: { username?: unknown } } | null)?.user?.username;
	return typeof u === 'string' ? u : '';
};

export async function approve(event: Context & { request: Request }) {
	const t = event.locals.t.requests;
	const data = await event.request.formData();
	const typed = field(data, 'username').trim().toLowerCase();
	if (!/^[a-z0-9](?:[a-z0-9._-]{0,30}[a-z0-9])?$/.test(typed)) return invalid(t.errors.username_invalid, { field: 'username' });
	const groups = [...new Set(data.getAll('group').filter((g): g is string => typeof g === 'string').map((g) => g.toLowerCase()))];
	if (!groups.every(isUUID)) return invalid(t.errors.unknown_group, { field: 'group' });
	// Untouched, the name is the server's to give: the one it suggested may have been taken meanwhile.
	const body = { ...(typed === field(data, 'suggested') ? {} : { username: typed }), ...(groups.length ? { group_ids: groups } : {}) };
	let made = '';
	const result = await decide(event, data, '', async (api, path) => {
		made = username(await api.send('POST', `${path}/approve`, body, (raw) => raw)) || typed;
	});
	return 'ok' in result ? { ...result, message: fmt(t.create.message, { name: made }) } : result;
}

/** The link waits for its owner, so the answer says who has to confirm and until when; the page shows it. */
export async function link(event: Context & { request: Request }) {
	const t = event.locals.t.requests;
	const data = await event.request.formData();
	const chosen = field(data, 'user');
	const user = (chosen === '' || chosen === 'other' ? field(data, 'other') : chosen).toLowerCase();
	if (!isUUID(user)) return invalid(t.link.pick, { field: 'user' });
	let linked = { username: '', expiresAt: '' };
	const result = await decide(event, data, '', async (api, path) => {
		const raw = await api.send('POST', `${path}/link`, { user_id: user }, (r) => r);
		const until = (raw as { link?: { expires_at?: unknown } } | null)?.link?.expires_at;
		linked = { username: username(raw), expiresAt: typeof until === 'string' ? until : '' };
	});
	return 'ok' in result ? { ...result, linked } : result;
}

export async function block(event: Context & { request: Request }) {
	return decide(event, await event.request.formData(), event.locals.t.requests.blockDialog.message, (api, path) => api.change('POST', `${path}/block`));
}
export async function unblock(event: Context & { request: Request }) {
	return decide(event, await event.request.formData(), event.locals.t.requests.unblockDialog.message, (api, path) => api.change('POST', `${path}/unblock`));
}
export async function forget(event: Context & { request: Request }) {
	return decide(event, await event.request.formData(), event.locals.t.requests.forgetDialog.message, (api, path) => api.change('DELETE', path));
}
