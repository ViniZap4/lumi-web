import type { Catalog } from '../types.ts';
import type { messages } from './sessions.ts';

export default {
	title: 'Sessions',
	eyebrow: 'Accounts',
	subtitle: 'Unexpired user sessions, newest first. The id is the token hash: it identifies but does not authenticate.',
	showAll: 'Show all',
	onlyOf: 'Only the sessions of {name}.',
	emptyTitle: 'No active sessions',
	emptyDesc: 'Nobody is signed in right now.',
	cols: {
		user: 'User',
		session: 'Session',
		client: 'Client',
		created: 'Created',
		lastUsed: 'Last used',
		expires: 'Expires',
		actions: 'Actions'
	},
	clients: { web: 'web', tui: 'terminal', apple: 'Apple app', cli: 'command line' },
	end: 'End',
	pagerLabel: 'Session pages',
	dialog: {
		title: 'End the session of {name}?',
		confirm: 'End session',
		body: 'The device of this session ({id}) must sign in again. To end all at once, use the user page.'
	}
} satisfies Catalog<typeof messages>;
