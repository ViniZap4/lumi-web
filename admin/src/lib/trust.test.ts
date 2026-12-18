// Pure helpers and decoders of the E6 trust pages (SPEC-ENTERPRISE §14.2, §14.4, §14.6).
import { describe, expect, it } from 'vitest';
import {
	canonPeer,
	capabilityPattern,
	decodeHealth,
	decodeTrustList,
	fingerprintShape,
	healthOf,
	hostOf,
	normalizeKey,
	parseAllowed,
	parseCeiling,
	parseExpiry,
	peerURL,
	trustPatch,
	type Trust
} from './trust.ts';

const ID = '44444444-5555-4666-8777-888888888888';
const FP = 'a1b2 c3d4 e5f6 0718 293a 4b5c 6d7e 8f90';
const PEER = 'https://lumi.parceiro.example';
const raw = (over: Record<string, unknown> = {}) => ({
	id: ID,
	url: PEER,
	public_key: 'ab'.repeat(32),
	fingerprint: FP,
	org_name: 'Parceiro',
	trust_level: 'link',
	ceiling: null,
	allowed_subjects: null,
	expires_at: null,
	status: 'active',
	approved_by: null,
	approved_at: '2026-12-01T10:00:00Z',
	links: 1,
	links_key_mismatch: 0,
	...over
});

describe('trust decoders', () => {
	it('reads the list, keeps the pending key apart as unverified, sorts revoked last', () => {
		const out = decodeTrustList({
			items: [raw({ id: ID, status: 'revoked', url: 'https://a.example' }), raw({ unverified_pending_fingerprint: FP, pending_at: '2026-12-16T00:00:00Z' })],
			self: { fingerprint: FP }
		});
		expect(out.items.map((t) => t.status)).toEqual(['active', 'revoked']);
		expect(out.items[0].pendingFingerprint).toBe(FP);
		expect(out.items[0].fingerprint).toBe(FP);
		expect(out.self).toEqual({ fingerprint: FP, url: null });
		// The panel never keeps the raw key on the view it renders.
		expect(JSON.stringify(out)).not.toContain('abab');
	});

	it('rejects a broken contract', () => {
		expect(() => decodeTrustList({ items: [raw({ fingerprint: 'zz' })], self: { fingerprint: FP } })).toThrow();
		expect(() => decodeTrustList({ items: [raw({ trust_level: 'all' })], self: { fingerprint: FP } })).toThrow();
		expect(() => decodeTrustList({ items: [raw({ status: 'pending' })], self: { fingerprint: FP } })).toThrow();
		expect(() => decodeTrustList({ items: [] })).toThrow();
	});

	it('reads health rows and their denial causes', () => {
		const rows = decodeHealth({
			items: [{ vault_id: ID, peer_url: `${PEER}/`, frames_in: 1, frames_out: 2, last_frame_at: null, denied: { ceiling: 3 }, connected: false }]
		});
		expect(rows[0]).toMatchObject({ framesIn: 1, framesOut: 2, denied: { ceiling: 3 }, connected: false });
		expect(healthOf(rows, PEER)).toHaveLength(1);
		expect(healthOf(rows, 'https://outro.example')).toHaveLength(0);
		expect(() => decodeHealth({ items: [{ vault_id: ID, peer_url: PEER, frames_in: -1, frames_out: 0, denied: {}, connected: true }] })).toThrow();
	});
});

describe('trust form helpers', () => {
	it('accepts only well-formed typed fingerprints and keys', () => {
		expect(fingerprintShape(FP)).toBe(true);
		expect(fingerprintShape(FP.toUpperCase().replaceAll(' ', ':'))).toBe(true);
		expect(fingerprintShape('a1b2 c3d4')).toBe(false);
		expect(normalizeKey('')).toBe('');
		expect(normalizeKey('AB'.repeat(32))).toBe('ab'.repeat(32));
		expect(normalizeKey('xyz')).toBeNull();
	});

	it('takes only plain http(s) peer addresses', () => {
		expect(peerURL('HTTPS://Lumi.Parceiro.Example/')).toBe(PEER);
		expect(peerURL('https://u:p@x.example')).toBeNull();
		expect(peerURL('https://x.example/?a=1')).toBeNull();
		expect(peerURL('https://x.example/#f')).toBeNull();
		expect(peerURL('javascript:alert(1)')).toBeNull();
		expect(peerURL('file:///etc/passwd')).toBeNull();
		expect(canonPeer('HTTPS://A.Example/x/')).toBe('https://a.example/x');
		expect(hostOf(PEER)).toBe('lumi.parceiro.example');
	});

	it('reads allowed subjects for this peer only; empty means all', () => {
		expect(parseAllowed('  \n', PEER)).toBeNull();
		expect(parseAllowed(`ana@${PEER}\ngroup:eng@lumi.parceiro.example\n*@${PEER}/`, PEER)).toEqual([
			`ana@${PEER}`,
			`group:eng@${PEER}`,
			`*@${PEER}`
		]);
		expect(parseAllowed('ana@https://outro.example', PEER)).toEqual({ error: 'ana@https://outro.example' });
		expect(parseAllowed(`-x@${PEER}`, PEER)).toHaveProperty('error');
		expect(parseAllowed('sem-arroba', PEER)).toHaveProperty('error');
	});

	it('reads the ceiling: none, known capabilities and their patterns only', () => {
		expect(parseCeiling('none', ['note.read'])).toBeNull();
		expect(parseCeiling('set', ['note.read', 'note.read', 'note.*'])).toEqual(['note.read', 'note.*']);
		expect(parseCeiling('set', [])).toEqual([]);
		expect(parseCeiling('set', ['admin.all'])).toEqual({ error: 'admin.all' });
		expect(parseCeiling('maybe', [])).toHaveProperty('error');
		expect(capabilityPattern('*')).toBe(true);
		expect(capabilityPattern('zzz.*')).toBe(false);
	});

	it('reads expiry as the end of the day in UTC and refuses the past', () => {
		const now = new Date('2026-12-17T12:00:00Z');
		expect(parseExpiry('', now)).toBeNull();
		expect(parseExpiry('2027-01-31', now)).toBe('2027-01-31T23:59:59Z');
		expect(parseExpiry('2026-12-16', now)).toEqual({ error: 'past' });
		expect(parseExpiry('31/01/2027', now)).toEqual({ error: 'format' });
	});

	it('patches only what changed and clears with null', () => {
		const cur = decodeTrustList({ items: [raw({ ceiling: ['note.read'], expires_at: '2027-01-31T23:59:59Z' })], self: { fingerprint: FP } }).items[0] as Trust;
		const same = { orgName: 'Parceiro', level: 'link' as const, ceiling: ['note.read'], allowedSubjects: null, expiresAt: '2027-01-31T23:59:59Z' };
		expect(trustPatch(cur, same)).toEqual({});
		expect(trustPatch(cur, { ...same, ceiling: null, expiresAt: null, level: 'link_groups' })).toEqual({ ceiling: null, expires_at: null, trust_level: 'link_groups' });
	});
});
