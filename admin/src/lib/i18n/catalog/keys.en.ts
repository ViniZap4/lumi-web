import type { Catalog } from '../types.ts';
import type { messages } from './keys.ts';

// English catalog: keys (legend, `?` help, palette, hint mode, filter bar, inline confirm).

export default {
	cmd: {
		'cursor.down': 'down',
		'cursor.up': 'up',
		'cursor.top': 'top',
		'cursor.bottom': 'bottom',
		'scroll.page': 'page',
		'explorer.filter': 'filter',
		'explorer.match.next': 'next match',
		'explorer.match.prev': 'previous match',
		'admin.row.open': 'open',
		'admin.back': 'back',
		'admin.rail.focus': 'focus the menu',
		'admin.content.focus': 'focus the content',
		'palette.open': 'commands',
		'cmdline.open': 'commands',
		'hints.start': 'hints',
		'help.open': 'help',
		'settings.open': 'appearance and account',
		'admin.goto': 'go to',
		'admin.row.delete': 'disable, delete or revoke',
		'admin.row.reset': 'reset password, change role or resync',
		'admin.row.enable': 'enable or resume',
		'admin.row.unlock': 'unlock',
		'admin.row.copy': 'copy the id',
		'admin.audit.export': 'export CSV',
		'admin.tab.prev': 'previous tab',
		'admin.tab.next': 'next tab',
		'admin.page.add': 'add',
		'admin.page.more': 'more page actions'
	},
	groups: {
		move: 'Move',
		open: 'Open and back',
		go: 'Go to',
		row: 'On the row or page',
		global: 'Anywhere'
	},
	legend: {
		label: 'Keyboard shortcuts',
		move: 'move',
		open: 'open',
		filter: 'filter',
		tabs: 'tabs',
		go: 'go to',
		hints: 'hints',
		palette: 'commands',
		help: 'help',
		panes: 'menu',
		modeFilter: 'Filter',
		modeCommands: 'Commands',
		modeConfirm: 'Confirm',
		modeHints: 'Hints',
		back: 'back',
		confirm: 'confirm',
		cancel: 'cancel',
		hintMode: 'hints: type the letters',
		hintCancel: 'cancel'
	},
	help: {
		title: 'Shortcuts',
		subtitle: 'Only the keys that work on this screen are listed.',
		close: 'Close',
		danger: 'Actions that change something always ask for confirmation: the key only opens the prompt.'
	},
	palette: {
		title: 'Commands',
		placeholder: 'Type a command…',
		empty: 'No commands.',
		unavailable: 'does not apply to this screen',
		list: 'Available commands'
	},
	hints: {
		none: 'Nothing to label on this screen.',
		label: 'Keyboard hints'
	},
	filter: {
		label: 'Filter rows',
		placeholder: 'Filter…',
		count: '{shown} of {total}',
		none: 'No row matches.'
	},
	confirm: {
		title: 'Confirm: {action}?',
		subject: 'Target: {subject}',
		yes: 'Confirm',
		no: 'Cancel',
		keys: 'y confirms · n cancels',
		typed: 'To unlock, type'
	},
	notice: {
		none: 'Nothing to “{action}” here.',
		copied: 'Id copied.',
		copyFailed: 'Could not copy the id.',
		oneTab: 'This area has a single page.',
		pickRow: 'That row is gone. Pick another with j or k.',
		rowGone: 'That row is gone. It was the last one here.',
		noRows: 'This screen has no rows.'
	}
} satisfies Catalog<typeof messages>;
