import type { Catalog } from '../types.ts';
import type { messages } from './audit.ts';

export default {
	title: 'Audit',
	subtitle: 'Everything that happened on the server, newest first.',
	search: 'Search by person, book or action',
	quick: { all: 'Everything', access: 'Access', signIns: 'Sign-ins', panel: 'Panel', dates: 'Dates…' },
	which: 'Which “{q}”?',
	nobody: 'No person, book or action matches “{q}”.',
	kinds: { user: 'person', vault: 'book', action: 'action' },
	only: 'Only',
	takeOff: 'Remove the filter {name}',
	detail: { when: 'When', ip: 'Address', device: 'Device', action: 'Action', record: 'Record' },
	open: { actor: 'who did it', person: 'the person', book: 'the book', same: 'every action of this kind' },
	emptyFarTitle: 'No access change in this part of the log',
	emptyFarDesc: 'There are older records: go to the next page.',
	accessNote: 'Access reads up to 500 records per page.',
	exportCsv: 'Export CSV',
	filtersLabel: 'Audit filters',
	from: 'From',
	to: 'To',
	filter: 'Filter',
	clear: 'Clear',
	tz: 'In Brasília time.',
	ignored: 'Filter ignored: invalid {fields}.',
	noMatch: 'No {fields} with that name.',
	or: ' or ',
	emptyFilteredTitle: 'Nothing with these filters',
	emptyTitle: 'No entries',
	emptyFilteredDesc: 'Widen the dates or drop a filter.',
	emptyDesc: 'Actions show up here as soon as someone uses the server.',
	pagerLabel: 'Audit pages',
	csvNote: 'The CSV holds up to 10,000 rows with the current filters, newest first.',
	export: {
		sessionEnded: 'Session ended.',
		invalidFilter: 'Invalid filter.',
		unknownFilter: 'The filter\'s user or book was not found.',
		interrupted: '# export interrupted: the API stopped answering',
		capped: '# limit of 10,000 records read: there are older ones, filter by date to export them',
		filename: 'lumi-audit'
	}
} satisfies Catalog<typeof messages>;
