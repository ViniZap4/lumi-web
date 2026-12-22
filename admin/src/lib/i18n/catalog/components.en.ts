import type { Catalog } from '../types.ts';
import type { messages } from './components.ts';

export default {
	confirm: {
		typeToConfirm: 'To confirm, type',
		stepUpCode: 'Second-factor code',
		stepUpLabel: 'Your password',
		stepUpHint: 'Privilege actions ask for your password again. It goes only to the lumi server and holds for 5 minutes.',
		reauth: 'Sign out and sign in again'
	},
	more: {
		open: 'More',
		row: 'Actions for {name}',
		about: 'Details of {name}',
		move: 'move',
		pick: 'choose',
		back: 'back'
	},
	password: {
		legend: 'Password',
		generate: 'Generate a temporary password',
		generateHint: 'The panel draws a strong password and shows it once.',
		define: 'Set it now',
		defineHint: 'You type the password.',
		label: 'Password',
		hint: '8 to 72 bytes, not digits only; letters only needs 10.',
		repeat: 'Repeat the password'
	},
	secret: {
		hint: 'Shown only now: the panel does not keep this password. Ask the person to change it after signing in.'
	},
	pager: {
		first: '← First page',
		next: 'Next page →'
	},
	feed: {
		group: 'group {id}',
		user: 'person {id}',
		by: 'by',
		vault: 'book {id}'
	},
	shell: {
		currentToken: 'Credential in use',
		session: 'Session'
	}
} satisfies Catalog<typeof messages>;
