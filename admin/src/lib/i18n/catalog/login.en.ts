import type { Catalog } from '../types.ts';
import type { messages } from './login.ts';

export default {
	title: 'Sign in',
	where: 'Administration of {host}. Only accounts that administer the server sign in here.',
	method: 'Sign-in method',
	tabUser: 'User',
	tabToken: 'Token',
	user: 'Username',
	password: 'Password',
	passwordHint: 'Your lumi account, if it is a server administrator. The session lasts up to 12 hours and "Sign out" ends it on the server.',
	submit: 'Sign in',
	checking: 'Checking…',
	noEntry: 'My account can\'t sign in',
	noEntryBody: 'Only accounts marked as server administrators can sign in here. On the server (ZimaOS), in the deploy folder:',
	grantCmd: 'docker compose -p lumi-prod exec server /lumi-server admin grant <username>',
	noEntryHint: 'The admin created on first boot ({env}) is already an administrator. After 10 wrong passwords the account is locked for a while; {cmd} releases it.',
	unlockCmd: 'user unlock <username>',
	tokenLabel: 'Admin token',
	tokenHint: 'Created only in the server\'s terminal. The panel keeps the token in its server\'s memory, never in the browser; the session lasts up to 12 hours.',
	howToken: 'How to get a token',
	howTokenBody: 'On the server (ZimaOS), in the deploy folder:',
	createCmd: 'docker compose -p lumi-prod exec server /lumi-server token create painel',
	howTokenHint: 'The token appears only once. Default of 30 days ({ttl} for less). List and revoke with {list} and {revoke}.',
	listCmd: 'token list',
	revokeCmd: 'token revoke <id>',
	reasons: {
		sessao: 'Your panel session ended. Sign in again.',
		token: 'The access is no longer valid (it expired, was revoked or the account lost its permission). Sign in again.',
		saiu: 'You signed out of the panel.'
	},
	tooMany: 'Too many attempts. Try again in {s} s.',
	mfa: {
		prompt: 'Right password. Now the code of your second factor.',
		code: 'Code',
		hint: 'The 6 digits of your authenticator app, or a recovery code.',
		submit: 'Confirm',
		restart: 'Start again',
		badCode: 'Wrong code.',
		expired: 'The check expired. Sign in again with username and password.'
	},
	badLogin: 'Invalid username or password, or the account is not a server administrator.',
	notAToken: 'That doesn\'t look like a lumi admin token (lpa_…, 47 characters).',
	badToken: 'Invalid, expired or revoked token.'
} satisfies Catalog<typeof messages>;
