import type { Features, ServerState } from '../nav.ts';
import { addressOf, clientFor, type Context } from './api.ts';

/** How long a probe answer is kept per panel session: a server upgrade shows up within a minute. */
const TTL_MS = 60_000;
const MAX_ENTRIES = 500;
const NONE: Features = { trust: false, webhooks: false, requests: false };

/** What the frame of every page shows besides the page: which pages exist, who is signed in and what answers. */
export interface PanelInfo {
	readonly features: Features;
	/** Null while it does not answer. */
	readonly server: ServerState | null;
	/** The organization's name; null on a server without one. */
	readonly org: string | null;
	/** People who signed in with a provider and wait for an account; null on a server without the requests. */
	readonly requests: number | null;
	/** The signed-in person's name. */
	readonly name: string | null;
}
const cache = new Map<string, { at: number; info: PanelInfo }>();

/**
 * Which newer-wave pages this server has (the rail hides the rest, so the panel keeps working against older servers).
 * One `GET` per feature, at most once a minute per panel session. Any failure reads as "absent": the probe never signs
 * the panel out or fails a page; the page's own load does that.
 */
export async function panelInfo(event: Pick<Context, 'locals' | 'getClientAddress'>, now: () => number = Date.now): Promise<PanelInfo> {
	const session = event.locals.session;
	if (!session) return { features: NONE, server: null, org: null, requests: null, name: null };
	const hit = cache.get(session.id);
	if (hit && now() - hit.at < TTL_MS) return hit.info;
	const api = clientFor(session.token, addressOf(event));
	const { userId } = session.meta;
	const [trust, webhooks, server, org, requests, name] = await Promise.all([
		api.optional('/trusted-servers', () => true).then((v) => v === true, () => false),
		// Mounted only while the server runs the webhook layer (SPEC-EVENTS §11).
		api.optional('/webhooks/stats', () => true).then((v) => v === true, () => false),
		api.status().then((s): ServerState => ({ version: s.version, startedAt: s.startedAt, dbLatencyMs: s.dbLatencyMs, at: now() }), () => null),
		api.org().then((o) => o?.name || null, () => null),
		api.accessRequests({ limit: 1 }).then((r) => r.pendingTotal, () => null),
		userId ? api.user(userId).then((u) => u.displayName || null, () => null) : null
	]);
	const info: PanelInfo = { features: { trust, webhooks, requests: requests !== null }, server, org, requests, name };
	if (cache.size >= MAX_ENTRIES) cache.clear();
	cache.set(session.id, { at: now(), info });
	return info;
}

export const features = async (event: Pick<Context, 'locals' | 'getClientAddress'>, now?: () => number): Promise<Features> => (await panelInfo(event, now)).features;

/** Drops a session's probe (sign-out) or every probe (tests). */
export function forgetFeatures(sessionId?: string): void {
	if (sessionId === undefined) cache.clear();
	else cache.delete(sessionId);
}
