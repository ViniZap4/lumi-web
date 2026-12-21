import type { Catalog } from '../types.ts';
import type { messages } from './policies.ts';

export default {
	title: 'Policies',
	eyebrow: 'Organization',
	subtitle: 'How people sign in: account creation, password and SSO session length. Nobody gets locked out: the server\'s terminal can always restore access.',
	unavailable: {
		title: 'This server has no editable policies yet',
		desc: 'A newer server version lets you change account creation and password sign-in here. Until then the server\'s own configuration applies.'
	},
	orgHint: 'The role of new accounts and the audit retention belong to the organization:',
	cols: {
		policy: 'Policy',
		value: 'Value',
		actions: 'Actions'
	},
	source: {
		panel: 'Set in the panel',
		env: 'From the server\'s configuration'
	},
	keys: {
		registration: 'Account creation',
		passwordLogin: 'Password sign-in',
		ssoTtl: 'SSO session length',
		defaultRole: 'Role of new accounts',
		retention: 'Audit retention'
	},
	values: {
		registration: {
			open: 'Open: anyone with the address can create an account',
			'invite-only': 'By invite only'
		},
		password_login: {
			enabled: 'On for everyone',
			admin_only: 'Server administrators only',
			disabled: 'Off (SSO only)'
		}
	},
	help: {
		registration: 'Applies right away, without a server restart.',
		registrationEdit: 'People with an invite can still create an account. Applies right away.',
		registrationOpen: 'Anyone who can reach this server\'s address will be able to create an account, with no invite or approval. If it is on the internet, that includes strangers and bots. Asks for your password.',
		passwordLogin: 'Leaving "on" works only from an admin session opened through SSO.',
		passwordLoginEdit: 'Turning passwords off needs you to have signed in through SSO and another administrator with SSO too. Asks for your password.'
	},
	change: 'Change',
	editTitle: 'Change {policy}',
	openSignup: 'Open account creation',
	save: 'Save',
	invalid: 'Invalid value.',
	saved: 'Policy saved.',
	ssoAdminRequired: 'Refused: only an admin session opened through SSO can turn password sign-in off, and another administrator needs SSO.'
} satisfies Catalog<typeof messages>;
