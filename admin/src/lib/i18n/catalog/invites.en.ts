import type { Catalog } from '../types.ts';
import type { messages } from './invites.ts';

export default {
	title: 'Invites',
	eyebrow: 'Content',
	subtitle: 'Entry links to books, created by each book\'s admins in the app. Here you can see who invited, how many uses are left and revoke a leaked link. The link itself never shows.',
	filterBy: 'Filter by state',
	valid: 'Valid',
	all: 'All',
	allVaults: 'All books',
	emptyActiveTitle: 'No valid invites',
	emptyTitle: 'No invites',
	emptyDesc: 'When a book admin creates an invite in the app, it shows up here.',
	cols: {
		vault: 'Book',
		role: 'Role',
		inviter: 'Invited by',
		state: 'State',
		uses: 'Uses',
		expires: 'Expires',
		created: 'Created',
		actions: 'Actions'
	},
	hashTitle: 'Identifier (hash), not the link',
	usesOf: '{used} of {max}',
	revoke: 'Revoke',
	pagerLabel: 'Invite pages',
	dialog: {
		title: 'Revoke the invite of {slug}?',
		confirm: 'Revoke invite',
		body: 'The link ({role} role, {left} left) stops working at once. Whoever already joined through it stays a member.',
		uses: {
			one: '{n} use',
			other: '{n} uses'
		},
		invalid: 'Invalid invite.',
		message: 'Invite revoked: the link no longer works.'
	}
} satisfies Catalog<typeof messages>;
