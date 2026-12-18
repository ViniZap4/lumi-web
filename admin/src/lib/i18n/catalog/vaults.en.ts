import type { Catalog } from '../types.ts';
import type { messages } from './vaults.ts';

export default {
	kinds: {
		standard: 'Standard',
		personal: 'Personal',
		group: 'Group',
		org: 'Organization'
	},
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
		access: {
			title: 'Access and kind',
			matrix: 'See in the access matrix',
			kind: 'Kind',
			ownerGroup: 'Owning group',
			readOnly: 'Read-only',
			yes: 'Yes',
			no: 'No',
			personal: 'Personal book: the panel shows metadata only (owner, size, counts). Nobody can join, grant, export or change its kind from here (LGPD).',
			unavailable: 'Could not read the grants right now.',
			noGrants: 'No grants',
			noGrantsDesc: 'Only direct members reach this book.',
			subject: 'Who',
			role: 'Role',
			inherit: 'Sub-groups',
			inheritShort: 'inherit',
			noInheritShort: 'do not inherit',
			actions: 'Actions',
			orgSubject: 'The whole organization (no guests)',
			groupSubject: 'A group',
			otherGroup: 'Another group',
			group: 'Group',
			noInherit: 'No inheritance: only direct members of the group, not its sub-groups',
			addGrant: 'New grant',
			grantTitle: 'Grant access to {slug}',
			grantConfirm: 'Grant',
			grantHint: 'Managing roles (members, roles, book) ask for your password. A grant that reaches you is announced to the book\'s admins.',
			grantInvalid: 'Invalid grant.',
			grantMessage: 'Grant saved: access changes within 5 s.',
			grantRemoved: 'Grant removed: whoever relied on it loses access within 5 s.',
			removeGrant: 'Remove',
			removeTitle: 'Remove the grant of {subject}?',
			removeBody: 'Whoever reached the book only through this grant loses access at once; open connections close within 5 s.',
			changeKind: 'Change kind',
			kindTitle: 'Kind of {slug}',
			kindConfirm: 'Change kind',
			kindHint: 'A book never becomes personal from here, and federated books do not change kind. Asks for your password.',
			kindInvalid: 'Invalid kind.',
			kindNeedsGroup: 'Choose the owning group.',
			kindMessage: 'Book kind updated.',
			readOnlySet: 'Make read-only',
			readOnlyClear: 'Allow writing',
			readOnlySetBody: 'Everyone can only read and comment, except those who manage the book. Open edits close within 5 s.',
			readOnlyClearBody: 'Each person\'s role applies again.',
			readOnlyOn: 'Book is read-only.',
			readOnlyOff: 'Writing allowed.',
			selfAdd: 'Join the book',
			selfAddTitle: 'Join {slug} as an organization admin?',
			selfAddBody: 'You become a direct member with the chosen role. It is audited and every admin of the book is notified. Asks for your password.',
			selfAddMessage: 'You joined the book; its admins were notified.'
		},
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
		folders: {
			title: 'Restricted folders',
			hint: 'Shows the prefix, who may enter and how many notes it holds; never the note paths. Every change asks for your password.',
			managedInApp: 'The panel creates and deletes rules; who may enter an existing folder is changed by its managers, in the app.',
			readOnly: {
				standard: 'Standard book: folder rules belong to the owner and each folder\'s managers. The panel changes rules on group and organization books only.',
				mirror: 'Mirror of another server: folder rules change only on the home server. The panel only shows them.'
			},
			prefix: 'Folder',
			subjects: 'Who may enter',
			notes: 'Notes',
			emptyTitle: 'No restricted folders',
			emptyDesc: 'Every folder of this book follows the book access.',
			unavailable: 'This server does not report restricted folders yet.',
			personal: 'Personal book: restricted folders are not shown to admins.',
			error: 'Could not read the restricted folders right now.',
			ownerOnly: 'Owner only',
			org: 'Organization',
			kinds: {
				user: 'Person',
				group: 'Group',
				org: 'Organization',
				remote_user: 'Person on another server',
				remote_group: 'Group on another server'
			},
			levels: {
				read: 'read',
				write: 'write'
			},
			noteCount: {
				one: '{n} note',
				other: '{n} notes'
			},
			actions: 'Actions',
			add: 'New rule',
			delete: 'Delete',
			addManager: 'Manager',
			form: {
				createTitle: 'New restricted folder in {slug}',
				create: 'Create rule',
				prefix: 'Folder',
				prefixHint: 'The folder path inside the book, like HR/ or HR/Salaries/. Nested folders only narrow access.',
				who: 'Who may enter',
				whoHint: 'At least one manager (write). Book, organization and server admins are not added on their own.',
				kind: 'Kind',
				subject: 'Who',
				level: 'Level',
				pick: 'Choose…',
				addRow: 'Add row',
				removeRow: 'Remove {name}',
				rekey: 'Notes already in this folder get new opaque ids; links by the old id stop opening. Links by path or title keep working.',
				created: 'Folder {prefix} restricted.',
				badPrefix: 'Invalid folder path: use something like HR/, with no .. and no control characters.',
				badACL: 'Invalid access list: check each row.',
				emptyACL: 'Put at least one person or group on the list.',
				duplicate: 'The same subject appears twice on the list.',
				noManager: 'Add at least one manager (write level), or nobody can change the rule.',
				gone: 'That rule no longer exists in this book. Reload the page.',
				unsupported: 'This server does not take restricted-folder changes from the panel yet.'
			},
			remove: {
				title: 'Delete the rule for {prefix}?',
				body: 'The notes stay where they are and follow the book access again: everyone who reads the book will see this folder.',
				typeError: 'The typed path does not match.',
				message: 'Rule for {prefix} deleted.'
			},
			manager: {
				title: 'Add a manager to {prefix}',
				body: 'For when every manager has left. The person or group gets write level on this folder; the rest of the list and the book admins are told.',
				confirm: 'Add manager',
				message: 'Manager added to {prefix}.'
			}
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
