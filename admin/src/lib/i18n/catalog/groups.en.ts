import type { Catalog } from '../types.ts';
import type { messages } from './groups.ts';

export default {
	title: 'Groups',
	pick: 'Choose a group from the list.',
	subtitle: 'Groups nest up to 5 levels. A grant to a group reaches its sub-groups unless it says "no inheritance".',
	noOrg: {
		title: 'Groups need an organization',
		desc: 'Create the organization first; without it the server has no groups.',
		link: 'Go to Organization'
	},
	empty: {
		title: 'No groups',
		desc: 'Create the first group to give teams access to books.'
	},
	cols: {
		group: 'Group',
		level: 'Level',
		members: 'Members'
	},
	roles: {
		owner: 'Owner',
		maintainer: 'Maintainer',
		member: 'Member'
	},
	create: {
		open: 'New group',
		title: 'New group',
		confirm: 'Create group',
		name: 'Name',
		nameError: 'Give a name of up to 120 characters.',
		slug: 'Identifier',
		slugHint: 'Lower-case letters, digits and hyphens. It is the stable name in SSO mappings and federation.',
		slugError: 'Invalid identifier: start with a letter or digit; use a-z, 0-9 and hyphens (up to 63).',
		parent: 'Inside',
		root: 'None (root group)',
		parentError: 'Invalid parent group.',
		description: 'Description',
		descError: 'The description has at most 500 characters.',
		optional: '(optional)',
		message: 'Group {name} created.'
	},
	detail: {
		pageTitle: 'Group {name}',
		notFound: 'Group not found.',
		level: 'level {n} of 5',
		access: 'Group access',
		edit: {
			open: 'Edit',
			title: 'Edit the group',
			confirm: 'Save',
			name: 'Name',
			description: 'Description',
			nameError: 'Give a name of up to 120 characters.',
			descError: 'The description has at most 500 characters.',
			message: 'Group updated.'
		},
		move: {
			open: 'Move',
			title: 'Move {name}',
			confirm: 'Move group',
			parent: 'New parent group',
			root: 'None (becomes a root group)',
			hint: 'Moving changes the inherited grants of the whole subtree. Only destinations within the 5 levels are listed. Asks for your password.',
			invalid: 'Invalid parent group.',
			message: 'Group moved.'
		},
		remove: {
			open: 'Delete',
			title: 'Delete the group {name}?',
			confirm: 'Delete group',
			body: 'Deletes the memberships, the group\'s grants and its SSO mappings. Refused while the group has sub-groups or owns books. Asks for your password.',
			typeError: 'The identifier you typed does not match.',
			message: 'Group {name} deleted.'
		},
		members: {
			title: 'Members',
			add: 'Add person',
			empty: 'Nobody in this group',
			emptyDesc: 'Add people here or map a group from the identity provider.',
			user: 'Account',
			role: 'Group role',
			source: 'Source',
			added: 'Since',
			actions: 'Actions',
			idp: 'by identity provider',
			idpTitle: 'Managed by the identity provider: the next sign-in may redo this membership.',
			manual: 'manual',
			changeRole: 'Role',
			remove: 'Remove'
		},
		member: {
			addTitle: 'Add to {name}',
			add: 'Add',
			roleTitle: 'Group role of {name}',
			save: 'Change role',
			username: 'Username',
			hint: 'Adding yourself asks for your password and notifies the group owners and the admins of the books it reaches.',
			idpHint: 'This membership comes from the identity provider: the next sign-in may redo it.',
			roleError: 'Invalid role.',
			userError: 'Enter the username.',
			unknownUser: 'No account named {name}.',
			message: '{name} is now {role} of the group.'
		},
		removeMember: {
			title: 'Remove {name} from the group?',
			confirm: 'Remove from group',
			body: 'They lose the access that came from this group and the groups above it at once; open connections close within 5 s.',
			invalid: 'Invalid account.',
			message: '{name} left the group.'
		},
		books: {
			title: 'Books this group reaches',
			empty: 'No books',
			emptyDesc: 'No grant to this group or to the groups above it.',
			unavailable: 'Could not read the group\'s access right now.',
			people: { one: '{n} person', other: '{n} people' }
		},
		children: {
			title: 'Sub-groups',
			empty: 'No sub-groups',
			members: { one: '{n} member', other: '{n} members' }
		}
	}
} satisfies Catalog<typeof messages>;
