import type { Catalog } from '../types.ts';
import type { messages } from './errors.ts';

export default {
	unexpected: 'The panel hit an unexpected error.',
	unauthorized: 'The token is no longer valid (it expired or was revoked).',
	notFound: 'Not found: it may already have been deleted.',
	refused: 'The server rejected the data.',
	refusedWith: 'The server rejected the data: {detail}',
	conflict: 'The action conflicts with the server\'s current state.',
	conflictWith: 'Conflict: {detail}',
	soleAdminVaults: 'This user owns books. Confirm that the books will be deleted too.',
	tooLarge: 'The data sent is too large.',
	rateLimitedIn: 'Too many attempts. Try again in {s} s.',
	rateLimited: 'Too many attempts. Wait a moment.',
	lockedLater: 'Account locked — try again later.',
	lockedIn: 'Account locked — try again in {min} min',
	server: 'The lumi server hit an internal error. Check the logs (component=admin).',
	offline: 'The admin API did not answer. Is the server up with LUMI_ADMIN_ADDR enabled?',
	invalidResponse: 'The admin API answered in an unexpected format (different versions?).',
	unexpectedStatus: 'The admin API answered with an unexpected status ({status}).',
	field: {
		username: 'Invalid username: 3 to 32 characters from a-z, 0-9, _ and -, lower case, no separator at the ends.',
		password: 'Invalid password: 8 to 72 bytes, not digits only; letters only needs at least 10 characters.',
		display_name: 'Display name of at most 80 characters.'
	},
	conflicts: {
		lastAdmin: 'This is the last active server administrator: mark another account first.',
		notSession: 'This access is a token: revoke the token on the Tokens page.',
		username: 'That username is already taken.',
		inactiveLink: 'That federation link was already inactive.'
	},
	rules: {
		usernameLength: 'The username must be 3 to 32 characters long.',
		usernameChars: 'Use only lower-case letters, digits, _ and -.',
		usernameEdges: 'The name cannot start or end with _ or -.',
		passwordBytes: 'The password is over 72 bytes.',
		passwordShort: 'The password needs at least 8 characters.',
		passwordDigits: 'The password cannot be digits only.',
		passwordLetters: 'A letters-only password needs at least 10 characters.',
		displayName: 'The display name has at most 80 characters.',
		mismatch: 'The passwords do not match.'
	}
} satisfies Catalog<typeof messages>;
