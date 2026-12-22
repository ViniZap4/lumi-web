import type { Catalog } from '../types.ts';
import type { messages } from './policies.ts';

export default {
	title: 'Policies',
	subtitle: 'How people sign in and how long they stay. The server\'s terminal can always restore access.',
	unavailable: {
		title: 'This server has no editable policies yet',
		desc: 'A newer server version lets you change account creation and password sign-in here. Until then the server\'s own configuration applies.'
	},
	server: 'The whole server',
	inOrg: 'change it in Organization',
	value: 'Value',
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
			open: 'Open',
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
		registrationIsOpen: 'Anyone with the address can create an account.',
		passwordLogin: 'To turn it off, sign in through SSO and have another administrator with SSO.',
		ssoTtl: 'Set in the server\'s configuration.',
		defaultRole: 'Does not change people who are already in.',
		retention: 'Older rows go at the next cleanup.'
	},
	effects: {
		opening: {
			exposed: 'Anyone who can reach this server\'s address will be able to create an account, with no invite or approval.',
			internet: 'If it is on the internet, that includes strangers and bots.',
			password: 'Asks for your password.'
		},
		closing: {
			invites: 'People with an invite can still create an account.',
			now: 'Applies right away.'
		},
		adminOnly: 'Only server administrators keep signing in with a password; everyone else needs SSO.',
		passwordOff: {
			who: 'People without SSO can no longer sign in.',
			sso: 'You must have signed in through SSO, and another administrator must have SSO too.',
			password: 'Asks for your password.'
		},
		passwordOn: {
			who: 'Everyone can sign in with a password again.',
			password: 'May ask for your password.'
		}
	},
	change: 'Change',
	editTitle: 'Change {policy}',
	openSignup: 'Open account creation',
	save: 'Save',
	invalid: 'Invalid value.',
	saved: 'Policy saved.',
	ssoAdminRequired: 'Refused: only an admin session opened through SSO can turn password sign-in off, and another administrator needs SSO.'
} satisfies Catalog<typeof messages>;
