import type { Catalog } from '../types.ts';
import type { messages } from './providers.ts';

export default {
	title: 'Identity providers',
	eyebrow: 'Organization',
	subtitle: 'Sign in with OIDC (Entra, Google, Keycloak, authentik) or GitHub. Accounts link by issuer and subject; secrets never show here.',
	unavailable: {
		title: 'This server has no SSO yet',
		desc: 'Identity providers arrive with the server\'s wave E2. Update lumi-server to set up single sign-on.'
	},
	empty: {
		title: 'No providers',
		desc: 'Without providers, everyone signs in with a username and password.'
	},
	cols: {
		name: 'Provider',
		kind: 'Kind',
		issuer: 'Issuer',
		secret: 'Secret',
		state: 'State',
		actions: 'Actions'
	},
	secretSet: 'set',
	secretUnset: 'not set',
	on: 'On',
	off: 'Off',
	enable: 'Enable',
	disable: 'Disable',
	delete: 'Delete',
	enableTitle: 'Enable {name}?',
	enableBody: 'People can sign in through this provider. Asks for your password.',
	disableTitle: 'Disable {name}?',
	disableBody: 'Every session opened through this provider ends, derived ones included (TUI, devices). Accounts that sign in only through it lose access. Asks for your password.',
	deleteTitle: 'Delete the provider {name}?',
	deleteBody: 'Deletes its configuration, mappings and identity links. Its sessions end. Asks for your password.',
	typeError: 'The identifier you typed does not match.',
	invalid: 'Invalid provider.',
	enabledMsg: '{name} enabled.',
	disabledMsg: '{name} disabled; its sessions ended.',
	deletedMsg: 'Provider {name} deleted.',
	note: 'Creating, editing, group mappings and "Test login" stay in the terminal for now (lumi-server); this panel enables, disables and deletes.'
} satisfies Catalog<typeof messages>;
