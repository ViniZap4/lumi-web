import type { Catalog } from '../types.ts';
import type { messages } from './users.ts';

export default {
	title: 'People',
	books: { zero: 'no books', one: '{n} book', other: '{n} books' },
	neverIn: 'never signed in',
	subtitle: 'Who can sign in to this server. Passwords and note contents never show up here.',
	newUser: 'New person',
	deleted: 'Account "{name}" deleted.',
	searchLabel: 'Search people',
	searchPlaceholder: 'Search by name',
	filterBy: 'Filter by state',
	filters: {
		all: 'All',
		active: 'Active',
		locked: 'Locked',
		disabled: 'Disabled'
	},
	empty: {
		filteredTitle: 'Nobody matches this filter',
		noneTitle: 'Nobody yet',
		filteredDesc: 'Change the search or the state filter.',
		noneDesc: 'Create the first account so someone can start using lumi.',
		clear: 'Clear filters'
	},
	cols: {
		user: 'Person',
		state: 'State',
		lastSeen: 'Last seen',
		sessions: 'Sessions',
		vaults: 'Books',
		failures: 'Failures',
		since: 'Since'
	},
	serverAdmin: 'server admin',
	ownerOf: '{n} as owner',
	pagerLabel: 'People pages',
	create: {
		title: 'New person',
		confirm: 'Create account',
		username: 'Username',
		usernameHint: '3 to 32 of a-z, 0-9, _ and -; no _ or - at the ends.',
		display: 'Display name',
		optional: '(optional)',
		note: 'No consent is recorded on the person\'s behalf: they accept the terms when they sign in.',
		doneTitle: 'Account created',
		doneGenerated: 'The account {name} can now sign in with this temporary password:',
		doneOwn: 'The account {name} can now sign in with the password you set.',
		message: 'Account "{name}" created.'
	},
	detail: {
		mfa: {
			open: 'Reset second factor',
			title: 'Reset the second factor of {name}?',
			confirm: 'Reset second factor',
			body: 'Deletes their factors (authenticator app, passkeys, recovery codes), ends every session and tells them at the next sign-in. Asks for your password.',
			typeLabel: 'To confirm, type the username',
			typeError: 'The name you typed does not match.',
			unavailable: 'This server has no second factor (MFA) yet.',
			message: 'Second factor of {name} reset; their sessions were ended.'
		},
		groups: {
			title: 'Groups',
			empty: 'In no groups.'
		},
		pageTitle: '{name} · People',
		about: {
			seen: 'Last seen {when}.',
			login: 'Last sign-in {when}.',
			never: 'Never signed in.',
			sessions: { one: '{n} session.', other: '{n} sessions.' },
			open: { one: '{n} open', other: '{n} open' },
			failures: { one: '{n} failed sign-in in a row.', other: '{n} failed sign-ins in a row.' },
			since: 'Account from {date}.',
			admin: 'Server administrator.'
		},
		notFound: 'Person not found: it may already have been deleted.',
		resetPassword: 'Reset password',
		unlock: 'Unlock',
		unlockDialog: {
			title: 'Unlock {name}?',
			body: {
				one: 'Clears {n} failed sign-in. The password does not change.',
				other: 'Clears {n} failed sign-ins. The password does not change.'
			}
		},
		removeAdmin: 'Remove server admin',
		makeAdmin: 'Make server admin',
		endSessions: 'End sessions',
		enable: 'Re-enable',
		disable: 'Disable',
		delete: {
			title: 'Delete {name}?',
			confirm: 'Delete forever',
			typeLabel: 'To confirm, type the username',
			typeError: 'Type the username exactly to confirm.',
			body: 'Permanent erasure (LGPD): the account, sessions and book memberships disappear, and their audit rows are anonymised. This cannot be undone.',
			ownsHead: '{name} owns {vaults}',
			ownsTail: ', which will be deleted along with all notes, members and federation links:',
			vaults: {
				one: '{n} book',
				other: '{n} books'
			},
			ackOne: 'I understand that this book will be deleted too.',
			ackMany: 'I understand that these books will be deleted too.',
			message: 'Account "{name}" deleted.',
			refused: '"{name}" owns {vaults}. To delete, confirm that the books will be deleted too.'
		},
		disabledBanner: 'Account disabled {since}: it cannot sign in and no session is valid.',
		disabledSince: 'since {date}',
		lockedBanner: 'Locked until {until} after {failures} in a row. Unlock it if it was the person themselves.',
		wrongPasswords: {
			one: '{n} wrong password',
			other: '{n} wrong passwords'
		},
		sessions: {
			title: 'Sessions',
			openIn: 'Open in Sessions',
			emptyTitle: 'No active sessions',
			emptyDesc: 'The person is not signed in on any device.',
			client: 'Client',
			lastUsed: 'Last used',
			expires: 'Expires',
			actions: 'Actions',
			since: 'since {date}',
			end: 'End',
			more: 'Showing the 200 most recent.'
		},
		vaults: {
			title: 'Books',
			emptyTitle: 'No books',
			emptyDesc: 'Neither owner nor member of any book.',
			vault: 'Book',
			role: 'Role',
			notes: 'Notes',
			crdt: 'CRDT',
			owner: 'owner',
			member: 'member'
		},
		activity: {
			title: 'Activity',
			openIn: 'Audit log of this account',
			unavailable: 'Audit log unavailable right now.',
			empty: 'Nothing recorded for this account.'
		},
		password: {
			title: 'Reset the password of {name}',
			confirm: 'Reset password',
			body: 'Clears the failures and the lock and ends all of the person\'s sessions.',
			doneTitle: 'New password for {name}',
			doneBody: 'Password reset. All sessions were ended; pass this temporary password on to the person:',
			message: 'Password reset. Lock cleared and the person\'s sessions ended.'
		},
		logout: {
			title: 'End the sessions of {name}?',
			confirm: 'End all',
			body: '{sessions}: each device must sign in again. The password does not change.',
			sessions: {
				one: '{n} active session is ended',
				other: '{n} active sessions are ended'
			},
			message: {
				one: '{n} session ended.',
				other: '{n} sessions ended.'
			}
		},
		admin: {
			removeTitle: 'Remove {name} from the server administrators?',
			makeTitle: 'Make {name} a server administrator?',
			removeConfirm: 'Remove admin',
			makeConfirm: 'Make admin',
			removeBody: 'The account can no longer sign in to this panel with its password and its sessions here are ended. The server refuses if this is the last active administrator.',
			makeBody: 'The account will sign in to this panel with username and password, with full access to server administration: people, books, tokens and audit.',
			madeMessage: 'The account is now a server administrator and can sign in to the panel with its password.',
			removedMessage: 'The account is no longer a server administrator; its panel sessions were ended.',
			invalidValue: 'Invalid value.'
		},
		disableDialog: {
			title: 'Disable {name}?',
			confirm: 'Disable',
			body: 'The person can no longer sign in and all their sessions are ended. You can re-enable later.',
			message: 'Account disabled. Their sessions were ended.'
		},
		enabledMessage: 'Account re-enabled.',
		unlockedMessage: 'Account unlocked: failed sign-ins cleared.',
		revoke: {
			title: 'End session {label}?',
			confirm: 'End session',
			body: 'The device of this session must sign in again.',
			invalid: 'Invalid session.',
			message: 'Session ended.'
		}
	}
} satisfies Catalog<typeof messages>;
