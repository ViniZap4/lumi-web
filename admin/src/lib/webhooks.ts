/**
 * Outbound book webhooks, server-wide (docs/SPEC-EVENTS.md §11): the shapes of `GET /admin/v1/webhooks` and
 * `GET /admin/v1/webhooks/stats`, their decoders and the pure helpers of the `/webhooks` page.
 *
 * Safety rules this module carries:
 * - The API never returns a URL or a secret, only the host and a masked path; the decoder keeps exactly those fields
 *   and drops anything else a newer server might add, so nothing unexpected reaches the page.
 * - No payload and no note id is shown (there is none in these shapes).
 */

export type WebhookStatus = 'active' | 'paused' | 'disabled';
export type WebhookAction = 'pause' | 'resume' | 'disable';
export const WEBHOOK_STATUSES: readonly WebhookStatus[] = ['active', 'paused', 'disabled'];
export const WEBHOOK_ACTIONS: readonly WebhookAction[] = ['pause', 'resume', 'disable'];
/** Disabled reasons with a label; an unknown one shows as its code. */
export const DISABLED_REASONS = ['failing', 'owner_lost_access', 'gone', 'admin', 'policy'] as const;

export interface AdminWebhook {
	readonly id: string;
	readonly vaultId: string | null;
	readonly ownerId: string;
	readonly host: string;
	readonly urlMasked: string;
	readonly types: readonly string[];
	readonly scope: string;
	readonly status: WebhookStatus;
	readonly disabledReason: string | null;
	readonly lastSuccessAt: string | null;
	readonly failingSince: string | null;
	readonly createdAt: string;
	readonly pending: number;
	readonly dead: number;
	/** ok / finished over 24 h; null with no finished delivery. */
	readonly successRate24h: number | null;
}

export interface WebhookStats {
	readonly subscriptions: Readonly<Record<string, number>>;
	readonly deliveries: Readonly<Record<string, number>>;
	readonly oldestPendingSeconds: number;
}

class Shape extends Error {}

function obj(v: unknown): Record<string, unknown> {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Shape('object');
	return v as Record<string, unknown>;
}
function s(v: unknown): string {
	if (typeof v !== 'string') throw new Shape('string');
	return v;
}
function sOrNull(v: unknown): string | null {
	return v === null || v === undefined || v === '' ? null : s(v);
}
function n(v: unknown): number {
	if (typeof v !== 'number' || !Number.isFinite(v)) throw new Shape('number');
	return v;
}
function counts(v: unknown): Record<string, number> {
	const o = v === null || v === undefined ? {} : obj(v);
	const out: Record<string, number> = {};
	for (const [k, x] of Object.entries(o)) if (/^[a-z_]{1,32}$/.test(k)) out[k] = n(x);
	return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function id(v: unknown): string {
	const x = s(v);
	if (!UUID.test(x)) throw new Shape('uuid');
	return x.toLowerCase();
}

export function decodeWebhook(raw: unknown): AdminWebhook {
	const o = obj(raw);
	const status = s(o.status);
	if (!(WEBHOOK_STATUSES as readonly string[]).includes(status)) throw new Shape('status');
	const rate = o.success_rate_24h;
	return {
		id: id(o.id),
		vaultId: o.vault_id === undefined || o.vault_id === null ? null : id(o.vault_id),
		ownerId: id(o.owner_id),
		host: s(o.host),
		urlMasked: s(o.url_masked),
		types: Array.isArray(o.types) ? o.types.map(s) : [],
		scope: typeof o.scope === 'string' ? o.scope : 'ids',
		status: status as WebhookStatus,
		disabledReason: sOrNull(o.disabled_reason),
		lastSuccessAt: sOrNull(o.last_success_at),
		failingSince: sOrNull(o.failing_since),
		createdAt: s(o.created_at),
		pending: n(o.pending ?? 0),
		dead: n(o.dead ?? 0),
		successRate24h: rate === null || rate === undefined ? null : n(rate)
	};
}

export function decodeWebhookList(raw: unknown): AdminWebhook[] {
	const o = obj(raw);
	if (!Array.isArray(o.items)) throw new Shape('items');
	return o.items.map(decodeWebhook);
}

export function decodeWebhookStats(raw: unknown): WebhookStats {
	const o = obj(raw);
	return {
		subscriptions: counts(o.subscriptions),
		deliveries: counts(o.deliveries),
		oldestPendingSeconds: n(o.oldest_pending_seconds ?? 0)
	};
}

/** The actions a subscription in this status offers (delete is always there). */
export function actionsFor(status: WebhookStatus): WebhookAction[] {
	if (status === 'active') return ['pause', 'disable'];
	if (status === 'paused') return ['resume', 'disable'];
	return ['resume'];
}

/** The status filter of the page's query string; anything else is "all". */
export function statusFilter(raw: string | null): WebhookStatus | undefined {
	return raw && (WEBHOOK_STATUSES as readonly string[]).includes(raw) ? (raw as WebhookStatus) : undefined;
}

/** A whole percentage, or null. */
export function pct(rate: number | null): number | null {
	return rate === null ? null : Math.round(Math.max(0, Math.min(1, rate)) * 100);
}
