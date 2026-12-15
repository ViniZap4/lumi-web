import type { Catalog } from '../types.ts';
import type { messages } from './access.ts';

export default {
	title: 'Access',
	eyebrow: 'Organization',
	subtitle: 'Who reaches each book, at which level and why: the reason chain (direct, group, organization) and the ceilings that removed something. Never content or note paths.',
	noOrg: 'Without an organization, access is by direct membership only: see the members on each book.',
	note: 'Personal books show only their owner. With many accounts or books the pickers list the first 200; open the matrix from the account or book page.',
	pick: {
		user: 'By person',
		group: 'By group',
		vault: 'By book',
		choose: 'Choose…',
		show: 'Show'
	},
	empty: {
		pickTitle: 'Choose a person, a group or a book',
		pickDesc: 'The matrix shows one slice at a time: everything a person reaches, everything a group grants, or who reaches a book.',
		noneTitle: 'No access for {name}',
		noneDesc: 'No membership, grant or rule gives access here.'
	},
	caption: 'Access of {name}: {n} rows',
	count: { one: '{n} row', other: '{n} rows' },
	cols: {
		user: 'Person',
		userId: 'Person id',
		vault: 'Book',
		vaultId: 'Book id',
		level: 'Level',
		via: 'Why',
		ceilings: 'Ceilings'
	},
	levels: {
		admin: 'Admin',
		edit: 'Edits',
		comment: 'Comments',
		read: 'Reads'
	},
	via: {
		owner: 'owner',
		direct: 'direct',
		group: 'group {slug}',
		groupOwner: 'owner of group {slug}',
		org: 'organization'
	},
	ceilings: {
		archived: 'archived',
		read_only_book: 'read-only book',
		mirror: 'mirror',
		agent: 'agent'
	},
	export: {
		button: 'Export CSV',
		needFilter: 'Choose a person, a group or a book before exporting.',
		filename: 'lumi-access'
	}
} satisfies Catalog<typeof messages>;
