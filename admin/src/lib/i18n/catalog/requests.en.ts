import type { Catalog } from '../types.ts';
import type { messages } from './requests.ts';

export default {
	title: 'Access requests',
	subtitle: 'People who signed in with a provider and have no account here yet.',
	unavailable: { title: 'This server does not keep requests yet', desc: 'Update lumi-server to see who tried to get in with a provider.' },
	states: { pending: 'Pending', linking: 'Waiting for confirmation', blocked: 'Blocked' },
	filterBy: 'State',
	provider: 'Provider',
	allProviders: 'All providers',
	searchLabel: 'Search requests',
	searchPlaceholder: 'Name, e-mail or domain',
	empty: {
		pending: 'Nobody is waiting. Whoever tries to get in with a provider and has no account shows up here.',
		linking: 'No link is waiting for the person to confirm.',
		blocked: 'Nobody is blocked.',
		search: 'No request matches that search.'
	},
	clear: 'Clear the search',
	pager: 'Pages of requests',
	noName: 'No name',
	unverified: 'not verified',
	tries: { one: '{n} try', other: '{n} tries' },
	last: 'last {when}',
	waitingFor: 'waiting for {user} to confirm',
	until: 'until {date}',
	facts: {
		email: 'E-mail',
		domain: 'Domain',
		provider: 'Provider',
		subject: 'Identifier at the provider',
		subjectEnds: 'ends in {last}',
		first: 'First try',
		last: 'Last try',
		none: 'the provider did not say'
	},
	unverifiedNote: 'The provider does not vouch for this e-mail. Check with the person some other way before accepting.',
	do: { create: 'Create account', link: 'Link to a user', block: 'Block', unblock: 'Unblock', forget: 'Forget', close: 'Close' },
	create: {
		title: 'Create an account for {who}',
		username: 'Username',
		usernameHint: 'Suggested from what the provider said.',
		groups: 'Joins the groups',
		groupsHint: 'As a plain member. Putting someone in groups needs you signed in to the panel with username and password.',
		effect: 'The account starts active and already linked to this sign-in. The person gets in by themselves on the next try.',
		message: 'Account {name} created.'
	},
	link: {
		title: 'Link {who} to a user',
		who: 'User',
		same: 'same e-mail',
		someone: 'Someone else',
		search: 'Search for a user',
		searchHint: 'By name or username.',
		pick: 'Choose a user.',
		effects: {
			confirm: '{user} has to confirm within 7 days, in their own account: Settings, Accounts, External sign-ins.',
			someone: 'The person you choose',
			sessions: 'The open sessions of that account end now. They sign in again with the password to confirm.',
			until: 'Until then, this sign-in still does not get in.'
		},
		done: '{user} has to confirm by {date}, in Settings, Accounts, External sign-ins. Let them know.',
		see: 'See what waits for confirmation'
	},
	blockDialog: {
		title: 'Block {who}?',
		refused: 'The next tries are refused and do not come back to this list.',
		wins: 'The block counts more than any rule by domain.',
		message: 'Request blocked.'
	},
	unblockDialog: { title: 'Unblock {who}?', body: 'The request goes back to the pending ones. Nobody gets in until you accept.', message: 'Request unblocked.' },
	forgetDialog: {
		title: 'Forget the request of {who}?',
		body: 'Name, e-mail and tries are erased. If the person tries again, a new request shows up.',
		blocked: 'The block goes too: a new try goes back to the pending ones, or creates the account if a rule allows it.',
		message: 'Request forgotten.'
	},
	waiting: { one: '{n} access request waiting for your decision', other: '{n} access requests waiting for your decision' },
	see: 'See requests',
	errors: {
		gone: 'This request no longer exists: someone already decided, or the person already got in. Reload the page.',
		request_not_pending: 'This request is no longer pending: someone decided first. Reload the page.',
		provider_disabled: 'The provider of this request is off. Turn it on in Identity providers before accepting.',
		username_taken: 'That username is already in use. Choose another.',
		username_reserved: 'That username is reserved. Choose another.',
		username_exhausted: 'There is no free name left close to the suggested one. Type another.',
		username_invalid: 'Invalid username: use lower-case letters, numbers, dot, _ and -, up to 32 characters.',
		identity_in_use: 'This sign-in is already linked to an account.',
		server_admin_links_itself: 'This person administers the server. For safety, only they can link an external sign-in to their own account.',
		user_has_identity: 'This person already has a sign-in of this provider linked to the account.',
		user_disabled: 'That person’s account is disabled. Enable it before linking.',
		unknown_user: 'That person no longer exists. Choose another.',
		unknown_group: 'One of the groups no longer exists. Reload the page and choose again.',
		conflict: 'The server refused because something changed. Reload the page and try again.',
		invalid: 'The server refused the data. Check it and try again.'
	}
} satisfies Catalog<typeof messages>;
