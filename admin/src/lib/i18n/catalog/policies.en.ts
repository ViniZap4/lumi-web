import type { Catalog } from '../types.ts';
import type { messages } from './policies.ts';

export default {
	title: 'Policies',
	eyebrow: 'Organization',
	subtitle: 'How people sign in: password, second factor and SSO session length. Nobody gets locked out: the server\'s terminal can always restore access.',
	unavailable: {
		title: 'This server has no editable policies yet',
		desc: 'Sign-in and second-factor policies arrive with the server\'s waves E2 and E4. Until then the defaults apply: password on, second factor optional.'
	},
	orgHint: 'The role of new accounts and the audit retention belong to the organization:',
	cols: {
		policy: 'Policy',
		value: 'Value',
		actions: 'Actions'
	},
	keys: {
		passwordLogin: 'Password sign-in',
		mfa: 'Second factor (MFA)',
		ssoTtl: 'SSO session length',
		defaultRole: 'Role of new accounts',
		retention: 'Audit retention'
	},
	values: {
		password_login: {
			enabled: 'On for everyone',
			admin_only: 'Server administrators only',
			disabled: 'Off (SSO only)'
		},
		mfa: {
			off: 'Never required',
			optional: 'Optional',
			required: 'Required for everyone',
			required_for_admins: 'Required for administrators'
		}
	},
	help: {
		passwordLogin: 'Leaving "on" works only from an admin session opened through SSO.',
		mfa: 'Whoever has no factor yet gets an enrolment-only session, never a refusal.',
		passwordLoginEdit: 'Turning passwords off needs you to have signed in through SSO and another administrator with SSO too. Asks for your password.',
		mfaEdit: 'People without a factor enrol at their next sign-in. Asks for your password.'
	},
	change: 'Change',
	editTitle: 'Change {policy}',
	save: 'Save',
	invalid: 'Invalid value.',
	saved: 'Policy saved.',
	ssoAdminRequired: 'Refused: only an admin session opened through SSO can turn password sign-in off, and another administrator needs SSO.'
} satisfies Catalog<typeof messages>;
