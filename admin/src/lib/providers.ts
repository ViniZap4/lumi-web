/**
 * Identity providers in the panel (SPEC-ENTERPRISE §9.1, §9.6, §10.4; admin-v1.yaml Provider, Mapping): decoders, the
 * presets of the setup form and how a form becomes a request body. Pure, so the rules are tested without a browser.
 * The client secret only ever travels from the form to the API: no decoder reads one, and no error carries one.
 */

import { type ProviderMark, providerMark } from './provider-marks.gen.ts';

export const PRESETS = ['microsoft', 'google', 'keycloak', 'authentik', 'github', 'oidc'] as const;
export type Preset = (typeof PRESETS)[number];
export const isPreset = (v: unknown): v is Preset => (PRESETS as readonly unknown[]).includes(v);

export interface ProviderDetail {
	readonly id: string;
	readonly slug: string;
	readonly name: string;
	readonly kind: 'oidc' | 'github';
	readonly issuer: string;
	readonly discoveryUrl: string;
	readonly clientId: string;
	readonly secretSet: boolean;
	readonly scopes: readonly string[];
	readonly enabled: boolean;
	readonly secretUnreadable: boolean;
	readonly callbackUrl: string;
	readonly onlySignIn: number;
	readonly preset: Preset;
	readonly tenant: string;
	/** `allowed_tenants`, which every login enforces whatever the issuer is. */
	readonly tenants: readonly string[];
	readonly hostedDomain: string;
	readonly domains: readonly string[];
	readonly orgs: readonly string[];
	readonly jit: boolean;
	readonly jitUnrestricted: boolean;
	readonly role: 'member' | 'guest';
	readonly groupsClaim: string;
	readonly usernameClaim: string;
	readonly emailLinking: boolean;
	readonly trustIdpMfa: boolean;
	readonly allowAdminLogin: boolean;
	readonly icon: ProviderMark;
	/** Whether who gets no account leaves a request; null on a server without them. */
	readonly accessRequests: boolean | null;
	/** Who gets in, by domain; null on a server without the rules. */
	readonly rules: DomainRules | null;
}

export const RULE_ACTIONS = ['create', 'ask', 'block'] as const;
export type RuleAction = (typeof RULE_ACTIONS)[number];
export interface DomainRule {
	/** ASCII, as the server compares it. */
	readonly domain: string;
	readonly action: RuleAction;
	readonly groups: readonly string[];
}
export interface DomainRules {
	readonly unmatched: 'ask' | 'block';
	readonly items: readonly DomainRule[];
}
/** The server's own caps. */
export const MAX_RULES = 200;
export const MAX_RULE_GROUPS = 20;

function decodeRules(v: unknown): DomainRules | null {
	if (v === undefined || v === null) return null;
	const o = object(v);
	// Read as empty, the next save would erase the rules that are there.
	if (!Array.isArray(o.items)) throw new Error('rules');
	const items = o.items.map((x): DomainRule => {
		const r = object(x);
		const action = RULE_ACTIONS.find((a) => a === r.action);
		// Shown as anything else, saving would change what it does.
		if (!action) throw new Error('rule');
		return { domain: str(r.domain), action, groups: strings(r.group_ids).map((g) => g.toLowerCase()) };
	});
	return { unmatched: o.unmatched === 'block' ? 'block' : 'ask', items };
}
export const rulesBody = (r: DomainRules) => ({ unmatched: r.unmatched, items: r.items.map((x) => ({ domain: x.domain, action: x.action, group_ids: x.action === 'create' ? x.groups : [] })) });

/** A typed domain in the ASCII form the server compares; null when it is none. `@exemplo.com` is fine, an address or an address bar is not. */
export function asciiDomain(raw: string): string | null {
	const d = raw.trim().replace(/^@/, '');
	if (!d || /[\s/\\?#:%@*]/.test(d)) return null;
	try {
		const host = new URL(`https://${d}/`).hostname;
		return DOMAIN.test(host) && !/^[0-9.]+$/.test(host) ? host : null;
	} catch {
		return null;
	}
}
const VENDOR_MARK: Record<string, ProviderMark> = { entra: 'microsoft', google: 'google' };

export interface ProviderMapping {
	readonly id: string;
	readonly claim: string;
	readonly value: string;
	readonly groupId: string;
}

export type RawConfig = Readonly<Record<string, unknown>>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Microsoft's directory for every personal account: as a restriction it restricts nobody. */
export const PERSONAL_TENANT = '9188040d-6c67-4c5b-b112-36a304b66dad';
const ENTRA_HOST = /^https:\/\/login\.(microsoftonline\.(com|us)|partner\.microsoftonline\.cn)\//i;
const ENTRA_ISSUER = /^https:\/\/login\.microsoftonline\.com\/([0-9a-f-]{36})\/v2\.0$/i;
export const GOOGLE_ISSUER = 'https://accounts.google.com';
export const entraIssuer = (tenant: string): string => `https://login.microsoftonline.com/${tenant}/v2.0`;

function object(v: unknown): Record<string, unknown> {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('object');
	return v as Record<string, unknown>;
}
function str(v: unknown): string {
	if (typeof v !== 'string') throw new Error('string');
	return v;
}
const opt = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
function uuid(v: unknown): string {
	const s = str(v);
	if (!UUID.test(s)) throw new Error('uuid');
	return s.toLowerCase();
}

/**
 * The form a saved provider opens with. A Microsoft or Google provider whose issuer the preset would not write (several
 * directories, a national cloud) opens as "oidc", so saving never rewrites an issuer nobody asked to change.
 */
export function presetOf(kind: string, vendor: string, issuer: string): Preset {
	if (kind === 'github') return 'github';
	if (vendor === 'entra') return UUID.test(ENTRA_ISSUER.exec(issuer)?.[1] ?? '') ? 'microsoft' : 'oidc';
	if (vendor === 'google') return issuer === GOOGLE_ISSUER ? 'google' : 'oidc';
	return vendor === 'keycloak' || vendor === 'authentik' ? vendor : 'oidc';
}

/** GET /providers/{id}. Only named fields are kept: anything else the server might add never reaches a page. */
export function decodeProvider(raw: unknown): ProviderDetail {
	const o = object(raw);
	const c = o.config === null || o.config === undefined ? {} : object(o.config);
	const kind = o.kind === 'github' ? 'github' : 'oidc';
	const issuer = opt(o.issuer);
	const preset = presetOf(kind, opt(c.vendor), issuer);
	return {
		id: uuid(o.id),
		slug: str(o.slug),
		name: opt(o.display_name),
		kind,
		issuer,
		discoveryUrl: opt(o.discovery_url),
		clientId: opt(o.client_id),
		secretSet: o.client_secret_set === true,
		scopes: strings(o.scopes),
		enabled: o.enabled === true,
		secretUnreadable: o.status === 'secret_unavailable',
		callbackUrl: opt(o.callback_url),
		onlySignIn: typeof o.only_sign_in_accounts === 'number' ? o.only_sign_in_accounts : 0,
		preset,
		tenant: preset === 'microsoft' ? (ENTRA_ISSUER.exec(issuer)?.[1] ?? '').toLowerCase() : '',
		tenants: strings(c.allowed_tenants),
		hostedDomain: opt(c.hosted_domain),
		domains: strings(c.allowed_email_domains),
		orgs: strings(c.allowed_orgs),
		jit: c.jit === true,
		jitUnrestricted: c.jit_unrestricted === true,
		role: c.default_org_role === 'guest' ? 'guest' : 'member',
		groupsClaim: opt(c.groups_claim),
		usernameClaim: opt(c.username_claim),
		emailLinking: c.email_linking === true,
		trustIdpMfa: c.trust_idp_mfa === true,
		allowAdminLogin: c.allow_admin_login === true,
		icon: typeof o.icon === 'string' ? providerMark({ icon: o.icon, kind }) : (VENDOR_MARK[opt(c.vendor)] ?? providerMark({ kind })),
		accessRequests: typeof o.access_requests === 'boolean' ? o.access_requests : null,
		rules: decodeRules(o.rules)
	};
}

/** The stored `config` as it is, for the BFF only: PATCH replaces the whole object, so unknown keys go back untouched. */
export function decodeRawConfig(raw: unknown): RawConfig {
	const c = object(raw).config;
	return c === null || c === undefined ? {} : object(c);
}

export function decodeMappings(raw: unknown): ProviderMapping[] {
	const items = object(raw).items;
	if (!Array.isArray(items)) throw new Error('array');
	return items.map((x) => {
		const o = object(x);
		return { id: uuid(o.id), claim: str(o.claim), value: str(o.value), groupId: uuid(o.group_id) };
	});
}

// ---- connection test ------------------------------------------------------------------------

export interface ProviderCheck {
	readonly id: string;
	readonly ok: boolean;
	readonly code: string | null;
}
export interface ProviderTest {
	readonly ok: boolean;
	readonly checks: readonly ProviderCheck[];
}

/**
 * The checks a provider goes through, in order. The server stops at the first failure and lists only what ran; GitHub has
 * no OIDC document, so it answers `discovery` alone.
 */
export function pendingChecks(kind: ProviderDetail['kind'], test: ProviderTest): string[] {
	if (kind === 'github' || test.checks.every((c) => c.ok)) return [];
	return ['discovery', 'issuer', 'jwks'].filter((id) => !test.checks.some((c) => c.id === id));
}

/** POST /providers/{id}/test. Ids and codes are short tokens: anything longer is dropped, so no response text shows. */
export function decodeTest(raw: unknown): ProviderTest {
	const o = object(raw);
	const token = (v: unknown) => (typeof v === 'string' && /^[a-z0-9_]{1,40}$/.test(v) ? v : null);
	const checks = (Array.isArray(o.checks) ? o.checks : []).slice(0, 8).map((x) => {
		const c = object(x);
		return { id: token(c.id) ?? '?', ok: c.ok === true, code: token(c.code) };
	});
	// A result with nothing checked, or with a failure in it, is never a pass.
	return { ok: o.ok === true && checks.length > 0 && checks.every((c) => c.ok), checks };
}

// ---- the form ---------------------------------------------------------------------------------

/** Field names that have a message in `providers.fields`; also the names the form focuses on a refusal. */
export type ProviderField =
	| 'name' | 'client_id' | 'client_secret' | 'tenant' | 'hosted_domain' | 'issuer' | 'discovery_url' | 'domains'
	| 'tenant_personal' | 'issuer_personal' | 'link_domains' | 'orgs' | 'slug' | 'scopes' | 'groups_claim' | 'username_claim';

export type Parsed = { ok: true; name: string; body: Record<string, unknown> } | { ok: false; field: ProviderField };

const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const DOMAIN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const GH_ORG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const CLAIM = /^[\x21-\x7e]{1,128}$/;
/** RFC 6749 scope-token. */
const SCOPE = /^[\x21\x23-\x5b\x5d-\x7e]{1,128}$/;
const BASE_SCOPES = new Set(['openid', 'email', 'profile']);
/** The server caps the list at 16; the three base scopes are always sent. */
const MAX_SCOPES = 13;

export const splitList = (raw: string): string[] => [...new Set(raw.split(/[\s,;]+/).filter(Boolean))];
/** Scopes beyond the three the server always asks for. */
export const extraScopes = (s: readonly string[]): string[] => s.filter((x) => !BASE_SCOPES.has(x));

function httpsURL(raw: string, bare: boolean): boolean {
	try {
		const u = new URL(raw);
		return u.protocol === 'https:' && !u.username && !u.password && !/\s/.test(raw) && (!bare || !/[?#]/.test(raw));
	} catch {
		return false;
	}
}

/** `microsoft`, then `microsoft-2`…: a free identifier for a new provider. */
export function freeSlug(base: string, taken: readonly string[]): string {
	const used = new Set(taken);
	if (!used.has(base)) return base;
	let n = 2;
	while (used.has(`${base}-${n}`)) n++;
	return `${base}-${n}`;
}

/** Each vendor's own restriction and the form that shows it. */
const RESTRICTIONS = [['allowed_tenants', 'microsoft'], ['hosted_domain', 'google'], ['allowed_orgs', 'github']] as const;
const foreign = (preset: Preset) => RESTRICTIONS.filter(([, owner]) => owner !== preset);

export interface Restriction {
	readonly key: (typeof RESTRICTIONS)[number][0];
	readonly value: string;
}
/** Restrictions saved on this provider that its form has no field for: shown, and removable, never silently kept. */
export function hiddenRestrictions(p: Pick<ProviderDetail, 'preset' | 'tenants' | 'hostedDomain' | 'orgs'>): Restriction[] {
	const value = { allowed_tenants: p.tenants.join(', '), hosted_domain: p.hostedDomain, allowed_orgs: p.orgs.join(', ') };
	return foreign(p.preset).flatMap(([key]) => (value[key] ? [{ key, value: value[key] }] : []));
}

const PUBLIC_MAIL =
	/^(?:(?:gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|protonmail|gmx|mail|zoho|yandex|qq|163)\.com|(?:outlook|hotmail|yahoo|uol|bol|terra|ig)\.com\.br|proton\.me|gmx\.net)$/;
/** Domains in a typed list where anybody can open a mailbox: as a restriction they let everybody in. */
export const publicMail = (raw: string): string[] => splitList(raw.toLowerCase()).map((d) => d.replace(/^@/, '')).filter((d) => PUBLIC_MAIL.test(d));

/** The form input a refusal is about. */
export const inputFor = (f: ProviderField): string =>
	f === 'link_domains' ? 'domains' : f === 'tenant_personal' ? 'tenant' : f === 'issuer_personal' ? 'issuer' : f;

const VENDORS: Partial<Record<Preset, string>> = { microsoft: 'entra', google: 'google', keycloak: 'keycloak', authentik: 'authentik', oidc: 'generic' };

/**
 * A submitted form as the body of POST (`current` null) or PATCH. On an edit, `config` starts from the stored object and
 * only the keys this form shows change (§9.1: PATCH replaces it whole). A blank secret is left out: unchanged.
 */
export function parseProvider(get: (name: string) => string, preset: Preset, current: RawConfig | null, savedIssuer = ''): Parsed {
	const creating = current === null;
	const val = (n: string) => get(n).trim();
	const on = (n: string) => get(n) === 'on';
	const bad = (field: ProviderField): Parsed => ({ ok: false, field });
	const body: Record<string, unknown> = {};
	const config: Record<string, unknown> = { ...(current ?? {}) };
	const put = (key: string, value: unknown) => {
		if (value === '' || value === false || (Array.isArray(value) && value.length === 0)) delete config[key];
		else config[key] = value;
	};

	const name = val('name');
	if (!name || [...name].length > 120 || /\p{Cc}/u.test(name)) return bad('name');
	body.display_name = name;

	if (preset === 'microsoft') {
		const tenant = val('tenant').toLowerCase();
		if (!UUID.test(tenant)) return bad('tenant');
		if (tenant === PERSONAL_TENANT) return bad('tenant_personal');
		body.issuer = entraIssuer(tenant);
		put('allowed_tenants', [tenant]);
	} else if (preset === 'google') {
		if (creating) body.issuer = GOOGLE_ISSUER;
		const hd = val('hosted_domain').toLowerCase();
		if (hd && !DOMAIN.test(hd)) return bad('hosted_domain');
		put('hosted_domain', hd);
	} else if (preset === 'github') {
		const orgs = splitList(val('orgs'));
		if (orgs.length > 50 || !orgs.every((x) => GH_ORG.test(x))) return bad('orgs');
		put('allowed_orgs', orgs);
	} else {
		const issuer = val('issuer');
		if (!httpsURL(issuer, true)) return bad('issuer');
		if (ENTRA_HOST.test(issuer) && issuer.toLowerCase().includes(PERSONAL_TENANT)) return bad('issuer_personal');
		body.issuer = issuer;
		// Pointed at someone else's address, it is no longer that vendor: its rules must not be read into the new one.
		if (issuer !== savedIssuer && ((config.vendor === 'entra' && !ENTRA_HOST.test(issuer)) || (config.vendor === 'google' && issuer !== GOOGLE_ISSUER))) {
			config.vendor = 'generic';
			// The server forces this one for Entra; elsewhere it names a claim that no token carries, and every login fails.
			if (config.stable_subject === 'entra_oid') delete config.stable_subject;
		}
		if (preset === 'oidc') {
			const discovery = val('discovery_url');
			if (discovery && !httpsURL(discovery, false)) return bad('discovery_url');
			if (discovery || !creating) body.discovery_url = discovery;
		}
	}
	if (get('drop_restrictions') === 'on') for (const [key] of foreign(preset)) delete config[key];
	if (creating) {
		body.kind = preset === 'github' ? 'github' : 'oidc';
		if (VENDORS[preset]) config.vendor = VENDORS[preset];
		const slug = val('slug') || preset;
		if (!SLUG.test(slug)) return bad('slug');
		body.slug = slug;
		// Saved off: the callback URL has to reach the provider's console first.
		body.enabled = false;
	}

	const clientId = val('client_id');
	if (!clientId || clientId.length > 512 || /\s/.test(clientId)) return bad('client_id');
	body.client_id = clientId;
	const secret = val('client_secret');
	if (new TextEncoder().encode(secret).length > 4096 || (creating && !secret)) return bad('client_secret');
	if (secret) body.client_secret = secret;

	const domains = splitList(val('domains').toLowerCase()).map((d) => d.replace(/^@/, ''));
	if (domains.length > 50 || !domains.every((d) => DOMAIN.test(d))) return bad('domains');
	put('allowed_email_domains', domains);
	put('email_linking', on('email_linking'));
	if (on('email_linking') && domains.length === 0) return bad('link_domains');

	put('jit', on('jit'));
	// The role shows only with an organization; without the field the stored one stays.
	const role = get('role');
	if (role === 'member' || role === 'guest') put('default_org_role', role);

	if (preset !== 'github') {
		const username = val('username_claim');
		if (username && !CLAIM.test(username)) return bad('username_claim');
		put('username_claim', username);
		const groups = val('groups_claim');
		if (groups && !CLAIM.test(groups)) return bad('groups_claim');
		put('groups_claim', groups);
		put('trust_idp_mfa', on('trust_idp_mfa'));
		const scopes = extraScopes(splitList(val('scopes')));
		if (scopes.length > MAX_SCOPES || !scopes.every((s) => SCOPE.test(s))) return bad('scopes');
		if (scopes.length || !creating) body.scopes = scopes;
	}
	put('allow_admin_login', on('allow_admin_login'));

	body.config = config;
	return { ok: true, name, body };
}

/** Nobody new can get in: neither account creation nor linking by e-mail is on (§10.1). */
export const onlyLinked = (p: Pick<ProviderDetail, 'jit' | 'emailLinking'>): boolean => !p.jit && !p.emailLinking;
