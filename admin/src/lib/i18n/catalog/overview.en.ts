import type { Catalog } from '../types.ts';
import type { messages } from './overview.ts';

export default {
	title: 'Overview',
	noAnswer: 'No answer since {time}: these numbers may be old.',
	up: 'up for {uptime}',
	db: 'database in {ms}',
	fresh: {
		title: 'Server ready',
		body: 'You are the only one here. Create the first account, or turn on the sign-in people already use.',
		person: 'New person',
		provider: 'Set up a provider'
	},
	alerts: {
		dirty: 'The database schema is dirty (version {version}): a migration failed halfway. Fix it before any other action.',
		pending: {
			one: '{n} pending migration in the database (current version {version}).',
			other: '{n} pending migrations in the database (current version {version}).'
		},
		pendingUnknown: 'The server could not count pending migrations (migrations directory missing?).',
		tokenExpires: 'The token "{name}" expires {when}. Create another in the terminal before then.',
		locked: {
			one: '{n} account locked by wrong passwords.',
			other: '{n} accounts locked by wrong passwords.'
		},
		lockedOne: {
			one: 'The account of {name} is locked after {n} wrong password',
			other: 'The account of {name} is locked after {n} wrong passwords'
		},
		lockedMore: { one: '{n} more account locked', other: '{n} more accounts locked' },
		unlock: 'Unlock',
		viewAccounts: 'View accounts',
		failures: '{n} failed sign-ins in the last 24 h: someone may be guessing passwords.',
		viewFailures: 'View failures',
		slowDb: 'The database is slow: {ms} for a trivial query.'
	},
	server: 'Server',
	figures: {
		people: { one: 'active person', other: 'active people' },
		books: { one: 'book', other: 'books' },
		notes: { one: 'note', other: 'notes' },
		sessions: { one: 'session', other: 'sessions' }
	},
	failures: {
		zero: 'No failed sign-in in the last 24 h.',
		one: '{n} failed sign-in in the last 24 h.',
		other: '{n} failed sign-ins in the last 24 h.'
	},
	attention: 'Needs attention',
	nothing: 'Nothing pending.',
	changes: {
		title: 'Access changes',
		all: 'audit log',
		unavailable: 'Audit log unavailable right now.',
		empty: 'No access change on record.',
		emptyRecent: {
			one: 'No access change in the latest audit entry.',
			other: 'No access change in the latest {n} audit entries.'
		}
	}
} satisfies Catalog<typeof messages>;
