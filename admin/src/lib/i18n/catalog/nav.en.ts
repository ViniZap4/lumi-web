import type { Catalog } from '../types.ts';
import type { messages } from './nav.ts';

export default {
	sections: {
		accounts: 'Accounts',
		content: 'Content',
		server: 'Server'
	},
	items: {
		overview: 'Overview',
		users: 'Users',
		sessions: 'Sessions',
		vaults: 'Books',
		invites: 'Invites',
		federations: 'Federations',
		tokens: 'Tokens',
		audit: 'Audit'
	}
} satisfies Catalog<typeof messages>;
