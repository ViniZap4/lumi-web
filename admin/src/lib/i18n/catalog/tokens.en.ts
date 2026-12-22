import type { Catalog } from '../types.ts';
import type { messages } from './tokens.ts';

export default {
	title: 'Admin tokens and sessions',
	subtitle: 'Who can use this panel and the admin API: tokens created in the terminal and sessions opened with username and password. Here you can see usage and revoke.',
	pageTitle: 'Tokens',
	list: 'Who has access',
	emptyTitle: 'No tokens',
	cols: {
		name: 'Name',
		state: 'State',
		lastUsed: 'Last used',
		expires: 'Expires',
		created: 'Created',
		actions: 'Actions'
	},
	session: 'session',
	token: 'token',
	thisPanel: 'this panel',
	revoke: 'Revoke',
	pagerLabel: 'Token pages',
	create: {
		title: 'Create or replace a token',
		body: 'Tokens are created {strong}: the API lists and revokes but never creates, so a leaked token cannot mint others. On the home server (ZimaOS):',
		strong: 'only in the terminal',
		cmd: 'docker compose -p lumi-prod exec server /lumi-server token create <name> [--ttl 30d]',
		hint: 'The token is printed once on stdout. Default lifetime of 30 days (from 1 minute to 1 year; {a}, {b} or {c}). To replace: create the new one, sign in with it and revoke the old one here.'
	},
	dialog: {
		sessionTitle: 'End the session of {label}?',
		tokenTitle: 'Revoke the token {name}?',
		endConfirm: 'End',
		revokeConfirm: 'Revoke',
		typeSession: 'To confirm, type the username',
		typeToken: 'To confirm, type the token name',
		current: 'This is the access the panel is using: you will be signed out right after.',
		sessionBody: 'Whoever signed in with this account leaves the panel on the next action. The account can still sign in again.',
		tokenBody: 'Scripts and panels using this token stop working on the next call. This cannot be undone.'
	},
	action: {
		invalid: 'Invalid token.',
		notFound: 'Token not found in the first page of the list.',
		typeSession: 'Type the session username exactly to confirm.',
		typeToken: 'Type the token name exactly to confirm.',
		sessionDone: 'Session of "{label}" ended.',
		tokenDone: 'Token "{label}" revoked.'
	}
} satisfies Catalog<typeof messages>;
