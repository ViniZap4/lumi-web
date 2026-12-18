import { isUUID } from '#lib/admin.ts';
import { fmt } from '#lib/i18n/format.ts';
import type { Bundle } from '#lib/i18n/index.ts';
import { confirmed } from '#lib/rules.ts';
import { type Context, field, invalid, privileged, read, readOptional } from '#lib/server/api.ts';
import {
	TRUST_LEVELS,
	expiryDay,
	fingerprintShape,
	hostOf,
	normalizeKey,
	parseAllowed,
	parseCeiling,
	parseExpiry,
	peerURL,
	trustPatch,
	type Trust,
	type TrustLevel
} from '#lib/trust.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Trusted servers, federation v2 (SPEC-ENTERPRISE §14.2, §14.4, §14.6; wave E6). Every route may be
 * missing on an older server: a 404 shows a notice instead of failing. Health and the book names are secondary reads.
 */
export const load: PageServerLoad = async (event) => {
	const list = await read(event, (api) => api.trustedServers());
	if (list === null) return { available: false as const };
	const [health, feds] = await Promise.all([
		readOptional(event, (api) => api.federationHealth()),
		readOptional(event, (api) => api.federations({ limit: 200 }))
	]);
	const books: Record<string, string> = {};
	for (const f of feds?.items ?? []) books[f.vault.id] = f.vault.slug;
	return { available: true as const, trusts: list.items, self: list.self, health, books };
};

async function find(event: Context, id: string): Promise<Trust | null> {
	const list = await read(event, (api) => api.trustedServers());
	return list?.items.find((t) => t.id === id) ?? null;
}

type Settings = { level: TrustLevel; ceiling: string[] | null; allowedSubjects: string[] | null; expiresAt: string | null; orgName: string };

/** The level, ceiling, subjects, expiry and name fields shared by approve and change; a string is the refusal. */
function settings(data: FormData, peer: string, t: Bundle['trust']['form'], current: Trust | null = null): Settings | string {
	const level = field(data, 'trust_level');
	if (!(TRUST_LEVELS as readonly string[]).includes(level)) return t.badLevel;
	const ceiling = parseCeiling(field(data, 'ceiling_mode'), data.getAll('ceiling').filter((v): v is string => typeof v === 'string'));
	if (ceiling !== null && !Array.isArray(ceiling)) return t.badCeiling;
	const allowed = parseAllowed(field(data, 'allowed_subjects'), peer);
	if (allowed !== null && !Array.isArray(allowed)) return allowed.error === 'tooMany' ? t.tooManySubjects : fmt(t.badSubjects, { entry: allowed.error.slice(0, 80) });
	// An unchanged expiry stays as it is, even in the past (an expired trust keeps its date until renewed).
	const day = field(data, 'expires').trim();
	const expiry = current && day !== '' && day === expiryDay(current.expiresAt) ? current.expiresAt : parseExpiry(day);
	if (expiry !== null && typeof expiry !== 'string') return expiry.error === 'past' ? t.pastExpiry : t.badExpiry;
	const orgName = field(data, 'org_name').trim();
	if ([...orgName].length > 200) return t.orgNameLong;
	return { level: level as TrustLevel, ceiling, allowedSubjects: allowed, expiresAt: expiry, orgName };
}

export const actions: Actions = {
	/**
	 * Approves a peer (§14.2): the operator typed the fingerprint they compared out of band; the server checks it against
	 * the key and refuses a mismatch (`409 fingerprint_mismatch`). Step-up; an organization is required.
	 */
	approve: async (event) => {
		const t = event.locals.t.trust.form;
		const data = await event.request.formData();
		const url = peerURL(field(data, 'url'));
		if (url === null) return invalid(t.badUrl);
		const typed = field(data, 'fingerprint');
		if (!fingerprintShape(typed)) return invalid(t.badFingerprint);
		const key = normalizeKey(field(data, 'public_key'));
		if (key === null) return invalid(t.badKey);
		const s = settings(data, url, t);
		if (typeof s === 'string') return invalid(s);
		return privileged(event, data, fmt(t.approved, { host: hostOf(url) }), (api) =>
			api.approveTrust({ url, fingerprint: typed.trim(), publicKey: key || undefined, ...s, orgName: s.orgName || undefined })
		);
	},

	/** Level, ceiling, allowed subjects, expiry and name; only what changed is sent. Step-up (§15.2 reading). */
	update: async (event) => {
		const t = event.locals.t.trust.form;
		const data = await event.request.formData();
		const id = field(data, 'trust').toLowerCase();
		if (!isUUID(id)) return invalid(t.gone);
		const current = await find(event, id);
		if (!current || current.status === 'revoked') return invalid(t.gone);
		const s = settings(data, current.url, t, current);
		if (typeof s === 'string') return invalid(s);
		const patch = trustPatch(current, s);
		if (Object.keys(patch).length === 0) return invalid(t.nothing);
		return privileged(event, data, fmt(t.updated, { host: hostOf(current.url) }), (api) => api.updateTrust(id, patch), {
			notFound: t.gone
		});
	},

	/** Severs every link with the peer (§14.4). The host is the typed confirmation, checked here too. Step-up. */
	revoke: async (event) => {
		const t = event.locals.t.trust;
		const data = await event.request.formData();
		const id = field(data, 'trust').toLowerCase();
		if (!isUUID(id)) return invalid(t.form.gone);
		const current = await find(event, id);
		if (!current || current.status === 'revoked') return invalid(t.form.gone);
		if (!confirmed(field(data, 'confirm'), hostOf(current.url))) return invalid(t.revokeDialog.typeError);
		return privileged(event, data, fmt(t.revokeDialog.message, { host: hostOf(current.url) }), (api) => api.revokeTrust(id), {
			notFound: t.form.gone
		});
	},

	/**
	 * Pins a new key (§14.4). Key and fingerprint are both typed by the operator; the unverified pending key is never
	 * used, so a key anyone could have posted is never pinned from the panel. Step-up.
	 */
	repin: async (event) => {
		const t = event.locals.t.trust;
		const data = await event.request.formData();
		const id = field(data, 'trust').toLowerCase();
		if (!isUUID(id)) return invalid(t.form.gone);
		const key = normalizeKey(field(data, 'public_key'));
		if (!key) return invalid(t.form.badKey);
		const typed = field(data, 'fingerprint');
		if (!fingerprintShape(typed)) return invalid(t.form.badFingerprint);
		const current = await find(event, id);
		if (!current || current.status === 'revoked') return invalid(t.form.gone);
		return privileged(event, data, fmt(t.repinDialog.message, { host: hostOf(current.url) }), (api) =>
			api.repinTrust(id, { publicKey: key, fingerprint: typed.trim() }), { notFound: t.form.gone }
		);
	}
};
