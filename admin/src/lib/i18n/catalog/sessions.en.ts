import type { Catalog } from '../types.ts';
import type { messages } from './sessions.ts';

export default {
	title: 'Sessions',
	subtitle: 'Unexpired sessions, newest first.',
	open: 'Open',
	anyone: 'Everyone',
	used: 'used {when}',
	until: 'expires on {date}',
	emptyTitle: 'No active sessions',
	emptyDesc: 'Nobody is signed in right now.',
	cols: {
		user: 'Person',
		client: 'Client',
		created: 'Created',
		lastUsed: 'Last used',
		expires: 'Expires',
		actions: 'Actions'
	},
	clients: { web: 'web', tui: 'terminal', apple: 'Apple app', cli: 'command line', exchange: 'integrated system', unknown: 'other' },
	end: 'End',
	pagerLabel: 'Session pages',
	dialog: {
		title: 'End the session of {name}?',
		confirm: 'End session',
		body: 'The device of this session ({id}) must sign in again. To end all at once, use the person\'s page.'
	}
} satisfies Catalog<typeof messages>;
