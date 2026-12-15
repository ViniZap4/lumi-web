import type { Catalog } from '../types.ts';
import type { messages } from './org.ts';

export default {
	title: 'Organization',
	eyebrow: 'Organization',
	subtitle: 'One optional organization per server: it turns on groups, group and organization books, and the policies. Without it the server works as it always has.',
	tokenNotice: 'You signed in with an lpa_ token. Group members, grants and joining a book need a person: sign in with a username and password to make those changes.',
	none: {
		title: 'No organization',
		desc: 'Creating the organization is the opt-in for groups and group and organization books. Every active account becomes a member.'
	},
	facts: {
		name: 'Name',
		slug: 'Identifier',
		defaultRole: 'Role of new accounts',
		retention: 'Audit retention',
		created: 'Created'
	},
	days: { one: '{n} day', other: '{n} days' },
	roles: {
		owner: 'Owner',
		admin: 'Admin',
		member: 'Member',
		guest: 'Guest'
	},
	members: {
		title: 'Members',
		desc: 'Each account\'s role in the organization. Organization roles are not book roles.',
		search: 'Search by username',
		empty: 'No members found',
		user: 'Account',
		role: 'Organization role',
		actions: 'Actions',
		pager: 'Member pages'
	},
	create: {
		open: 'Create organization',
		title: 'Create the organization',
		confirm: 'Create',
		body: 'Every active account becomes a member; the ones listed under Owners become owners. Asks for your password.',
		name: 'Name',
		nameError: 'Give a name of up to 120 characters.',
		slug: 'Identifier',
		slugHint: 'Lower-case letters, digits and hyphens; it does not change later.',
		slugError: 'Invalid identifier: start with a letter or digit; use a-z, 0-9 and hyphens (up to 63).',
		owners: 'Owners',
		ownersHint: 'Usernames separated by commas. At least one.',
		ownersError: 'Name at least one owner.',
		defaultRole: 'Role of new accounts',
		roleError: 'Invalid role.',
		retention: 'Audit retention (days)',
		retentionHint: 'From {min} to {max} days. It never changes unless you ask.',
		retentionError: 'Retention goes from 30 to 3650 days.',
		message: 'Organization {name} created.'
	},
	edit: {
		open: 'Edit',
		title: 'Edit the organization',
		confirm: 'Save',
		nameError: 'Give a name of up to 120 characters.',
		roleError: 'Invalid role.',
		message: 'Organization updated.'
	},
	remove: {
		open: 'Delete organization',
		title: 'Delete the organization {name}?',
		confirm: 'Delete organization',
		body: 'Only possible with no groups, no group or organization books and no organization grants. The server goes back to working without an organization. Asks for your password.',
		typeError: 'The identifier you typed does not match.',
		gone: 'The organization no longer exists.',
		message: 'Organization deleted.'
	},
	role: {
		open: 'Change role',
		title: 'Organization role of {name}',
		confirm: 'Change role',
		hint: 'Changing owners and admins asks for your password. The last owner cannot be demoted.',
		invalid: 'Invalid account or role.',
		message: '{name} is now {role}.'
	}
} satisfies Catalog<typeof messages>;
