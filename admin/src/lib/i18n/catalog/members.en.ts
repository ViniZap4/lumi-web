import type { Catalog } from '../types.ts';
import type { messages } from './members.ts';

export default {
	title: 'Who has access',
	matrix: 'See in the access matrix',
	who: 'Who',
	role: 'Role',
	kind: 'Kind',
	actions: 'Actions',
	book: 'Book',
	empty: 'Nobody reaches this book',
	giveAccess: 'Give access',
	changeRole: 'Change role',
	give: 'Give role',
	remove: 'Remove',
	what: {
		since: 'since {date}',
		group: {
			one: '{n} person',
			other: '{n} people'
		},
		groupOnly: 'group',
		direct: 'direct only',
		subgroups: 'and subgroups',
		noGuests: 'except guests'
	},
	everyone: 'The whole organization',
	indirect: {
		one: '{n} person gets in only through a group or the organization',
		other: '{n} people get in only through a group or the organization'
	},
	levels: {
		admin: 'Manages',
		edit: 'Edits',
		comment: 'Comments',
		read: 'Reads',
		none: 'No access'
	},
	byOrg: 'through the organization',
	both: '{a} and {b}',
	more: '{a} and {n} more',
	/** What holds a reach back, in a word or two. */
	limits: { archived: 'archived', read_only_book: 'read only', mirror: 'mirror', agent: 'agent' },
	by: 'through {via}',
	directly: 'direct',
	inherited: 'inherited from {name}',
	ceilings: 'limited: {list}',
	seeAll: 'See everyone in the matrix',
	pills: {
		owner: 'owner',
		you: 'you',
		soleAdmin: 'only Admin',
		disabled: 'account disabled'
	},
	notes: {
		token: 'You signed in with a token, which can only look. To change people, sign in with a username and password.',
		personal: 'Personal book: only its owner gets in, and the panel cannot change that.',
		mirror: 'Mirror of another server: people change only on the home server.',
		federated: 'Book followed from another server: the home server decides who its people are.',
		archived: 'Archived book: people can be removed, but not added, and roles cannot change.',
		self: 'This is your own account: another administrator changes your role. You can still leave a book.',
		disabled: 'Disabled account: access can be removed or reduced, not extended.',
		standardGrants: 'Groups can only join group or organization books.',
		unavailable: 'Could not read the grants right now.',
		reachUnknown: 'Could not read who gets in through groups right now.'
	},
	picker: {
		person: 'Person',
		personHint: 'Search by name or username.',
		book: 'Book',
		bookHint: 'Search by name or identifier.',
		searching: 'Searching…',
		none: 'Nothing found.',
		failed: 'Could not search right now. Try again.',
		results: { one: '{n} result', other: '{n} results' },
		block: {
			disabled: 'account disabled',
			mirror: 'mirror: changes at home',
			federated: 'followed: changes at home',
			self: 'this is you',
			direct: 'already has a direct role'
		}
	},
	roles: {
		legend: 'Role',
		loading: 'Reading the book\'s roles…',
		failed: 'Could not read this book\'s roles. Close and try again.',
		current: 'current',
		custom: 'custom',
		sensitive: 'manages the book',
		sensitiveHint: 'This role manages people, roles or the book itself.',
		narrower: 'The account is disabled: only roles that reduce access are listed.'
	},
	dialog: {
		access: 'Give access to {book}',
		subject: 'To whom',
		person: 'A person',
		addBook: 'Give {name} access to a book',
		give: 'Give {name} a role in {book}',
		change: 'Change the role of {name} in {book}',
		addConfirm: 'Give access',
		giveConfirm: 'Give role',
		changeConfirm: 'Change role',
		effect: {
			when: 'Applies within 5 s.',
			told: 'The person and the book\'s Admins are told.',
			password: 'Giving more access asks for your password.'
		},
		groupEffect: {
			when: 'Applies within 5 s to everyone the group or the organization reaches.',
			self: 'If it reaches you, the book\'s admins are told.',
			password: 'Roles that manage the book ask for your password.'
		}
	},
	removal: {
		title: 'Remove {name} from {book}?',
		selfTitle: 'Leave {book}?',
		loses: 'Loses access to this book within 5 s.',
		notes: 'The notes they wrote stay in the book.',
		stays: 'Still has access to this book through {via}.',
		staysHow: 'To remove all of it, change the group or the organization grant too.',
		unknown: 'The direct role goes within 5 s.',
		unknownHow: 'If a group or the organization also gives access, the person still gets in.',
		done: '{name} left {book}.',
		doneStays: '{name} no longer has a direct role in {book}, but still has access through {via}.'
	},
	saved: '{name} now has the {role} role. Applies within 5 s.',
	invalid: 'Pick the person, the book and the role.',
	refusals: {
		book_kind: 'A personal book takes no other people.',
		federated: 'The home server decides who this book\'s people are.',
		gone: 'Not found: the person or the book no longer exists, or the person had already left. Reload the page.',
		unsupported: 'This server cannot change a book\'s people from the panel yet.'
	},
	person: {
		title: 'Books they reach',
		searchLabel: 'Filter this person\'s books',
		searchPlaceholder: 'Filter by name or identifier',
		emptyTitle: 'Reaches no book',
		emptyDesc: 'No direct role, group or organization grant.',
		emptySearchTitle: 'No book matches this filter',
		clear: 'Clear filter',
		error: 'Could not read this person\'s books right now.',
		direct: 'Direct role',
		via: 'Also through',
		pager: 'Pages of this person\'s books'
	},
	org: 'the whole organization'
} satisfies Catalog<typeof messages>;
