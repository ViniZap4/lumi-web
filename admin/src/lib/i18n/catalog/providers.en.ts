import type { Catalog } from '../types.ts';
import type { messages } from './providers.ts';

export default {
	title: 'Identity providers',
	subtitle: 'People sign in with the account they already use: Microsoft, Google, Keycloak, Authentik, GitHub or another OIDC provider.',
	unavailable: {
		title: 'This server has no SSO yet',
		desc: 'Update lumi-server to set up single sign-on.'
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
	list: 'Configured',
	services: 'Services',
	secretSet: 'saved',
	secretUnset: 'not saved',
	secretUnreadable: 'unreadable',
	on: 'On',
	off: 'Off',
	enable: 'Enable',
	disable: 'Disable',
	delete: 'Delete',
	enableTitle: 'Enable {name}?',
	enableBody: 'The "Sign in with {name}" button shows on the sign-in screen right away.',
	disableTitle: 'Disable {name}?',
	disableBody: 'Every session opened through this provider ends, derived ones included (TUI, devices). Accounts that sign in only through it lose access.',
	deleteTitle: 'Delete the provider {name}?',
	deleteBody: 'Deletes its configuration, mappings and identity links. Its sessions end. To come back, each person links their account again.',
	onlySignIn: {
		one: '{n} account signs in only through this provider.',
		other: '{n} accounts sign in only through this provider.'
	},
	typeError: 'The identifier you typed does not match.',
	invalid: 'That provider no longer exists.',
	enabledMsg: '{name} enabled.',
	disabledMsg: '{name} disabled; its sessions ended.',
	deletedMsg: 'Provider {name} deleted.',
	add: 'Add provider',
	addTitle: 'Add provider',
	addSubtitle: 'Which service holds people\'s accounts?',
	addAs: 'Add {name}',
	step1: 'Step 1 of 2. The provider is saved turned off; the callback URL and the test come next.',
	presets: {
		microsoft: { name: 'Microsoft', desc: 'Entra ID (Microsoft 365), by directory' },
		google: { name: 'Google', desc: 'Google Workspace, by domain' },
		keycloak: { name: 'Keycloak', desc: 'A realm of yours' },
		authentik: { name: 'Authentik', desc: 'An application of yours' },
		github: { name: 'GitHub', desc: 'By GitHub organization' },
		oidc: { name: 'Other (OIDC)', desc: 'Any provider with OpenID Connect' }
	},
	before: {
		title: 'First: register lumi with the provider',
		microsoft: [
			'In the Microsoft Entra admin center, open App registrations and create a new one, for accounts in this directory only (single tenant).',
			'On the registration\'s overview, copy the Directory (tenant) ID and the Application (client) ID.',
			'Under Certificates & secrets, create a client secret and copy its Value, not the Secret ID. It shows only once and it expires: note the renewal date.'
		],
		google: [
			'In Google Cloud, create OAuth credentials of the web application type, in a project of your Workspace.',
			'Copy the client ID and the client secret.'
		],
		keycloak: [
			'In the right realm, create an OpenID Connect client with client authentication on (a confidential client) and the standard flow enabled.',
			'Copy the client ID and, from its credentials, the secret.'
		],
		authentik: [
			'Create an OAuth2/OpenID provider of the confidential type and an application that uses it.',
			'Copy the client ID, the secret and the issuer that Authentik shows on the provider.'
		],
		github: [
			'In the developer settings of the organization (or of your account), create an OAuth App.',
			'GitHub asks for a callback URL already: enter your lumi address for now and change it in the next step.',
			'Copy the Client ID and generate a client secret.'
		],
		oidc: [
			'Register lumi as a confidential OpenID Connect client, with the authorization code flow.',
			'Copy the client ID, the secret and the issuer.'
		]
	},
	form: {
		name: 'Button text',
		nameHint: 'On the sign-in screen: "Sign in with {name}".',
		clientId: 'Client ID',
		clientIdMicrosoft: 'Application (client) ID',
		secret: 'Client secret',
		secretNewHint: 'Goes straight to the server, which stores it encrypted. It never shows here again.',
		secretMicrosoftHint: 'Paste the secret\'s Value, not the Secret ID. It goes straight to the server, which stores it encrypted and never shows it again.',
		secretSaved: 'A secret is saved.',
		secretChange: 'Change secret',
		secretKeep: 'Keep the saved one',
		secretChangeHint: 'Replaces the saved one as soon as you save. It never shows here again.',
		secretMissingHint: 'No secret saved. Sign-in fails without it.',
		tenant: 'Directory (tenant) ID',
		tenantHint: 'Only accounts in this directory get in, including guests it invited from outside. The limit is the directory, not the e-mail domain: Microsoft does not mark e-mails as verified.',
		hostedDomain: 'Workspace domain',
		hostedDomainHint: 'For example, example.com. Only accounts in this domain get in. Left blank, any linked Google account gets in.',
		issuer: 'Issuer',
		issuerHints: {
			keycloak: 'The realm address: https://sso.example.com/realms/realm-name',
			authentik: 'The application address, with the trailing slash: https://sso.example.com/application/o/lumi/',
			oidc: 'Exactly as the provider announces it, with https:// and the trailing slash if there is one.'
		},
		discovery: 'Discovery URL',
		discoveryHint: 'Optional. Only when the openid-configuration document is not right below the issuer.',
		domains: 'E-mail domains',
		domainsHint: 'Separate with commas. With account creation ticked, only people with an e-mail in these domains, verified by the provider, get in.',
		publicMail: {
			one: '{list} is public e-mail: anyone can open an account there, so this domain restricts nobody.',
			other: '{list} are public e-mail: anyone can open an account there, so these domains restrict nobody.'
		},
		hidden: 'This form has no field for these restrictions. They stay saved and may keep out people who should get in:',
		restrictions: {
			allowed_tenants: 'Microsoft directories',
			hosted_domain: 'Google Workspace domain',
			allowed_orgs: 'GitHub organizations'
		},
		dropHidden: 'Remove these restrictions when saving',
		orgs: 'GitHub organizations',
		orgsHint: 'Separate with commas. Only active members get in. The organization may need to approve the OAuth App.',
		jit: 'Create an account on first sign-in',
		jitHint: 'When off, only people whose lumi account is already linked to this provider get in.',
		role: 'Organization role',
		roles: { member: 'Member', guest: 'Guest' },
		roleHint: 'Guests see only what they are given.',
		advanced: 'Advanced',
		slug: 'Identifier',
		slugHint: 'Lowercase letters, numbers and hyphens. Shows in the audit log.',
		scopes: 'Extra scopes',
		scopesHint: 'Separate with spaces. openid, email and profile are always sent.',
		groupsClaim: 'Groups claim',
		groupsClaimHint: 'Where the provider sends the person\'s groups. Default: groups.',
		usernameClaim: 'Username claim',
		usernameClaimHint: 'Where the name of an account created on first sign-in comes from. Default: preferred_username.',
		emailLinking: 'Offer linking by e-mail',
		emailLinkingHint: 'Someone who arrives with the verified e-mail of an existing account can link the two, confirming with their lumi password. Needs e-mail domains.',
		linkDomainsHint: 'For linking by e-mail. With account creation ticked, they also limit who gets in.',
		linkDomainsMicrosoft: 'For linking by e-mail. With Microsoft it works only if the application sends the xms_edov claim; without it, filling this in with account creation ticked blocks everyone\'s sign-in.',
		trustMfa: 'Trust the provider\'s second factor',
		trustMfaHint: 'Someone who already passed a second factor there does not type lumi\'s.',
		adminLogin: 'Allow for signing in to this panel',
		adminLoginHint: 'No effect yet: today the panel accepts only a username and password.',
		save: 'Save',
		saveNew: 'Save and continue',
		title: 'Settings',
		unrestricted: 'This provider creates an account for anyone it accepts (jit_unrestricted). That was turned on through the API and stays on when you save here.'
	},
	savedMsg: 'Provider {name} saved.',
	setup: {
		title: 'Connect the two sides',
		titleOn: 'Connection',
		callback: 'Callback URL',
		callbackCopied: 'Callback URL copied.',
		where: {
			microsoft: 'In the app registration, under Authentication, add a Web platform and paste the address as its redirect URI.',
			google: 'In the OAuth credentials, paste it under authorized redirect URIs.',
			keycloak: 'In the client, paste it under Valid redirect URIs.',
			authentik: 'In the OAuth2/OpenID provider, paste it in the redirect addresses, in strict mode.',
			github: 'In the OAuth App, paste it as the Authorization callback URL, replacing the temporary address.',
			oidc: 'In the client registration, paste it as an allowed redirect address, unchanged.'
		},
		test: 'Test connection',
		testing: 'Testing…',
		testHint: 'Checks that the server reaches the provider. It does not prove the client ID or secret: only the first sign-in does.',
		testOk: 'The server reaches the provider.',
		testBad: 'The test found a problem.',
		noTest: 'This server has no connection test.',
		checks: {
			discovery: 'Provider address',
			issuer: 'Issuer matches',
			jwks: 'Signing keys',
			unknown: 'Check {id}'
		},
		pass: 'fine',
		fail: 'failed',
		skipped: 'not checked',
		codes: {
			unreachable: 'The provider did not answer, or only redirected to another address, which lumi does not follow. Check the address, its certificate and whether the server can reach it.',
			address_blocked: 'The address points to a blocked network. For a provider on the internal network, whoever runs the server allows its range in LUMI_SSO_ALLOWED_CIDRS.',
			issuer_mismatch: 'The provider announces another issuer. Copy it exactly, with the trailing slash if there is one.',
			invalid_document: 'The address answered something that is not an OIDC provider configuration.',
			no_keys: 'The provider published no signing keys that lumi accepts.',
			unknown: 'Did not pass.'
		},
		enableHint: 'Pasted the address there? Then turn it on.',
		nobody: 'As it stands, only people who already linked their own account to this provider get in. To welcome new people, tick "Create an account on first sign-in".',
		unreadable: 'The saved secret does not open with the server\'s current key (LUMI_SECRET_KEY). Put the old key back or type the secret again below.'
	},
	mapping: {
		title: 'Provider groups',
		subtitle: 'On every sign-in, whoever is in the group there joins the lumi group as a member, and leaves when they leave there.',
		empty: 'No group linked.',
		noGroups: 'The organization has no groups yet.',
		newGroup: 'Create a group',
		cols: { value: 'At the provider', claim: 'Claim', group: 'lumi group', actions: 'Actions' },
		value: 'Group at the provider',
		group: 'lumi group',
		pick: 'Choose a group',
		gone: 'deleted group',
		add: 'Link group',
		remove: 'Remove',
		removeTitle: 'Remove the group {value}?',
		removeBody: 'Whoever is in {group} only because of this provider group leaves it, and loses the access that came from there.',
		addedMsg: 'Group linked.',
		removedMsg: 'Group unlinked.',
		hints: {
			microsoft: 'The group\'s Object ID, shown on the group\'s overview in Microsoft Entra; not its name. The application must send the groups claim (the registration\'s token configuration). People in many groups also need the GroupMember.Read.All application permission, with admin consent.',
			google: 'Google sign-in sends no groups: a mapping here has no effect.',
			keycloak: 'The exact claim value, case included. With the full group path on in Keycloak, it starts with a slash: /eng/backend.',
			authentik: 'The exact group name in Authentik, case included.',
			github: 'As organization/team, with the team\'s slug. Works only with a GitHub organization filled in above.',
			oidc: 'The exact value of the groups claim, case included.'
		}
	},
	errors: {
		secret_key_missing: 'The server has no key to encrypt secrets. Whoever runs the server sets LUMI_SECRET_KEY (32 bytes in base64: openssl rand -base64 32), restarts it, and you try again.',
		slug_taken: 'A provider with that identifier already exists. Choose another under Advanced.',
		jit_needs_restriction: 'Creating accounts on first sign-in needs a limit: fill in the directory, domain or organization of who may get in.',
		tenant_not_allowed: 'Use the issuer of a single Microsoft directory; several directories are not offered here.',
		last_provider: 'It is the only provider turned on and password sign-in is closed: nobody else could get in. Open password sign-in under Policies or turn on another provider first.',
		mapping_exists: 'That provider group is already linked to that lumi group.',
		not_supported: 'This server does not accept that kind of provider.',
		invalid: 'The server refused one of the fields. Check the values.',
		conflict: 'The server refused the change because the provider changed. Reload and try again.'
	},
	fields: {
		name: 'Give it a name of up to 120 characters.',
		client_id: 'Paste the client ID.',
		client_secret: 'Paste the client secret (up to 4096 characters).',
		tenant: 'The directory ID looks like 00000000-0000-0000-0000-000000000000. Copy it from the registration\'s overview.',
		tenant_personal: 'This is the directory of Microsoft personal accounts: anyone could sign in. Use the ID of your organization\'s directory.',
		issuer_personal: 'This is the issuer of Microsoft personal accounts: anyone could sign in. Use the one of your organization\'s directory.',
		hosted_domain: 'Invalid domain: use something like example.com.',
		issuer: 'The issuer must be an https:// address without ? or #.',
		discovery_url: 'The discovery URL must start with https://.',
		domains: 'Invalid e-mail domain: use something like example.com, separated by commas.',
		link_domains: 'Linking by e-mail needs at least one e-mail domain.',
		orgs: 'Invalid GitHub organization: use the name from its address, separated by commas.',
		slug: 'Invalid identifier: start with a letter or number; use a-z, 0-9 and hyphens (up to 63).',
		scopes: 'At most 13 extra scopes, without special characters.',
		groups_claim: 'Invalid claim name.',
		username_claim: 'Invalid claim name.',
		value: 'Enter the provider group (up to 512 characters).',
		group: 'Choose a lumi group.'
	}
} satisfies Catalog<typeof messages>;
