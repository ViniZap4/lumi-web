import type { Catalog } from '../types.ts';
import type { messages } from './nav.ts';

export default {
	sections: {
		overview: 'Overview',
		people: 'People',
		books: 'Books',
		organization: 'Organization',
		entry: 'Sign-in',
		server: 'Server'
	},
	items: {
		org: 'Organization',
		groups: 'Groups',
		access: 'Access',
		providers: 'Identity providers',
		requests: 'Access requests',
		policies: 'Policies',
		overview: 'Overview',
		users: 'People',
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
