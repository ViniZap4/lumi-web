import type { Catalog } from '../types.ts';
import type { messages } from './trust.ts';

export default {
	title: 'Trusted servers',
	subtitle: 'Your organization\'s trust in another lumi server: with it, book admins create and accept links with that server without asking the operator. Every link stays bounded by its own ceiling and the trust\'s ceiling.',
	unavailableTitle: 'This server has no server trust yet',
	unavailableDesc: 'The federation v2 routes did not answer. Per-book links stay on the Federations page.',
	self: {
		title: 'This server',
		hint: 'Read this fingerprint to the other server\'s admin over a separate channel (phone, call, in person). They do the same with theirs.',
		url: 'Address',
		fingerprint: 'Fingerprint'
	},
	add: 'Approve server',
	list: 'Approved',
	emptyTitle: 'No trusted servers',
	emptyDesc: 'Without a trust, every link with another server goes through the operator (LUMI_FEDERATION_OPERATORS).',
	cols: {
		server: 'Server',
		level: 'Level',
		ceiling: 'Ceiling',
		subjects: 'Subjects',
		expires: 'Expires',
		links: 'Links'
	},
	levels: {
		link: 'links',
		link_groups: 'links and groups'
	},
	levelHints: {
		link: 'Book admins with vault.federate create and accept links with that server.',
		link_groups: 'Also grants and folders for that server\'s groups (group@server).'
	},
	states: {
		active: 'active',
		expired: 'expired',
		revoked: 'revoked'
	},
	noCeiling: 'no ceiling',
	allSubjects: 'all',
	never: 'never',
	keyMismatch: { one: '{n} link with another key: down until the key is pinned again', other: '{n} links with another key: down until the key is pinned again' },
	linkCount: { one: '{n} link', other: '{n} links' },
	stopped: { one: '{n} link stopped', other: '{n} links stopped' },
	previousKey: 'Previous key, accepted until {when}',
	pending: {
		label: 'New key NOT VERIFIED',
		body: 'On {when} the server presented a key that the pinned key did not sign. It may be a legitimate change or an attack. Do not pin from here: ask the other side\'s admin for the key and fingerprint over a separate channel and use “Pin key”.'
	},
	edit: 'Change',
	revoke: 'Revoke',
	repin: 'Pin key',
	form: {
		approveTitle: 'Approve a server',
		editTitle: 'Change the trust in {host}',
		approve: 'Approve',
		save: 'Save',
		url: 'Server address',
		urlHint: 'Like https://lumi.example.org. The panel never contacts it; the lumi server fetches its identity.',
		fingerprint: 'Fingerprint the other side\'s admin read to you',
		fingerprintHint: '8 groups of 4 characters (0-9, a-f). Type what you heard; the server approves only if it matches the key.',
		publicKey: 'Public key (optional)',
		publicKeyHint: '64 hex characters. Empty: the server asks the other server for its key and checks it against the typed fingerprint.',
		orgName: 'Name of the other side\'s organization (optional)',
		level: 'Level',
		ceiling: 'Capability ceiling',
		ceilingNone: 'No ceiling (each link uses only its own ceiling)',
		ceilingSet: 'Limit to these capabilities',
		subjects: 'Allowed subjects',
		subjectsHint: 'One per line: name@{peer} or group:name@{peer}; * works in the name. Empty: all.',
		expires: 'Expires on',
		expiresHint: 'Empty: never expires. On expiry, links pause (they are not revoked) until renewed.',
		badUrl: 'Invalid address: use http(s)://server, with no user, query or fragment.',
		badFingerprint: 'The fingerprint has 32 hex characters (8 groups of 4).',
		badKey: 'The public key has 64 hex characters.',
		badSubjects: 'Invalid subject: {entry}',
		tooManySubjects: 'At most 200 subjects.',
		badCeiling: 'Unknown capability in the ceiling.',
		badLevel: 'Invalid trust level.',
		badExpiry: 'Invalid expiry date.',
		pastExpiry: 'The expiry must be after today.',
		orgNameLong: 'The name has at most 200 characters.',
		nothing: 'Nothing changed.',
		approved: 'Server {host} approved.',
		updated: 'Trust in {host} changed.',
		gone: 'That trust no longer exists. Reload the page.'
	},
	revokeDialog: {
		title: 'Revoke the trust in {host}?',
		body: 'Every link with that server is severed: the signed notice goes to followers and open sessions close within 5 s. To come back, approve it again.',
		typeLabel: 'To confirm, type the address',
		typeError: 'The typed address does not match.',
		message: 'Trust in {host} revoked.'
	},
	repinDialog: {
		title: 'Pin a new key for {host}',
		body: 'Only after checking over a separate channel. Every link with that server moves to the new key, with no transition period.',
		key: 'New public key (64 hex characters)',
		fingerprint: 'Fingerprint the other side\'s admin read to you',
		message: 'Key of {host} pinned.'
	},
	health: {
		title: 'Link health',
		hint: 'Counters since the server started. Refusals by cause: ceiling, restricted folder, trust.',
		empty: 'No active links with trusted servers.',
		unavailable: 'This server does not report link health.',
		book: 'Book',
		peer: 'Server',
		connection: 'Connection',
		connected: 'connected',
		offline: 'disconnected',
		frames: 'Frames (in / out)',
		last: 'Last frame',
		denied: 'Refused',
		none: 'none',
		causes: {
			ceiling: 'ceiling',
			folder: 'folder',
			trust: 'trust'
		}
	}
} satisfies Catalog<typeof messages>;
