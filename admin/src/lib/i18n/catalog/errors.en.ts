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
	stepUp: 'This action asks you to confirm with your password.',
	stepUpFailed: 'Could not confirm: wrong password, or this server does not offer confirmation yet.',
	stepUpNeedsCode: 'Also enter the code of your second factor (authenticator app or recovery code).',
	stepUpBadCode: 'Wrong second-factor code.',
	stepUpUnavailable: 'This server does not offer password confirmation yet.',
	sessionRequired: 'This action needs a person: sign in to the panel with a username and password (a session), not an lpa_ token.',
	forbidden: 'The server refused the action for this account.',
	readOnlyBook: 'This book is read-only.',
	orgRequired: 'This server has no organization yet: create one under Organization.',
	codes: {
		org_exists: 'This server already has an organization.',
		org_in_use: 'The organization still has groups, group or organization books, or grants: remove them first.',
		last_org_owner: 'This is the organization\'s last owner: promote someone else first.',
		last_group_owner: 'This is the last owner of a group that owns books: promote someone else first.',
		group_exists: 'A group with that identifier already exists.',
		group_depth: 'Groups nest at most 5 levels deep.',
		group_cycle: 'A group cannot sit inside itself or one of its sub-groups.',
		group_has_children: 'The group has sub-groups: move or delete them first.',
		group_owns_books: 'The group owns books: transfer them first.',
		book_kind: 'This book\'s kind does not allow that (personal books never take grants).',
		federated: 'Federated books do not change kind or take this action.',
		federated_book: 'Federated books do not change kind or take this action.',
		unknown_group: 'Unknown group.',
		unknown_role: 'Unknown role in this book.'
	},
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
