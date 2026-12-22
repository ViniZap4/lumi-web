import type { Catalog } from '../types.ts';
import type { messages } from './common.ts';

export default {
	brand: {
		name: 'lumi',
		tagline: 'administration',
		pageTitle: 'lumi · Administration',
		errorTitle: 'Error · lumi · Administration'
	},
	language: {
		title: 'Idioma / Language',
		auto: 'Automatic',
		ptBR: 'Português (Brasil)',
		en: 'English'
	},
	theme: {
		title: 'Theme',
		auto: 'Follow the system',
		light: 'Light',
		dark: 'Dark',
		darks: 'Other dark themes',
		lights: 'Other light themes'
	},
	a11y: {
		skip: 'Skip to content',
		sections: 'Sections',
		commands: 'Search or go to'
	},
	appearance: {
		open: 'Appearance and language'
	},
	account: {
		open: 'Account of {name}',
		mine: 'My account',
		keys: 'Keys'
	},
	rail: {
		open: 'Open menu',
		close: 'Collapse menu'
	},
	server: {
		title: 'Server',
		silent: 'no answer',
		state: 'State',
		on: 'up',
		version: 'Version',
		up: 'Up for',
		db: 'Database'
	},
	action: {
		retry: 'Try again',
		cancel: 'Cancel',
		pending: 'Please wait…',
		apply: 'Use',
		logoutTitle: 'Sign out of the panel',
		copy: 'Copy',
		done: 'Done',
		copied: 'Copied.',
		copyFailed: 'Could not copy: select it and copy by hand.',
		closeToast: 'Dismiss notice'
	},
	time: {
		never: 'never',
		now: 'now',
		sessionUntil: 'session until {time}',
		tokenExpires: 'token · expires in {days}',
		days: {
			one: '{n} day',
			other: '{n} days'
		}
	},
	feedback: {
		failed: 'That didn\'t work. Try again.',
		panelError: 'The panel hit an error.',
		forbiddenOrigin: 'Origin not allowed.'
	},
	insecure: {
		title: 'Connection without HTTPS.',
		body: 'This panel is served over HTTP away from the local computer: the token travels unprotected and the browser will not keep the session. Use the tailnet HTTPS address.'
	},
	error: {
		notFound: 'Not found',
		unavailable: 'API unavailable',
		generic: 'Something went wrong',
		unknown: 'Unknown error.',
		list: 'Could not read the list.',
		back: 'Back to overview',
		retry: 'Try again'
	},
	empty: {
		none: 'Nothing recorded yet.'
	},
	loading: {
		label: 'Loading…'
	},
	state: {
		active: 'active',
		disabled: 'disabled',
		locked: 'locked',
		expired: 'expired',
		revoked: 'revoked',
		severed: 'severed',
		exhausted: 'exhausted'
	}
} satisfies Catalog<typeof messages>;
