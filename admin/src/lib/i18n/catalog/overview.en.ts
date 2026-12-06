import type { Catalog } from '../types.ts';
import type { messages } from './overview.ts';

export default {
	title: 'Overview',
	eyebrow: 'Server',
	subtitle: 'The state of this lumi-server right now: accounts, books, connections and what needs attention.',
	live: 'Live',
	noAnswer: 'No answer',
	refresh: 'Refresh',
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
		viewAccounts: 'View accounts',
		failures: '{n} failed sign-ins in the last 24 h: someone may be guessing passwords.',
		viewFailures: 'View failures',
		slowDb: 'The database is slow: {ms} for a trivial query.'
	},
	hero: {
		uptime: 'Up for {uptime} · since {since}',
		people: {
			one: '{n} person',
			other: '{n} people'
		},
		books: {
			one: '{n} book',
			other: '{n} books'
		},
		notes: {
			one: '{n} note',
			other: '{n} notes'
		},
		summary: '{people}, {books} and {notes}.',
		crdt: '{bytes} of CRDT state kept in the database; {live} now.',
		liveConnections: {
			one: '{n} live connection',
			other: '{n} live connections'
		},
		health: 'Health',
		db: 'database {ms}',
		schema: 'schema v{version}',
		dirty: ' (dirty)'
	},
	stats: {
		users: 'Users',
		disabled: {
			one: '{n} disabled',
			other: '{n} disabled'
		},
		lockedCount: {
			one: '{n} locked',
			other: '{n} locked'
		},
		allActive: 'all active',
		sessions: 'Active sessions',
		logins24h: '{n} sign-ins in 24 h',
		failures: 'Failed sign-ins',
		last24h: 'last 24 h',
		vaults: 'Books',
		notesHint: '{n} notes',
		crdt: 'CRDT storage',
		crdtHint: 'Yjs snapshots and updates',
		live: 'Live connections',
		liveHint: '{ws} editors · {feeds} feeds',
		invites: 'Valid invites',
		federations: 'Active federations'
	},
	top: {
		title: 'Largest books',
		all: 'All books',
		unavailable: 'List unavailable right now.',
		emptyTitle: 'No books yet',
		emptyDesc: 'Books show up here when someone creates the first one.',
		partial: 'Among the first 200 books by identifier.',
		bytesNotes: '{bytes} · {notes}',
		notes: {
			one: '{n} note',
			other: '{n} notes'
		}
	},
	recent: {
		title: 'Recent activity',
		all: 'Full audit log',
		unavailable: 'Audit log unavailable right now.'
	},
	lockedCard: {
		title: 'Locked accounts',
		all: 'View all',
		failures: {
			one: '{n} failure',
			other: '{n} failures'
		},
		until: '{failures} · until {when}'
	},
	failuresCard: {
		title: 'Latest failed sign-ins',
		all: 'View all'
	}
} satisfies Catalog<typeof messages>;
