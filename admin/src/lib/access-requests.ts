/**
 * Requests of people who signed in with an identity provider and have no account (the SSO access requests of the admin
 * API). What the provider said about them is data from outside: only named fields are kept, always shown as text.
 */
import { type ProviderMark, providerMark } from './provider-marks.gen.ts';

export const REQUEST_STATES = ['pending', 'linking', 'blocked'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

export interface AccessRequest {
	readonly id: string;
	readonly provider: { readonly id: string; readonly name: string; readonly icon: ProviderMark };
	/** Empty when the provider said none; as shown, it proves something only with `emailVerified`. */
	readonly email: string;
	readonly emailVerified: boolean;
	readonly domain: string;
	readonly name: string;
	readonly username: string;
	/** The end of the identifier at the provider: the API never gives the whole. */
	readonly subject: string;
	readonly attempts: number;
	readonly firstSeenAt: string;
	readonly lastSeenAt: string;
	readonly state: RequestState;
	/** Accounts with the same verified e-mail: a hint for the admin. */
	readonly candidates: readonly Person[];
	/** A link that waits for its owner. */
	readonly link: { readonly user: Person; readonly expiresAt: string } | null;
}
export interface Person {
	readonly id: string;
	readonly username: string;
	readonly name: string;
}
export interface RequestPage {
	readonly items: readonly AccessRequest[];
	readonly next: string | null;
	/** All that wait, whatever the list is filtered by. */
	readonly pendingTotal: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function object(v: unknown): Record<string, unknown> {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('object');
	return v as Record<string, unknown>;
}
function id(v: unknown): string {
	if (typeof v !== 'string' || !UUID.test(v)) throw new Error('uuid');
	return v.toLowerCase();
}
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0);
function person(raw: unknown): Person {
	const o = object(raw);
	return { id: id(o.id), username: text(o.username), name: text(o.display_name) };
}

export function decodeRequest(raw: unknown): AccessRequest {
	const o = object(raw);
	const p = object(o.provider);
	const state = REQUEST_STATES.find((s) => s === o.state);
	if (!state) throw new Error('state');
	const link = o.link === null || o.link === undefined ? null : object(o.link);
	return {
		id: id(o.id),
		provider: { id: id(p.id), name: text(p.display_name) || text(p.slug), icon: providerMark(p) },
		email: text(o.email),
		emailVerified: o.email_verified === true,
		domain: text(o.domain),
		name: text(o.name),
		username: text(o.suggested_username),
		subject: text(o.subject_hint),
		attempts: count(o.attempts),
		firstSeenAt: text(o.first_seen_at),
		lastSeenAt: text(o.last_seen_at),
		state,
		candidates: (Array.isArray(o.candidates) ? o.candidates : []).map(person),
		link: link && { user: person(link.user), expiresAt: text(link.expires_at) }
	};
}

export function decodeRequests(raw: unknown): RequestPage {
	const o = object(raw);
	if (!Array.isArray(o.items)) throw new Error('array');
	return { items: o.items.map(decodeRequest), next: text(o.next_cursor) || null, pendingTotal: count(o.pending_total) };
}
