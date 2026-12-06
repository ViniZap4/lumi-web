import type { Catalog } from '../types.ts';
import type { messages } from './audit.ts';

export default {
	title: 'Audit',
	eyebrow: 'Server',
	subtitle: 'The whole audit_log, newest first: actions by people and by the admin. Terminal actions show up with the token "cli".',
	exportCsv: 'Export CSV',
	filtersLabel: 'Audit filters',
	action: 'Action',
	user: 'User',
	userPlaceholder: 'name or id',
	vault: 'Book',
	vaultPlaceholder: 'identifier or id',
	from: 'From',
	to: 'To',
	origin: 'Origin',
	originAll: 'Everything',
	originAdmin: 'Admin actions only',
	filter: 'Filter',
	clear: 'Clear',
	tz: 'Dates in Brasília time. User and book accept the exact name or the id.',
	ignored: 'Filter ignored: invalid {fields}.',
	noMatch: 'No {fields} with that name.',
	or: ' or ',
	filtering: {
		user: 'Filtering the account {user}.',
		vault: 'Filtering the book {vault}.',
		both: 'Filtering the account {user} and the book {vault}.'
	},
	emptyFilteredTitle: 'Nothing with these filters',
	emptyTitle: 'No entries',
	emptyFilteredDesc: 'Widen the dates or drop a filter.',
	emptyDesc: 'Actions show up here as soon as someone uses the server.',
	cols: {
		when: 'When',
		action: 'Action',
		who: 'Who / target',
		ip: 'IP',
		details: 'Details'
	},
	filterBy: 'Filter by {action}',
	pagerLabel: 'Audit pages',
	csvNote: 'The CSV holds up to 10,000 rows with the current filters, newest first.',
	export: {
		sessionEnded: 'Session ended.',
		invalidFilter: 'Invalid filter.',
		unknownFilter: 'The filter\'s user or book was not found.',
		interrupted: '# export interrupted: the API stopped answering',
		filename: 'lumi-audit'
	}
} satisfies Catalog<typeof messages>;
