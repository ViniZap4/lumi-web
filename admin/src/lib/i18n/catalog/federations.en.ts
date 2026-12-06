import type { Catalog } from '../types.ts';
import type { messages } from './federations.ts';

export default {
	title: 'Federations',
	eyebrow: 'Content',
	subtitle: 'Links between this server\'s books and other lumi servers. The role is this server\'s: origin keeps the book, follower mirrors it.',
	showAll: 'Show all',
	activeNote: '{n} active on this page. "Pending" counts the control changes the follower has not confirmed yet.',
	emptyTitle: 'No federation links',
	emptyDesc: 'When a book is federated with another server, the link shows up here.',
	roles: {
		home: 'origin',
		follower: 'follower'
	},
	cols: {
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
