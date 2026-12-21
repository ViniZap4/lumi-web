import type { Catalog } from '../types.ts';
import type { messages } from './federations.ts';

export default {
	title: 'Federations',
	subtitle: 'Links between this server\'s books and other lumi servers. The role is this server\'s: origin keeps the book, follower mirrors it.',
	showAll: 'Show all',
	activeNote: { one: '{n} active link on this page.', other: '{n} active links on this page.' },
	pendingNote: '"Pending" counts the control changes the follower has not confirmed yet.',
	emptyTitle: 'No federation links',
	emptyDesc: 'When a book is federated with another server, the link shows up here.',
	roles: {
		home: 'origin',
		follower: 'follower'
	},
	modes: { replica: 'replica', mirror: 'mirror' },
	filterBy: 'Filter by mode',
	filterAll: 'All',
	paused: 'paused',
	cols: {
		mode: 'Mode',
		lag: 'Lag',
		contact: 'Last contact',
		vault: 'Book',
		peer: 'Peer',
		role: 'Role',
		state: 'State',
		acked: 'Acked seq.',
		pending: 'Pending',
		jurisdiction: 'Jurisdiction',
		created: 'Created',
		actions: 'Actions'
	},
	revoke: 'Revoke',
	pause: 'Pause',
	resume: 'Resume',
	resync: 'Resync',
	notActive: 'The link is not active (or not connected): nothing changed.',
	resumeMessage: 'Link resumed.',
	lagSeq: '{n} behind',
	pendingDeletes: { one: '{n} pending deletion', other: '{n} pending deletions' },
	pendingSince: 'oldest: {when}',
	backfill: 'initial load {synced}/{total}',
	violations: { one: '{n} violation in 24 h', other: '{n} violations in 24 h' },
	divergent: { one: '{n} divergence in 24 h', other: '{n} divergences in 24 h' },
	promoted: 'promoted',
	pauseDialog: {
		title: 'Pause the link of {slug}?',
		confirm: 'Pause',
		body: 'The follower stops dialling and the origin drops the open session. Nothing is deleted and you can resume at any time.',
		message: 'Link paused.'
	},
	resyncDialog: {
		title: 'Resync {slug}?',
		confirm: 'Resync',
		body: 'The mirror forgets how far it got and runs a full pass with the origin again. It may take a while and use network; local content is checked, not lost.',
		message: 'Resync started.',
		conflict: 'Only a connected mirror with the server running can be resynced.'
	},
	pagerLabel: 'Federation pages',
	dialog: {
		title: 'Revoke the federation of {slug}?',
		confirm: 'Revoke',
		typeLabel: 'To confirm, type the book identifier',
		bodyHead: 'The link with',
		bodyTail: 'stops syncing. The local book stays; the link record remains, as revoked. It cannot be reactivated: you would have to federate again.',
		invalid: 'Invalid link.',
		notFound: 'Link not found: it may already have been revoked.',
		typeError: 'Type the book identifier exactly to confirm.',
		message: 'Federation of the book "{slug}" with {peer} revoked.'
	}
} satisfies Catalog<typeof messages>;
