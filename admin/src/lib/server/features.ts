import type { Features } from '../nav.ts';
import { addressOf, clientFor, type Context } from './api.ts';

/** How long a probe answer is kept per panel session: a server upgrade shows up within a minute. */
const TTL_MS = 60_000;
const MAX_ENTRIES = 500;
const NONE: Features = { trust: false, webhooks: false };

const cache = new Map<string, { at: number; features: Features }>();

/**
 * Which newer-wave pages this server has (the rail hides the rest, so the panel keeps working against older servers).
 * One `GET` per feature, at most once a minute per panel session. Any failure reads as "absent": the probe never signs
 * the panel out or fails a page; the page's own load does that.
 */
export async function features(event: Pick<Context, 'locals' | 'getClientAddress'>, now: () => number = Date.now): Promise<Features> {
	const session = event.locals.session;
	if (!session) return NONE;
	const hit = cache.get(session.id);
	if (hit && now() - hit.at < TTL_MS) return hit.features;
	const api = clientFor(session.token, addressOf(event));
	const [trust, webhooks] = await Promise.all([
		api.optional('/trusted-servers', () => true).then((v) => v === true, () => false),
		// Mounted only while the server runs the webhook layer (SPEC-EVENTS §11).
		api.optional('/webhooks/stats', () => true).then((v) => v === true, () => false)
	]);
	const out: Features = { trust, webhooks };
	if (cache.size >= MAX_ENTRIES) cache.clear();
	cache.set(session.id, { at: now(), features: out });
	return out;
}

/** Drops a session's probe (sign-out) or every probe (tests). */
export function forgetFeatures(sessionId?: string): void {
	if (sessionId === undefined) cache.clear();
	else cache.delete(sessionId);
}
