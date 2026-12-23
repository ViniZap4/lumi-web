import { type ActionFailure, fail } from '@sveltejs/kit';
import { type AdminClient, AdminError, isUUID } from '../admin.ts';
import { fmt } from '../i18n/format.ts';
import { type ProviderDetail, type ProviderField, decodeProvider } from '../providers.ts';
import { confirmed } from '../rules.ts';
import { type Context, type Failure, field, invalid, privileged, read } from './api.ts';

/** The server's `detail` of a 422 `invalid` (internal/sso/admin.go) → the form field it is about. */
const DETAIL_FIELDS: readonly [RegExp, ProviderField][] = [
	[/^slug\b/, 'slug'],
	[/^display_name\b/, 'name'],
	[/^issuer\b/, 'issuer'],
	[/^discovery_url\b/, 'discovery_url'],
	[/^client_id\b/, 'client_id'],
	[/^client_secret\b/, 'client_secret'],
	[/^scopes\b/, 'scopes']
];

/**
 * A refused provider change, in words. The server's own text is never repeated: the request carried a client secret, so
 * nothing that came back with it goes to a page or a toast. Other failures (offline, rate limit) keep the shared copy.
 */
export function providerFailure(event: Context) {
	return (error: AdminError): ActionFailure<Failure> | undefined => {
		const t = event.locals.t.providers;
		const code = error.details.code ?? '';
		const status = error.status ?? 502;
		if (error.kind === 'notFound') return fail(404, { ok: false, message: t.invalid });
		if (error.kind !== 'conflict' && error.kind !== 'unprocessable' && error.kind !== 'invalid') return undefined;
		if (code === 'rule_domain_invalid' || code === 'rule_domain_duplicate') return fail(status, { ok: false, message: t.errors[code], field: 'domain' });
		if (code === 'slug_taken') return fail(status, { ok: false, message: t.errors.slug_taken, field: 'slug' });
		if (code && code !== 'invalid' && Object.hasOwn(t.errors, code)) {
			return fail(status, { ok: false, message: t.errors[code as keyof typeof t.errors] });
		}
		const hit = DETAIL_FIELDS.find(([re]) => re.test(error.details.detail ?? ''))?.[1];
		if (hit) return fail(status, { ok: false, message: t.fields[hit], field: hit });
		return fail(status, { ok: false, message: error.kind === 'conflict' ? t.errors.conflict : t.errors.invalid });
	};
}

export async function findProvider(event: Context, id: string): Promise<ProviderDetail | null> {
	if (!isUUID(id)) return null;
	return read(event, (api) => api.optional(`/providers/${id.toLowerCase()}`, decodeProvider));
}

/** Enabling or disabling a provider is a privilege action (§15.2); disabling ends its sessions (§9.8). */
export async function toggleProvider(event: Context, data: FormData, id: string) {
	const t = event.locals.t.providers;
	const p = await findProvider(event, id);
	if (!p) return invalid(t.invalid);
	// The dialog says which way it goes, so a second press or a stale page never flips it back.
	const enabled = field(data, 'enabled') === 'true';
	return privileged(
		event,
		data,
		fmt(enabled ? t.enabledMsg : t.disabledMsg, { name: p.name || p.slug }),
		(api) => api.change('PATCH', `/providers/${p.id}`, { enabled }),
		{},
		providerFailure(event)
	);
}

export async function deleteProvider(event: Context, data: FormData, id: string) {
	const t = event.locals.t.providers;
	const p = await findProvider(event, id);
	if (!p) return invalid(t.invalid);
	if (!confirmed(field(data, 'confirm'), p.slug)) return invalid(t.typeError);
	return privileged(
		event,
		data,
		fmt(t.deletedMsg, { name: p.name || p.slug }),
		(api) => api.change('DELETE', `/providers/${p.id}`),
		{},
		providerFailure(event)
	);
}

/**
 * Whether the server has `POST /providers/{id}/test`. A GET on it never runs the test: a server that knows the path
 * answers 405 and an older one 404.
 */
export async function hasProviderTest(api: AdminClient, id: string): Promise<boolean> {
	try {
		await api.probe(`/providers/${id}/test`);
		return true;
	} catch (e) {
		if (e instanceof AdminError && e.kind === 'unauthorized') throw e;
		return e instanceof AdminError && e.status === 405;
	}
}
