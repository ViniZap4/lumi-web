import type { Catalog } from '../types.ts';
import type { messages } from './nav.ts';

export default {
	sections: {
		organization: 'Organization',
		accounts: 'Accounts',
		content: 'Content',
		server: 'Server'
	},
	items: {
		org: 'Organization',
		groups: 'Groups',
		access: 'Access',
		providers: 'Identity providers',
		policies: 'Policies',
		overview: 'Overview',
		users: 'Users',
		sessions: 'Sessions',
		vaults: 'Books',
		invites: 'Invites',
		federations: 'Federations',
		trust: 'Trusted servers',
		tokens: 'Tokens',
		webhooks: 'Webhooks',
		audit: 'Audit'
	}
} satisfies Catalog<typeof messages>;
