import type { Catalog } from '../types.ts';
import type { messages } from './vaults.ts';

export default {
	title: 'Books',
	eyebrow: 'Content',
	subtitle: 'The books hosted here, with owner, members, size and last change. Note contents are not shown.',
	deleted: 'Book "{name}" deleted.',
	searchLabel: 'Search books',
	searchPlaceholder: 'Search by identifier or name',
	clear: 'Clear',
	emptySearchTitle: 'No book matches this search',
	emptyTitle: 'No books yet',
	emptySearchDesc: 'Try another part of the identifier or name.',
	emptyDesc: 'Books show up here when someone creates the first one.',
	roles: {
		home: 'origin',
		follower: 'follower'
	},
	badges: { mirror: 'mirror', publish: 'published' },
	cols: {
		vault: 'Book',
		owner: 'Owner',
		members: 'Members',
		notes: 'Notes',
		size: 'Size (CRDT)',
		sizeShort: 'Size',
		lastChange: 'Last change',
		federation: 'Federation'
	},
	pagerLabel: 'Book pages',
	orderHint: 'In identifier order. The bars compare the books on this page.',
	detail: {
		pageTitle: '{slug} · Books',
		notFound: 'Book not found: it may already have been deleted.',
		crumbs: 'Breadcrumb',
		owner: 'owner',
		ownerPill: 'owner',
		createdOn: 'created on {date}',
		federated: 'federated · {role}',
		deleteBtn: 'Delete book',
		facts: {
			notes: 'Notes',
			size: 'Size (CRDT)',
			members: 'Members',
			federatedMembers: '+ {n} federated',
			lastChange: 'Last change',
			seq: 'Sequence',
			invites: 'Valid invites'
		},
		members: {
			title: 'Members',
			empty: 'No local members',
			person: 'Person',
			role: 'Role',
			joined: 'Joined',
			rolesLabel: 'Book roles',
			seedRole: 'default role',
			customRole: 'custom role',
			custom: 'custom'
		},
		invites: {
			title: 'Invites',
			unavailable: 'Invites unavailable right now.',
			emptyTitle: 'No invites',
			emptyDesc: 'Invites are created by the book admins, in the app.',
			invite: 'Invite',
			state: 'State',
			uses: 'Uses',
			expires: 'Expires',
			actions: 'Actions',
			hashTitle: 'Identifier (hash), not the link',
			roleBy: '· {role} · by {user}',
			usesOf: '{used} of {max}',
			revoke: 'Revoke'
		},
		federations: {
			title: 'Federation',
			peer: 'Peer',
			role: 'Role',
			state: 'State',
			seq: 'Seq.',
			actions: 'Actions',
			revoke: 'Revoke'
		},
		activity: {
			title: 'Activity',
			openIn: 'Audit log of this book',
			unavailable: 'Audit log unavailable right now.',
			empty: 'Nothing recorded for this book.'
		},
		delete: {
			title: 'Delete the book {slug}?',
			confirm: 'Delete forever',
			typeLabel: 'To confirm, type the book identifier',
			typeError: 'Type the book identifier (slug) exactly to confirm.',
			message: 'Book "{slug}" deleted.',
			body: 'Deletes {notes}, the roles, {members}, the invites, the federation links and the book directory on disk. This cannot be undone (only the backup).',
			notes: {
				one: '{n} note',
				other: '{n} notes'
			},
			membersCount: {
				one: '{n} member',
				other: '{n} members'
			}
		},
		revokeInvite: {
			title: 'Revoke invite {id}?',
			confirm: 'Revoke invite',
			body: 'The link stops working at once: whoever has not joined through it yet cannot. Whoever already joined stays a member.',
			invalid: 'Invalid invite.',
			message: 'Invite revoked: the link no longer works.'
		},
		revokeFederation: {
			title: 'Revoke the federation with {peer}?',
			confirm: 'Revoke',
			body: 'The link stops syncing. The local book stays; the record remains, as revoked. To come back, it must be federated again.',
			invalid: 'Invalid link.',
			notFound: 'Link not found in this book.',
			typeError: 'Type the book identifier exactly to confirm.',
			message: 'Federation with {peer} revoked.'
		}
	}
} satisfies Catalog<typeof messages>;
