/**
 * Federation v2 org trust (SPEC-ENTERPRISE §14.2, §14.4, §14.6; wave E6): the shapes of `GET /admin/v1/trusted-servers`
 * and `GET /admin/v1/federation/health`, their decoders and the pure helpers of the trust forms.
 *
 * Safety rules this module carries:
 * - A fingerprint is always **typed** by the operator after an out-of-band comparison; the panel never fills one in,
 *   and never derives one from a key the peer (or anyone) presented.
 * - A pending key the server saw but could not verify (`unverified_pending_fingerprint`) is information only: the
 *   panel shows it as unverified and never offers it for a re-pin (§14.4).
 * Nothing here is a secret: public keys and fingerprints are public by design.
 */

export type TrustLevel = 'link' | 'link_groups';
export type TrustStatus = 'active' | 'expired' | 'revoked';

export const TRUST_LEVELS: readonly TrustLevel[] = ['link', 'link_groups'];

/** The capability vocabulary a ceiling picks from (SPEC.md "Capability vocabulary", server access.Vocabulary). */
export const CAPABILITIES = [
	'note.read',
	'note.create',
	'note.edit',
	'note.delete',
	'note.move',
	'note.comment',
	'members.invite',
	'members.manage',
	'roles.manage',
	'vault.manage',
	'vault.export',
	'vault.federate',
	'audit.read',
	'folder.manage',
	'book.kind'
] as const;
export type Capability = (typeof CAPABILITIES)[number];

export interface Trust {
	readonly id: string;
	readonly url: string;
	readonly fingerprint: string;
	readonly orgName: string;
	readonly level: TrustLevel;
	/** null: no clamp beyond each link's own ceiling. */
	readonly ceiling: readonly string[] | null;
	/** null: every subject of the peer (the default). */
	readonly allowedSubjects: readonly string[] | null;
	readonly expiresAt: string | null;
	readonly status: TrustStatus;
	readonly approvedBy: string | null;
	readonly approvedAt: string;
	/** The rotated-out key, accepted until `previousUntil` (7-day overlap). */
	readonly previousFingerprint: string | null;
	readonly previousUntil: string | null;
	/** A key change not signed by the pinned key: shown as unverified, never pinned from here. */
	readonly pendingFingerprint: string | null;
	readonly pendingAt: string | null;
	readonly rotatedAt: string | null;
	readonly revokedAt: string | null;
	readonly links: number;
	/** Active links that pin another key: they stay down until a re-pin. */
	readonly linksKeyMismatch: number;
}

export interface TrustList {
	readonly items: Trust[];
	/** This server's own fingerprint and URL, to read out to the peer's admin. */
	readonly self: { readonly fingerprint: string; readonly url: string | null };
}

export interface LinkHealth {
	readonly vaultId: string;
	readonly peerUrl: string;
	readonly framesIn: number;
	readonly framesOut: number;
	readonly lastFrameAt: string | null;
	/** Denied frames by cause (`ceiling`, `folder`, `trust`, …), since the process started. */
	readonly denied: Readonly<Record<string, number>>;
	readonly connected: boolean;
}

// ---- decoders ------------------------------------------------------------------------------

class Shape extends Error {}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FINGERPRINT = /^[0-9a-f]{4}( [0-9a-f]{4}){7}$/;

function object(v: unknown): Record<string, unknown> {
	if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Shape('object');
	return v as Record<string, unknown>;
}
function str(v: unknown): string {
	if (typeof v !== 'string') throw new Shape('string');
	return v;
}
function strOrNull(v: unknown): string | null {
	return v === null || v === undefined || v === '' ? null : str(v);
}
function int(v: unknown): number {
	if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Shape('int');
	return v;
}
function uuidOrNull(v: unknown): string | null {
	if (v === null || v === undefined) return null;
	const s = str(v);
	if (!UUID.test(s)) throw new Shape('uuid');
	return s.toLowerCase();
}
function uuid(v: unknown): string {
	const s = uuidOrNull(v);
	if (s === null) throw new Shape('uuid');
	return s;
}
function fingerprint(v: unknown): string {
	const s = str(v);
	if (!FINGERPRINT.test(s)) throw new Shape('fingerprint');
	return s;
}
function fingerprintOrNull(v: unknown): string | null {
	return v === null || v === undefined || v === '' ? null : fingerprint(v);
}
function stringsOrNull(v: unknown): string[] | null {
	if (v === null || v === undefined) return null;
	if (!Array.isArray(v)) throw new Shape('array');
	return v.map(str);
}

export function decodeTrust(raw: unknown): Trust {
	const o = object(raw);
	const level = str(o.trust_level);
	const status = str(o.status);
	if (!(TRUST_LEVELS as readonly string[]).includes(level)) throw new Shape('trust_level');
	if (status !== 'active' && status !== 'expired' && status !== 'revoked') throw new Shape('status');
	return {
		id: uuid(o.id),
		url: str(o.url),
		fingerprint: fingerprint(o.fingerprint),
		orgName: typeof o.org_name === 'string' ? o.org_name : '',
		level: level as TrustLevel,
		ceiling: stringsOrNull(o.ceiling),
		allowedSubjects: stringsOrNull(o.allowed_subjects),
		expiresAt: strOrNull(o.expires_at),
		status,
		approvedBy: uuidOrNull(o.approved_by),
		approvedAt: str(o.approved_at),
		previousFingerprint: fingerprintOrNull(o.previous_fingerprint),
		previousUntil: strOrNull(o.previous_until),
		pendingFingerprint: fingerprintOrNull(o.unverified_pending_fingerprint),
		pendingAt: strOrNull(o.pending_at),
		rotatedAt: strOrNull(o.rotated_at),
		revokedAt: strOrNull(o.revoked_at),
		links: int(o.links ?? 0),
		linksKeyMismatch: int(o.links_key_mismatch ?? 0)
	};
}

/** `GET /trusted-servers` → `{items, self: {fingerprint, url?}}`; revoked trusts last, then by URL. */
export function decodeTrustList(raw: unknown): TrustList {
	const o = object(raw);
	if (!Array.isArray(o.items)) throw new Shape('items');
	const self = object(o.self);
	const rank = (t: Trust) => (t.status === 'revoked' ? 1 : 0);
	return {
		items: o.items.map(decodeTrust).sort((a, b) => rank(a) - rank(b) || a.url.localeCompare(b.url)),
		self: { fingerprint: fingerprint(self.fingerprint), url: strOrNull(self.url) }
	};
}

/** `GET /federation/health` → `{items: [...]}`: counters since the process started; ids and peer URLs only. */
export function decodeHealth(raw: unknown): LinkHealth[] {
	const o = object(raw);
	if (!Array.isArray(o.items)) throw new Shape('items');
	return o.items.map((r) => {
		const x = object(r);
		const denied: Record<string, number> = {};
		if (x.denied !== null && x.denied !== undefined) {
			for (const [k, v] of Object.entries(object(x.denied))) {
				if (!/^[a-z_]{1,32}$/.test(k)) throw new Shape('denied');
				denied[k] = int(v);
			}
		}
		if (typeof x.connected !== 'boolean') throw new Shape('connected');
		return {
			vaultId: uuid(x.vault_id),
			peerUrl: str(x.peer_url),
			framesIn: int(x.frames_in),
			framesOut: int(x.frames_out),
			lastFrameAt: strOrNull(x.last_frame_at),
			denied,
			connected: x.connected
		};
	});
}

// ---- helpers -------------------------------------------------------------------------------

/** A peer URL as the server compares them: lower-case scheme and host, no trailing slash. */
export function canonPeer(raw: string): string {
	const u = raw.trim().replace(/\/+$/, '');
	const m = /^([a-z][a-z0-9+.-]*):\/\/([^/]*)(.*)$/i.exec(u);
	return m ? `${m[1].toLowerCase()}://${m[2].toLowerCase()}${m[3]}` : u;
}

/** The host of a peer URL: what the revoke dialog asks to type. */
export function hostOf(url: string): string {
	const m = /^[a-z][a-z0-9+.-]*:\/\/([^/]+)/i.exec(url.trim());
	return (m ? m[1] : url).toLowerCase();
}

/** A typed fingerprint without separators, lower-case: 32 hex characters when well formed (8 groups of 4). */
export function normalizeFingerprint(typed: string): string {
	return typed.trim().toLowerCase().replace(/[\s:-]/g, '');
}

export function fingerprintShape(typed: string): boolean {
	return /^[0-9a-f]{32}$/.test(normalizeFingerprint(typed));
}

/** An Ed25519 public key in hex (64 characters), or '' (approve then asks the peer for it). */
export function normalizeKey(typed: string): string | null {
	const k = typed.trim().toLowerCase().replace(/\s/g, '');
	return k === '' || /^[0-9a-f]{64}$/.test(k) ? k : null;
}

/** A peer URL the approve form accepts: http(s), a host, no credentials, query or fragment. */
export function peerURL(typed: string): string | null {
	const raw = typed.trim();
	if (raw.length > 512) return null;
	let u: URL;
	try {
		u = new URL(raw);
	} catch {
		return null;
	}
	if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password || u.search || u.hash || !u.hostname) return null;
	return canonPeer(`${u.protocol}//${u.host}${u.pathname}`);
}

/**
 * The allowed-subjects field: one `name@peer` or `group:name@peer` per line (`*` allowed in the name; `peer` is the
 * full URL or just its host). Empty means every subject of the peer (null). Every entry must name this peer and is
 * sent with the full URL, as the server stores it; the server checks the pattern again.
 */
export function parseAllowed(text: string, peer: string): string[] | null | { error: string } {
	const lines = text
		.split(/[\n,]/)
		.map((l) => l.trim())
		.filter((l) => l !== '');
	if (lines.length === 0) return null;
	if (lines.length > 200) return { error: 'tooMany' };
	const want = canonPeer(peer);
	const out: string[] = [];
	for (const line of lines) {
		const raw = line.startsWith('group:') ? line.slice(6) : line;
		const at = raw.indexOf('@');
		if (at <= 0) return { error: line };
		const local = raw.slice(0, at);
		// `name@host` is shorthand for this peer's full URL; any other server is refused.
		const server = raw.slice(at + 1);
		const same = server.includes('://') ? canonPeer(server) === want : server.toLowerCase().replace(/\/+$/, '') === want.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
		if (!same) return { error: line };
		if (local !== '*' && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(local.replaceAll('*', 'x'))) return { error: line };
		out.push(`${line.startsWith('group:') ? 'group:' : ''}${local}@${want}`);
	}
	return out;
}

/** A ceiling entry the server takes: a known capability, `*`, or `area.*` over a known area. */
export function capabilityPattern(c: string): boolean {
	if (c === '*') return true;
	if (c.endsWith('.*')) return CAPABILITIES.some((v) => v.startsWith(c.slice(0, -1)));
	return (CAPABILITIES as readonly string[]).includes(c);
}

/** The ceiling checkboxes: null when "no ceiling" is chosen, else the checked known capabilities. */
export function parseCeiling(mode: string, picked: readonly string[]): string[] | null | { error: string } {
	if (mode === 'none') return null;
	if (mode !== 'set') return { error: 'mode' };
	const out: string[] = [];
	for (const c of picked) {
		if (!capabilityPattern(c)) return { error: c };
		if (!out.includes(c)) out.push(c);
	}
	return out;
}

/**
 * An expiry date from `<input type="date">` (YYYY-MM-DD) as the end of that day in UTC; '' means no expiry (null).
 * A day that is not after `now` is refused (the server refuses a past expiry too).
 */
export function parseExpiry(day: string, now: Date = new Date()): string | null | { error: string } {
	if (day.trim() === '') return null;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day.trim())) return { error: 'format' };
	const at = new Date(`${day.trim()}T23:59:59Z`);
	if (Number.isNaN(at.getTime())) return { error: 'format' };
	if (at.getTime() <= now.getTime()) return { error: 'past' };
	return at.toISOString().replace('.000Z', 'Z');
}

/** The date part of an expiry for the date input. */
export function expiryDay(at: string | null): string {
	return at ? at.slice(0, 10) : '';
}

function sameList(a: readonly string[] | null, b: readonly string[] | null): boolean {
	if (a === null || b === null) return a === b;
	return a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
}

export interface TrustChange {
	readonly orgName?: string;
	readonly level?: TrustLevel;
	readonly ceiling?: string[] | null;
	readonly allowedSubjects?: string[] | null;
	readonly expiresAt?: string | null;
}

/**
 * The PATCH body for what actually changed: absent keys stay as they are on the server, an explicit null clears
 * ceiling, allowed_subjects or expires_at. An unchanged past expiry is never sent back (the server refuses it).
 */
export function trustPatch(current: Trust, next: Required<TrustChange>): Record<string, unknown> {
	const body: Record<string, unknown> = {};
	if (next.orgName !== current.orgName) body.org_name = next.orgName;
	if (next.level !== current.level) body.trust_level = next.level;
	if (!sameList(next.ceiling, current.ceiling)) body.ceiling = next.ceiling;
	if (!sameList(next.allowedSubjects, current.allowedSubjects)) body.allowed_subjects = next.allowedSubjects;
	if (expiryDay(next.expiresAt) !== expiryDay(current.expiresAt)) body.expires_at = next.expiresAt;
	return body;
}

/** Health rows of one peer, by canonical URL. */
export function healthOf(rows: readonly LinkHealth[], peer: string): LinkHealth[] {
	const want = canonPeer(peer);
	return rows.filter((r) => canonPeer(r.peerUrl) === want);
}

/** Total denied frames of a row. */
export function deniedTotal(row: LinkHealth): number {
	return Object.values(row.denied).reduce((a, b) => a + b, 0);
}
